/* PhotoAIVision (v18) — 온디바이스 AI 확장: 객체(NanoDet-Plus) · 장면(MobileNetV3) · 세그멘테이션(PP-MobileSeg · U2NetP)
 *                              · 단안 깊이(Depth Anything V2 Small) · CLIP ViT-B/32 시맨틱
 * - 워커(ai-worker.js)에서 ONNX Runtime Web WASM 으로 모델을 실제 추론한다 (외부 요청 0 · 완전 오프라인).
 *   · NanoDet-Plus-m-1.5x 416 (OpenCV Zoo · Apache-2.0 · 3.8MB) → COCO 80종 바운딩 박스/인물 수/화면 점유율
 *   · MobileNetV3-Large 1.0 ra_in1k (timm · Apache-2.0 · 21.9MB) → ImageNet-1k top-5 → 장면 태그(다중 라벨)
 *   · (v18) PP-MobileSeg-Base ADE20K 512 (PaddleSeg · Apache-2.0 · 24.1MB · NVIDIA 라이선스 SegFormer-B0 대체)
 *          → 150종 의미 세그멘테이션: 하늘 확률 마스크 · 클래스별 점유율(하늘/사람/나무/물/바다/건물…)
 *   · U2NetP (U-2-Net salient object · Apache-2.0 · 4.6MB) → 주 피사체(살리언시) 확률 마스크
 *   · (v18) Depth Anything V2 Small int8 (onnx-community · Apache-2.0 · 27.3MB) → 단안 상대 깊이 64×64 맵 + 레이어/원근 지표
 *   · (v18) CLIP ViT-B/32 vision encoder int8 (Xenova/clip-vit-base-patch32 · MIT · 89.1MB)
 *          + assets/models/clip_text_embeddings.json (빌드 타임 fp32 text_model 로 사전 계산 · 78 프롬프트 × 10그룹)
 *          → 코사인 유사도 ×100 → 그룹별 softmax: 전문가 인상·빛·구도·색감·감정·이야기·장르·공간감·화질·독창성
 * - 결과(raw.aiVision): { ok, engine, dets[], persons, mainObjects[], occupancy(0~100), top5[], sceneTags[], balance(0~100), ms }
 * - 결과(raw.aiSeg): { ok, engine, top:[{id,label,ko,pct}], skyPct, personPct, subjectPct, waterPct, ms } — 마스크 픽셀은 저장하지 않고 메모리 캐시(maskCache)에만 둔다
 * - 결과(raw.aiDepth): { ok, engine, nearPct, midPct, farPct, contrast, centerDelta, perspective, seam, hotspot, subjectLift?, ms } — 64×64 깊이맵은 deepCache 에만 둔다
 * - 결과(raw.aiClip): { ok, engine, pro, amateur, top:{그룹:{id,p}}, groups, imp:{그룹:{id,ko,p}}, moods[], ms }
 * - 메모리 안전(v18): obj+cls 는 워커 풀(최대 2개), 무거운 세그·깊이·CLIP 은 전용 heavy 워커 1개에서 직렬 실행(가중치 1벌·피크 1벌).
 *   작업별 타임아웃(기본 25초 · 세그 45초 · deep 90초) → 응답 없는 워커를 종료하고 새 워커로 교체. 실패해도 reject 하지 않고 { ok:false } 반환.
 * - 라벨: COCO 80종 한글명 · ImageNet-1k 영문 1000종(장면 태그 규칙은 SCENE_RULES) · ADE20K 150종 한글명(ADE_KO) · CLIP 프롬프트 한글명(DEEP_KO). */
(function (root) {
  'use strict';

  var WORKER_URL = 'ai-worker.js';
  var MAX_WORKERS = 2;

  var COCO = ["person", "bicycle", "car", "motorcycle", "airplane", "bus", "train", "truck", "boat", "traffic light", "fire hydrant", "stop sign", "parking meter", "bench", "bird", "cat", "dog", "horse", "sheep", "cow", "elephant", "bear", "zebra", "giraffe", "backpack", "umbrella", "handbag", "tie", "suitcase", "frisbee", "skis", "snowboard", "sports ball", "kite", "baseball bat", "baseball glove", "skateboard", "surfboard", "tennis racket", "bottle", "wine glass", "cup", "fork", "knife", "spoon", "bowl", "banana", "apple", "sandwich", "orange", "broccoli", "carrot", "hot dog", "pizza", "donut", "cake", "chair", "couch", "potted plant", "bed", "dining table", "toilet", "tv", "laptop", "mouse", "remote", "keyboard", "cell phone", "microwave", "oven", "toaster", "sink", "refrigerator", "book", "clock", "vase", "scissors", "teddy bear", "hair drier", "toothbrush"];
  var COCO_KO = ["사람", "자전거", "자동차", "오토바이", "비행기", "버스", "기차", "트럭", "배·보트", "신호등", "소화전", "정지 표지", "주차계", "벤치", "새", "고양이", "개", "말", "양", "소", "코끼리", "곰", "얼룩말", "기린", "백팩", "우산", "핸드백", "넥타이", "여행가방", "프리스비", "스키", "스노보드", "공", "연", "야구 배트", "야구 글러브", "스케이트보드", "서핑보드", "테니스 라켓", "병", "와인잔", "컵", "포크", "나이프", "숟가락", "그릇", "바나나", "사과", "샌드위치", "오렌지", "브로콜리", "당근", "핫도그", "피자", "도넛", "케이크", "의자", "소파", "화분", "침대", "식탁", "변기", "TV", "노트북", "마우스", "리모컨", "키보드", "휴대폰", "전자레인지", "오븐", "토스터", "싱크대", "냉장고", "책", "시계", "화병", "가위", "곰인형", "드라이어", "칫솔"];
  var IMAGENET = ["tench, Tinca tinca", "goldfish, Carassius auratus", "great white shark, white shark, man-eater, man-eating shark, Carcharodon carcharias", "tiger shark, Galeocerdo cuvieri", "hammerhead, hammerhead shark", "electric ray, crampfish, numbfish, torpedo", "stingray", "cock", "hen", "ostrich, Struthio camelus", "brambling, Fringilla montifringilla", "goldfinch, Carduelis carduelis", "house finch, linnet, Carpodacus mexicanus", "junco, snowbird", "indigo bunting, indigo finch, indigo bird, Passerina cyanea", "robin, American robin, Turdus migratorius", "bulbul", "jay", "magpie", "chickadee", "water ouzel, dipper", "kite", "bald eagle, American eagle, Haliaeetus leucocephalus", "vulture", "great grey owl, great gray owl, Strix nebulosa", "European fire salamander, Salamandra salamandra", "common newt, Triturus vulgaris", "eft", "spotted salamander, Ambystoma maculatum", "axolotl, mud puppy, Ambystoma mexicanum", "bullfrog, Rana catesbeiana", "tree frog, tree-frog", "tailed frog, bell toad, ribbed toad, tailed toad, Ascaphus trui", "loggerhead, loggerhead turtle, Caretta caretta", "leatherback turtle, leatherback, leathery turtle, Dermochelys coriacea", "mud turtle", "terrapin", "box turtle, box tortoise", "banded gecko", "common iguana, iguana, Iguana iguana", "American chameleon, anole, Anolis carolinensis", "whiptail, whiptail lizard", "agama", "frilled lizard, Chlamydosaurus kingi", "alligator lizard", "Gila monster, Heloderma suspectum", "green lizard, Lacerta viridis", "African chameleon, Chamaeleo chamaeleon", "Komodo dragon, Komodo lizard, dragon lizard, giant lizard, Varanus komodoensis", "African crocodile, Nile crocodile, Crocodylus niloticus", "American alligator, Alligator mississipiensis", "triceratops", "thunder snake, worm snake, Carphophis amoenus", "ringneck snake, ring-necked snake, ring snake", "hognose snake, puff adder, sand viper", "green snake, grass snake", "king snake, kingsnake", "garter snake, grass snake", "water snake", "vine snake", "night snake, Hypsiglena torquata", "boa constrictor, Constrictor constrictor", "rock python, rock snake, Python sebae", "Indian cobra, Naja naja", "green mamba", "sea snake", "horned viper, cerastes, sand viper, horned asp, Cerastes cornutus", "diamondback, diamondback rattlesnake, Crotalus adamanteus", "sidewinder, horned rattlesnake, Crotalus cerastes", "trilobite", "harvestman, daddy longlegs, Phalangium opilio", "scorpion", "black and gold garden spider, Argiope aurantia", "barn spider, Araneus cavaticus", "garden spider, Aranea diademata", "black widow, Latrodectus mactans", "tarantula", "wolf spider, hunting spider", "tick", "centipede", "black grouse", "ptarmigan", "ruffed grouse, partridge, Bonasa umbellus", "prairie chicken, prairie grouse, prairie fowl", "peacock", "quail", "partridge", "African grey, African gray, Psittacus erithacus", "macaw", "sulphur-crested cockatoo, Kakatoe galerita, Cacatua galerita", "lorikeet", "coucal", "bee eater", "hornbill", "hummingbird", "jacamar", "toucan", "drake", "red-breasted merganser, Mergus serrator", "goose", "black swan, Cygnus atratus", "tusker", "echidna, spiny anteater, anteater", "platypus, duckbill, duckbilled platypus, duck-billed platypus, Ornithorhynchus anatinus", "wallaby, brush kangaroo", "koala, koala bear, kangaroo bear, native bear, Phascolarctos cinereus", "wombat", "jellyfish", "sea anemone, anemone", "brain coral", "flatworm, platyhelminth", "nematode, nematode worm, roundworm", "conch", "snail", "slug", "sea slug, nudibranch", "chiton, coat-of-mail shell, sea cradle, polyplacophore", "chambered nautilus, pearly nautilus, nautilus", "Dungeness crab, Cancer magister", "rock crab, Cancer irroratus", "fiddler crab", "king crab, Alaska crab, Alaskan king crab, Alaska king crab, Paralithodes camtschatica", "American lobster, Northern lobster, Maine lobster, Homarus americanus", "spiny lobster, langouste, rock lobster, crawfish, crayfish, sea crawfish", "crayfish, crawfish, crawdad, crawdaddy", "hermit crab", "isopod", "white stork, Ciconia ciconia", "black stork, Ciconia nigra", "spoonbill", "flamingo", "little blue heron, Egretta caerulea", "American egret, great white heron, Egretta albus", "bittern", "crane", "limpkin, Aramus pictus", "European gallinule, Porphyrio porphyrio", "American coot, marsh hen, mud hen, water hen, Fulica americana", "bustard", "ruddy turnstone, Arenaria interpres", "red-backed sandpiper, dunlin, Erolia alpina", "redshank, Tringa totanus", "dowitcher", "oystercatcher, oyster catcher", "pelican", "king penguin, Aptenodytes patagonica", "albatross, mollymawk", "grey whale, gray whale, devilfish, Eschrichtius gibbosus, Eschrichtius robustus", "killer whale, killer, orca, grampus, sea wolf, Orcinus orca", "dugong, Dugong dugon", "sea lion", "Chihuahua", "Japanese spaniel", "Maltese dog, Maltese terrier, Maltese", "Pekinese, Pekingese, Peke", "Shih-Tzu", "Blenheim spaniel", "papillon", "toy terrier", "Rhodesian ridgeback", "Afghan hound, Afghan", "basset, basset hound", "beagle", "bloodhound, sleuthhound", "bluetick", "black-and-tan coonhound", "Walker hound, Walker foxhound", "English foxhound", "redbone", "borzoi, Russian wolfhound", "Irish wolfhound", "Italian greyhound", "whippet", "Ibizan hound, Ibizan Podenco", "Norwegian elkhound, elkhound", "otterhound, otter hound", "Saluki, gazelle hound", "Scottish deerhound, deerhound", "Weimaraner", "Staffordshire bullterrier, Staffordshire bull terrier", "American Staffordshire terrier, Staffordshire terrier, American pit bull terrier, pit bull terrier", "Bedlington terrier", "Border terrier", "Kerry blue terrier", "Irish terrier", "Norfolk terrier", "Norwich terrier", "Yorkshire terrier", "wire-haired fox terrier", "Lakeland terrier", "Sealyham terrier, Sealyham", "Airedale, Airedale terrier", "cairn, cairn terrier", "Australian terrier", "Dandie Dinmont, Dandie Dinmont terrier", "Boston bull, Boston terrier", "miniature schnauzer", "giant schnauzer", "standard schnauzer", "Scotch terrier, Scottish terrier, Scottie", "Tibetan terrier, chrysanthemum dog", "silky terrier, Sydney silky", "soft-coated wheaten terrier", "West Highland white terrier", "Lhasa, Lhasa apso", "flat-coated retriever", "curly-coated retriever", "golden retriever", "Labrador retriever", "Chesapeake Bay retriever", "German short-haired pointer", "vizsla, Hungarian pointer", "English setter", "Irish setter, red setter", "Gordon setter", "Brittany spaniel", "clumber, clumber spaniel", "English springer, English springer spaniel", "Welsh springer spaniel", "cocker spaniel, English cocker spaniel, cocker", "Sussex spaniel", "Irish water spaniel", "kuvasz", "schipperke", "groenendael", "malinois", "briard", "kelpie", "komondor", "Old English sheepdog, bobtail", "Shetland sheepdog, Shetland sheep dog, Shetland", "collie", "Border collie", "Bouvier des Flandres, Bouviers des Flandres", "Rottweiler", "German shepherd, German shepherd dog, German police dog, alsatian", "Doberman, Doberman pinscher", "miniature pinscher", "Greater Swiss Mountain dog", "Bernese mountain dog", "Appenzeller", "EntleBucher", "boxer", "bull mastiff", "Tibetan mastiff", "French bulldog", "Great Dane", "Saint Bernard, St Bernard", "Eskimo dog, husky", "malamute, malemute, Alaskan malamute", "Siberian husky", "dalmatian, coach dog, carriage dog", "affenpinscher, monkey pinscher, monkey dog", "basenji", "pug, pug-dog", "Leonberg", "Newfoundland, Newfoundland dog", "Great Pyrenees", "Samoyed, Samoyede", "Pomeranian", "chow, chow chow", "keeshond", "Brabancon griffon", "Pembroke, Pembroke Welsh corgi", "Cardigan, Cardigan Welsh corgi", "toy poodle", "miniature poodle", "standard poodle", "Mexican hairless", "timber wolf, grey wolf, gray wolf, Canis lupus", "white wolf, Arctic wolf, Canis lupus tundrarum", "red wolf, maned wolf, Canis rufus, Canis niger", "coyote, prairie wolf, brush wolf, Canis latrans", "dingo, warrigal, warragal, Canis dingo", "dhole, Cuon alpinus", "African hunting dog, hyena dog, Cape hunting dog, Lycaon pictus", "hyena, hyaena", "red fox, Vulpes vulpes", "kit fox, Vulpes macrotis", "Arctic fox, white fox, Alopex lagopus", "grey fox, gray fox, Urocyon cinereoargenteus", "tabby, tabby cat", "tiger cat", "Persian cat", "Siamese cat, Siamese", "Egyptian cat", "cougar, puma, catamount, mountain lion, painter, panther, Felis concolor", "lynx, catamount", "leopard, Panthera pardus", "snow leopard, ounce, Panthera uncia", "jaguar, panther, Panthera onca, Felis onca", "lion, king of beasts, Panthera leo", "tiger, Panthera tigris", "cheetah, chetah, Acinonyx jubatus", "brown bear, bruin, Ursus arctos", "American black bear, black bear, Ursus americanus, Euarctos americanus", "ice bear, polar bear, Ursus Maritimus, Thalarctos maritimus", "sloth bear, Melursus ursinus, Ursus ursinus", "mongoose", "meerkat, mierkat", "tiger beetle", "ladybug, ladybeetle, lady beetle, ladybird, ladybird beetle", "ground beetle, carabid beetle", "long-horned beetle, longicorn, longicorn beetle", "leaf beetle, chrysomelid", "dung beetle", "rhinoceros beetle", "weevil", "fly", "bee", "ant, emmet, pismire", "grasshopper, hopper", "cricket", "walking stick, walkingstick, stick insect", "cockroach, roach", "mantis, mantid", "cicada, cicala", "leafhopper", "lacewing, lacewing fly", "dragonfly, darning needle, devil's darning needle, sewing needle, snake feeder, snake doctor, mosquito hawk, skeeter hawk", "damselfly", "admiral", "ringlet, ringlet butterfly", "monarch, monarch butterfly, milkweed butterfly, Danaus plexippus", "cabbage butterfly", "sulphur butterfly, sulfur butterfly", "lycaenid, lycaenid butterfly", "starfish, sea star", "sea urchin", "sea cucumber, holothurian", "wood rabbit, cottontail, cottontail rabbit", "hare", "Angora, Angora rabbit", "hamster", "porcupine, hedgehog", "fox squirrel, eastern fox squirrel, Sciurus niger", "marmot", "beaver", "guinea pig, Cavia cobaya", "sorrel", "zebra", "hog, pig, grunter, squealer, Sus scrofa", "wild boar, boar, Sus scrofa", "warthog", "hippopotamus, hippo, river horse, Hippopotamus amphibius", "ox", "water buffalo, water ox, Asiatic buffalo, Bubalus bubalis", "bison", "ram, tup", "bighorn, bighorn sheep, cimarron, Rocky Mountain bighorn, Rocky Mountain sheep, Ovis canadensis", "ibex, Capra ibex", "hartebeest", "impala, Aepyceros melampus", "gazelle", "Arabian camel, dromedary, Camelus dromedarius", "llama", "weasel", "mink", "polecat, fitch, foulmart, foumart, Mustela putorius", "black-footed ferret, ferret, Mustela nigripes", "otter", "skunk, polecat, wood pussy", "badger", "armadillo", "three-toed sloth, ai, Bradypus tridactylus", "orangutan, orang, orangutang, Pongo pygmaeus", "gorilla, Gorilla gorilla", "chimpanzee, chimp, Pan troglodytes", "gibbon, Hylobates lar", "siamang, Hylobates syndactylus, Symphalangus syndactylus", "guenon, guenon monkey", "patas, hussar monkey, Erythrocebus patas", "baboon", "macaque", "langur", "colobus, colobus monkey", "proboscis monkey, Nasalis larvatus", "marmoset", "capuchin, ringtail, Cebus capucinus", "howler monkey, howler", "titi, titi monkey", "spider monkey, Ateles geoffroyi", "squirrel monkey, Saimiri sciureus", "Madagascar cat, ring-tailed lemur, Lemur catta", "indri, indris, Indri indri, Indri brevicaudatus", "Indian elephant, Elephas maximus", "African elephant, Loxodonta africana", "lesser panda, red panda, panda, bear cat, cat bear, Ailurus fulgens", "giant panda, panda, panda bear, coon bear, Ailuropoda melanoleuca", "barracouta, snoek", "eel", "coho, cohoe, coho salmon, blue jack, silver salmon, Oncorhynchus kisutch", "rock beauty, Holocanthus tricolor", "anemone fish", "sturgeon", "gar, garfish, garpike, billfish, Lepisosteus osseus", "lionfish", "puffer, pufferfish, blowfish, globefish", "abacus", "abaya", "academic gown, academic robe, judge's robe", "accordion, piano accordion, squeeze box", "acoustic guitar", "aircraft carrier, carrier, flattop, attack aircraft carrier", "airliner", "airship, dirigible", "altar", "ambulance", "amphibian, amphibious vehicle", "analog clock", "apiary, bee house", "apron", "ashcan, trash can, garbage can, wastebin, ash bin, ash-bin, ashbin, dustbin, trash barrel, trash bin", "assault rifle, assault gun", "backpack, back pack, knapsack, packsack, rucksack, haversack", "bakery, bakeshop, bakehouse", "balance beam, beam", "balloon", "ballpoint, ballpoint pen, ballpen, Biro", "Band Aid", "banjo", "bannister, banister, balustrade, balusters, handrail", "barbell", "barber chair", "barbershop", "barn", "barometer", "barrel, cask", "barrow, garden cart, lawn cart, wheelbarrow", "baseball", "basketball", "bassinet", "bassoon", "bathing cap, swimming cap", "bath towel", "bathtub, bathing tub, bath, tub", "beach wagon, station wagon, wagon, estate car, beach waggon, station waggon, waggon", "beacon, lighthouse, beacon light, pharos", "beaker", "bearskin, busby, shako", "beer bottle", "beer glass", "bell cote, bell cot", "bib", "bicycle-built-for-two, tandem bicycle, tandem", "bikini, two-piece", "binder, ring-binder", "binoculars, field glasses, opera glasses", "birdhouse", "boathouse", "bobsled, bobsleigh, bob", "bolo tie, bolo, bola tie, bola", "bonnet, poke bonnet", "bookcase", "bookshop, bookstore, bookstall", "bottlecap", "bow", "bow tie, bow-tie, bowtie", "brass, memorial tablet, plaque", "brassiere, bra, bandeau", "breakwater, groin, groyne, mole, bulwark, seawall, jetty", "breastplate, aegis, egis", "broom", "bucket, pail", "buckle", "bulletproof vest", "bullet train, bullet", "butcher shop, meat market", "cab, hack, taxi, taxicab", "caldron, cauldron", "candle, taper, wax light", "cannon", "canoe", "can opener, tin opener", "cardigan", "car mirror", "carousel, carrousel, merry-go-round, roundabout, whirligig", "carpenter's kit, tool kit", "carton", "car wheel", "cash machine, cash dispenser, automated teller machine, automatic teller machine, automated teller, automatic teller, ATM", "cassette", "cassette player", "castle", "catamaran", "CD player", "cello, violoncello", "cellular telephone, cellular phone, cellphone, cell, mobile phone", "chain", "chainlink fence", "chain mail, ring mail, mail, chain armor, chain armour, ring armor, ring armour", "chain saw, chainsaw", "chest", "chiffonier, commode", "chime, bell, gong", "china cabinet, china closet", "Christmas stocking", "church, church building", "cinema, movie theater, movie theatre, movie house, picture palace", "cleaver, meat cleaver, chopper", "cliff dwelling", "cloak", "clog, geta, patten, sabot", "cocktail shaker", "coffee mug", "coffeepot", "coil, spiral, volute, whorl, helix", "combination lock", "computer keyboard, keypad", "confectionery, confectionary, candy store", "container ship, containership, container vessel", "convertible", "corkscrew, bottle screw", "cornet, horn, trumpet, trump", "cowboy boot", "cowboy hat, ten-gallon hat", "cradle", "crane", "crash helmet", "crate", "crib, cot", "Crock Pot", "croquet ball", "crutch", "cuirass", "dam, dike, dyke", "desk", "desktop computer", "dial telephone, dial phone", "diaper, nappy, napkin", "digital clock", "digital watch", "dining table, board", "dishrag, dishcloth", "dishwasher, dish washer, dishwashing machine", "disk brake, disc brake", "dock, dockage, docking facility", "dogsled, dog sled, dog sleigh", "dome", "doormat, welcome mat", "drilling platform, offshore rig", "drum, membranophone, tympan", "drumstick", "dumbbell", "Dutch oven", "electric fan, blower", "electric guitar", "electric locomotive", "entertainment center", "envelope", "espresso maker", "face powder", "feather boa, boa", "file, file cabinet, filing cabinet", "fireboat", "fire engine, fire truck", "fire screen, fireguard", "flagpole, flagstaff", "flute, transverse flute", "folding chair", "football helmet", "forklift", "fountain", "fountain pen", "four-poster", "freight car", "French horn, horn", "frying pan, frypan, skillet", "fur coat", "garbage truck, dustcart", "gasmask, respirator, gas helmet", "gas pump, gasoline pump, petrol pump, island dispenser", "goblet", "go-kart", "golf ball", "golfcart, golf cart", "gondola", "gong, tam-tam", "gown", "grand piano, grand", "greenhouse, nursery, glasshouse", "grille, radiator grille", "grocery store, grocery, food market, market", "guillotine", "hair slide", "hair spray", "half track", "hammer", "hamper", "hand blower, blow dryer, blow drier, hair dryer, hair drier", "hand-held computer, hand-held microcomputer", "handkerchief, hankie, hanky, hankey", "hard disc, hard disk, fixed disk", "harmonica, mouth organ, harp, mouth harp", "harp", "harvester, reaper", "hatchet", "holster", "home theater, home theatre", "honeycomb", "hook, claw", "hoopskirt, crinoline", "horizontal bar, high bar", "horse cart, horse-cart", "hourglass", "iPod", "iron, smoothing iron", "jack-o'-lantern", "jean, blue jean, denim", "jeep, landrover", "jersey, T-shirt, tee shirt", "jigsaw puzzle", "jinrikisha, ricksha, rickshaw", "joystick", "kimono", "knee pad", "knot", "lab coat, laboratory coat", "ladle", "lampshade, lamp shade", "laptop, laptop computer", "lawn mower, mower", "lens cap, lens cover", "letter opener, paper knife, paperknife", "library", "lifeboat", "lighter, light, igniter, ignitor", "limousine, limo", "liner, ocean liner", "lipstick, lip rouge", "Loafer", "lotion", "loudspeaker, speaker, speaker unit, loudspeaker system, speaker system", "loupe, jeweler's loupe", "lumbermill, sawmill", "magnetic compass", "mailbag, postbag", "mailbox, letter box", "maillot", "maillot, tank suit", "manhole cover", "maraca", "marimba, xylophone", "mask", "matchstick", "maypole", "maze, labyrinth", "measuring cup", "medicine chest, medicine cabinet", "megalith, megalithic structure", "microphone, mike", "microwave, microwave oven", "military uniform", "milk can", "minibus", "miniskirt, mini", "minivan", "missile", "mitten", "mixing bowl", "mobile home, manufactured home", "Model T", "modem", "monastery", "monitor", "moped", "mortar", "mortarboard", "mosque", "mosquito net", "motor scooter, scooter", "mountain bike, all-terrain bike, off-roader", "mountain tent", "mouse, computer mouse", "mousetrap", "moving van", "muzzle", "nail", "neck brace", "necklace", "nipple", "notebook, notebook computer", "obelisk", "oboe, hautboy, hautbois", "ocarina, sweet potato", "odometer, hodometer, mileometer, milometer", "oil filter", "organ, pipe organ", "oscilloscope, scope, cathode-ray oscilloscope, CRO", "overskirt", "oxcart", "oxygen mask", "packet", "paddle, boat paddle", "paddlewheel, paddle wheel", "padlock", "paintbrush", "pajama, pyjama, pj's, jammies", "palace", "panpipe, pandean pipe, syrinx", "paper towel", "parachute, chute", "parallel bars, bars", "park bench", "parking meter", "passenger car, coach, carriage", "patio, terrace", "pay-phone, pay-station", "pedestal, plinth, footstall", "pencil box, pencil case", "pencil sharpener", "perfume, essence", "Petri dish", "photocopier", "pick, plectrum, plectron", "pickelhaube", "picket fence, paling", "pickup, pickup truck", "pier", "piggy bank, penny bank", "pill bottle", "pillow", "ping-pong ball", "pinwheel", "pirate, pirate ship", "pitcher, ewer", "plane, carpenter's plane, woodworking plane", "planetarium", "plastic bag", "plate rack", "plow, plough", "plunger, plumber's helper", "Polaroid camera, Polaroid Land camera", "pole", "police van, police wagon, paddy wagon, patrol wagon, wagon, black Maria", "poncho", "pool table, billiard table, snooker table", "pop bottle, soda bottle", "pot, flowerpot", "potter's wheel", "power drill", "prayer rug, prayer mat", "printer", "prison, prison house", "projectile, missile", "projector", "puck, hockey puck", "punching bag, punch bag, punching ball, punchball", "purse", "quill, quill pen", "quilt, comforter, comfort, puff", "racer, race car, racing car", "racket, racquet", "radiator", "radio, wireless", "radio telescope, radio reflector", "rain barrel", "recreational vehicle, RV, R.V.", "reel", "reflex camera", "refrigerator, icebox", "remote control, remote", "restaurant, eating house, eating place, eatery", "revolver, six-gun, six-shooter", "rifle", "rocking chair, rocker", "rotisserie", "rubber eraser, rubber, pencil eraser", "rugby ball", "rule, ruler", "running shoe", "safe", "safety pin", "saltshaker, salt shaker", "sandal", "sarong", "sax, saxophone", "scabbard", "scale, weighing machine", "school bus", "schooner", "scoreboard", "screen, CRT screen", "screw", "screwdriver", "seat belt, seatbelt", "sewing machine", "shield, buckler", "shoe shop, shoe-shop, shoe store", "shoji", "shopping basket", "shopping cart", "shovel", "shower cap", "shower curtain", "ski", "ski mask", "sleeping bag", "slide rule, slipstick", "sliding door", "slot, one-armed bandit", "snorkel", "snowmobile", "snowplow, snowplough", "soap dispenser", "soccer ball", "sock", "solar dish, solar collector, solar furnace", "sombrero", "soup bowl", "space bar", "space heater", "space shuttle", "spatula", "speedboat", "spider web, spider's web", "spindle", "sports car, sport car", "spotlight, spot", "stage", "steam locomotive", "steel arch bridge", "steel drum", "stethoscope", "stole", "stone wall", "stopwatch, stop watch", "stove", "strainer", "streetcar, tram, tramcar, trolley, trolley car", "stretcher", "studio couch, day bed", "stupa, tope", "submarine, pigboat, sub, U-boat", "suit, suit of clothes", "sundial", "sunglass", "sunglasses, dark glasses, shades", "sunscreen, sunblock, sun blocker", "suspension bridge", "swab, swob, mop", "sweatshirt", "swimming trunks, bathing trunks", "swing", "switch, electric switch, electrical switch", "syringe", "table lamp", "tank, army tank, armored combat vehicle, armoured combat vehicle", "tape player", "teapot", "teddy, teddy bear", "television, television system", "tennis ball", "thatch, thatched roof", "theater curtain, theatre curtain", "thimble", "thresher, thrasher, threshing machine", "throne", "tile roof", "toaster", "tobacco shop, tobacconist shop, tobacconist", "toilet seat", "torch", "totem pole", "tow truck, tow car, wrecker", "toyshop", "tractor", "trailer truck, tractor trailer, trucking rig, rig, articulated lorry, semi", "tray", "trench coat", "tricycle, trike, velocipede", "trimaran", "tripod", "triumphal arch", "trolleybus, trolley coach, trackless trolley", "trombone", "tub, vat", "turnstile", "typewriter keyboard", "umbrella", "unicycle, monocycle", "upright, upright piano", "vacuum, vacuum cleaner", "vase", "vault", "velvet", "vending machine", "vestment", "viaduct", "violin, fiddle", "volleyball", "waffle iron", "wall clock", "wallet, billfold, notecase, pocketbook", "wardrobe, closet, press", "warplane, military plane", "washbasin, handbasin, washbowl, lavabo, wash-hand basin", "washer, automatic washer, washing machine", "water bottle", "water jug", "water tower", "whiskey jug", "whistle", "wig", "window screen", "window shade", "Windsor tie", "wine bottle", "wing", "wok", "wooden spoon", "wool, woolen, woollen", "worm fence, snake fence, snake-rail fence, Virginia fence", "wreck", "yawl", "yurt", "web site, website, internet site, site", "comic book", "crossword puzzle, crossword", "street sign", "traffic light, traffic signal, stoplight", "book jacket, dust cover, dust jacket, dust wrapper", "menu", "plate", "guacamole", "consomme", "hot pot, hotpot", "trifle", "ice cream, icecream", "ice lolly, lolly, lollipop, popsicle", "French loaf", "bagel, beigel", "pretzel", "cheeseburger", "hotdog, hot dog, red hot", "mashed potato", "head cabbage", "broccoli", "cauliflower", "zucchini, courgette", "spaghetti squash", "acorn squash", "butternut squash", "cucumber, cuke", "artichoke, globe artichoke", "bell pepper", "cardoon", "mushroom", "Granny Smith", "strawberry", "orange", "lemon", "fig", "pineapple, ananas", "banana", "jackfruit, jak, jack", "custard apple", "pomegranate", "hay", "carbonara", "chocolate sauce, chocolate syrup", "dough", "meat loaf, meatloaf", "pizza, pizza pie", "potpie", "burrito", "red wine", "espresso", "cup", "eggnog", "alp", "bubble", "cliff, drop, drop-off", "coral reef", "geyser", "lakeside, lakeshore", "promontory, headland, head, foreland", "sandbar, sand bar", "seashore, coast, seacoast, sea-coast", "valley, vale", "volcano", "ballplayer, baseball player", "groom, bridegroom", "scuba diver", "rapeseed", "daisy", "yellow lady's slipper, yellow lady-slipper, Cypripedium calceolus, Cypripedium parviflorum", "corn", "acorn", "hip, rose hip, rosehip", "buckeye, horse chestnut, conker", "coral fungus", "agaric", "gyromitra", "stinkhorn, carrion fungus", "earthstar", "hen-of-the-woods, hen of the woods, Polyporus frondosus, Grifola frondosa", "bolete", "ear, spike, capitulum", "toilet tissue, toilet paper, bathroom tissue"];

  /* ImageNet 클래스명 → 장면 태그(다중 라벨). top-5 확률을 태그별로 합산해 상위 태그를 고른다. */
  var SCENE_RULES = [
    { tag: '바다·수변', re: /seashore|seacoast|lakeside|sandbar|breakwater|pier|dock|coral reef|container ship|lifeboat|speedboat|fireboat|catamaran|trimaran|schooner|yawl|ketch|sailing|wreck|lighthouse|beacon|seawall|jetty|harbor|rowboat|canoe|paddlewheel|ocean/i },
    { tag: '산·자연', re: /valley|cliff|volcano|geyser|\balp\b|promontory|mountain tent|snowmobile|snowplow|ice shelf|fountain|forest|woodland|meadow|glacier|coral fungus/i },
    { tag: '도시·건축', re: /church|castle|palace|monastery|library|dome|cinema|restaurant|bookshop|bakery|viaduct|suspension bridge|steel arch bridge|water tower|mobile home|traffic light|street sign|streetcar|spotlight|stage|triumphal arch|obelisk|barn|greenhouse/i },
    { tag: '꽃·식물', re: /daisy|orchid|poppy|sunflower|mushroom|fungus|buckeye|acorn|rapeseed|dandelion|potted|planter|tree|oak|maple|palm|pine|bonsai/i },
    { tag: '음식·카페', re: /espresso|red wine|pizza|ice cream|hotdog|cheeseburger|burrito|bagel|pretzel|menu|teapot|coffee|wine bottle|beer glass|cocktail|grocery/i },
    { tag: '장비·카메라', re: /reflex camera|polaroid|projector|lens|binocular|telescope|microscope|tripod|monitor|computer|notebook|laptop|keyboard|mouse|cassette|radio|television|ipod|hand-held computer|digital clock/i },
    { tag: '동물', re: /dog|cat\b|bird|fish|horse|cow|sheep|elephant|bear|zebra|giraffe|tiger|lion|wolf|fox|deer|monkey|gorilla|panda|rabbit|hamster|shark|whale|dolphin|frog|turtle|snake|butterfly|beetle|ladybug|spider|crab|lobster|owl|eagle|parrot|penguin|duck|goose|swan|hen|rooster|ostrich|flamingo|pelican|albatross|heron/i },
    { tag: '탈것·이동', re: /airliner|warplane|bullet train|locomotive|streetcar|sports car|convertible|limousine|jeep|minivan|moving van|garbage truck|fire engine|trailer truck|motor scooter|moped|bicycle|mountain bike|tricycle|bus\b|trolleybus|cab\b|ambulance|yacht|schooner|lifeboat|speedboat/i },
    { tag: '실내·일상', re: /barber|shoe shop|tobacco shop|toy shop|furniture|wardrobe|chest|bookcase|desk|table lamp|stove|refrigerator|microwave|sink|bathtub|shower|broom|vacuum|sewing/i }
  ];

  /* v17: ADE20K 150 클래스 한글 라벨 (SegFormer-B0 ADE20K) */
  var ADE_KO = ['벽', '건물', '하늘', '바닥', '나무', '천장', '도로', '침대', '창문', '잔디', '수납장', '인도', '사람', '흙', '문', '탁자', '산', '식물', '커튼', '의자', '자동차', '물', '그림', '소파', '선반', '집', '바다', '거울', '러그', '들판', '안락의자', '좌석', '울타리', '책상', '바위', '옷장', '조명', '욕조', '난간', '쿠션', '받침대', '상자', '기둥', '간판', '서랍장', '카운터', '모래', '싱크대', '고층빌딩', '벽난로', '냉장고', '관람석', '오솔길', '계단', '활주로', '케이스', '당구대', '베개', '스크린도어', '계단참', '강', '다리', '책장', '블라인드', '커피테이블', '변기', '꽃', '책', '언덕', '벤치', '조리대', '스토브', '야자수', '주방섬', '컴퓨터', '회전의자', '배', '바', '오락기', '오두막', '버스', '타월', '조명', '트럭', '탑', '샹들리에', '차양', '가로등', '부스', 'TV', '비행기', '흙길', '의류', '기둥', '대지', '난간', '에스컬레이터', '발받침', '병', '뷔페', '포스터', '무대', '밴', '배', '분수', '컨베이어', '캐노피', '세탁기', '장난감', '수영장', '스툴', '배럴', '바구니', '폭포', '텐트', '가방', '미니바이크', '요람', '오븐', '공', '음식', '계단', '탱크', '상호', '전자레인지', '화분', '동물', '자전거', '호수', '식기세척기', '스크린', '담요', '조각상', '후드', '벽등', '화병', '신호등', '쟁반', '쓰레기통', '선풍기', '부두', '모니터', '접시', '모니터', '게시판', '샤워', '라디에이터', '유리', '시계', '깃발'];

  var state = {
    inited: false, failed: false, reason: '',
    workers: [], workerCount: 0, seq: 1, jobs: {}, queue: [], runs: 0, failCount: 0, timeouts: 0,
    lastMs: 0, lastBreak: null, totalMs: 0,
    segRuns: 0, segFailCount: 0, segLastMs: 0, segLoadMs: 0, segActive: false,
    /* v18: heavy 워커(세그·깊이·CLIP 직렬) + 깊이/시맨틱 통계 */
    hw: { seg: null, depth: null, clip: null }, heavyQueue: [], heavyJobs: {}, heavySeq: 1, heavyBusy: false, heavyActive: null,
    heavyTimeouts: 0, heavySpawns: 0, heavyLastFail: '', deepRuns: 0, deepFailCount: 0, depthLastMs: 0, clipLastMs: 0, deepLoadDepthMs: 0, deepLoadClipMs: 0,
    depthRuns: 0, clipRuns: 0
  };
  var maskCache = {};          // photoId → { w:128, h:128, label, sky, subject, summary }
  var MASK_LIMIT = 12;         // 메모리 절약: 최근 12장 마스크만 보관 (LRU)
  var maskOrder = [];
  var deepCache = {};          // photoId → { summary, map:Uint8Array(64*64), w:64, h:64, clip } (깊이맵은 메모리에만)
  var DEEP_LIMIT = 8, DEEP_MAX_SIDE = 768;   /* v18: CLIP 양자화 모델 입력 안정화 — 미리보기 최대 1024px */
  var deepOrder = [];
  var JOB_TIMEOUT = 25000, SEG_TIMEOUT = 45000, DEEP_TIMEOUT = 90000;

  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function isSupported() {
    return typeof root.Worker === 'function' && typeof root.OffscreenCanvas === 'function' && typeof root.createImageBitmap === 'function';
  }

  function spawnWorker() {
    var w = new Worker(WORKER_URL);
    w.__busy = false; w.__job = null; w.__timer = null;
    var wk = w;
    wk.onmessage = function (ev) { onMessage(ev, wk); };
    wk.onerror = function (ev) {
      if (ev && ev.preventDefault) { try { ev.preventDefault(); } catch (e) {} }
      failJob(wk, 'worker error: ' + ((ev && ev.message) || 'unknown'), true);
    };
    wk.onmessageerror = function () { failJob(wk, 'worker message error', true); };
    return wk;
  }

  function init() {
    if (state.inited) return;
    state.inited = true;
    if (!isSupported()) { state.failed = true; state.reason = 'worker/offscreen unsupported'; return; }
    var cores = (typeof navigator !== 'undefined' && navigator.hardwareConcurrency) ? navigator.hardwareConcurrency : 4;
    var n = Math.max(1, Math.min(MAX_WORKERS, (cores || 4) - 1));
    for (var i = 0; i < n; i++) {
      try { state.workers.push(spawnWorker()); state.workerCount++; }
      catch (e) { break; }
    }
    if (!state.workerCount) { state.failed = true; state.reason = 'worker create failed'; }
  }

  /* v17: 응답 없는 워커 종료 → 새 워커로 교체 (OOM·데드락 복구) */
  function replaceWorker(wk) {
    var idx = state.workers.indexOf(wk);
    try { if (wk.__timer) clearTimeout(wk.__timer); } catch (e0) {}
    try { wk.terminate(); } catch (e1) {}
    if (idx === -1) return;
    try { state.workers[idx] = spawnWorker(); }
    catch (e2) {
      state.workers.splice(idx, 1); state.workerCount = state.workers.length;
      if (!state.workerCount) { state.failed = true; state.reason = 'worker recreate failed'; }
    }
  }

  function failJob(wk, msg, recycle) {
    var jobId = wk.__job;
    if (wk.__timer) { clearTimeout(wk.__timer); wk.__timer = null; }
    wk.__busy = false; wk.__job = null;
    var j = jobId != null ? state.jobs[jobId] : null;
    if (jobId != null) delete state.jobs[jobId];
    if (j && j.kind === 'seg') state.segActive = false;
    if (j) {
      if (j.kind === 'seg') state.segFailCount++; else state.failCount++;
      try { j.resolve({ ok: false, fallback: true, reason: msg }); } catch (e) {}
    }
    if (recycle) replaceWorker(wk);
    pump();
  }

  function onMessage(ev, wk) {
    var d = ev.data;
    if (!d || !d.__psai_r) return;
    if (wk.__timer) { clearTimeout(wk.__timer); wk.__timer = null; }
    var jobId = wk.__job;
    wk.__busy = false; wk.__job = null;
    var job = jobId != null ? state.jobs[jobId] : null;
    if (jobId != null) delete state.jobs[jobId];
    if (job) {
      if (job.kind === 'seg') state.segActive = false;
      if (!d.ok) {
        if (job.kind === 'seg') state.segFailCount++; else state.failCount++;
        job.resolve({ ok: false, fallback: true, reason: d.error || 'inference failed' });
      } else if (job.kind === 'seg') {
        state.segRuns++;
        state.segLastMs = d.ms ? d.ms.total : 0;
        state.segLoadMs = d.ms ? d.ms.load : 0;
        try { job.resolve(describeSeg(d)); } catch (eS) { job.resolve({ ok: false, fallback: true, reason: 'seg decode failed' }); }
      } else {
        state.runs++;
        state.lastMs = d.ms ? (d.ms.obj + d.ms.cls) : 0;
        state.lastBreak = d.ms || null;
        state.totalMs += state.lastMs;
        job.resolve(describe(d, job.w, job.h));
      }
    }
    pump();
  }

  function pump() {
    while (state.queue.length) {
      var free = null;
      for (var i = 0; i < state.workers.length; i++) { if (!state.workers[i].__busy) { free = state.workers[i]; break; } }
      if (!free) return;
      /* v18: 워커 풀은 obj+cls 전용. 세그·깊이·CLIP(heavy)은 전용 heavy 워커가 직렬 처리한다. */
      var job = state.queue.shift();
      if (job.kind === 'seg' || job.kind === 'deep') { state.queue.unshift(job); return; }
      free.__busy = true; free.__job = job.id;
      state.jobs[job.id] = job;
      (function (wk0, j0) {
        var limit = j0.kind === 'seg' ? SEG_TIMEOUT : JOB_TIMEOUT;
        wk0.__timer = setTimeout(function () {
          if (wk0.__job !== j0.id) return;
          state.timeouts++;
          failJob(wk0, 'timeout ' + limit + 'ms', true);
        }, limit);
        try { wk0.postMessage({ __psai: 1, id: j0.id, buf: j0.buf, w: j0.w, h: j0.h, kind: j0.kind || '' }, [j0.buf]); }
        catch (e) {
          if (wk0.__timer) { clearTimeout(wk0.__timer); wk0.__timer = null; }
          wk0.__busy = false; wk0.__job = null; delete state.jobs[j0.id];
          if (j0.kind === 'seg') state.segFailCount++; else state.failCount++;
          j0.resolve({ ok: false, fallback: true, reason: 'postMessage failed' });
        }
      })(free, job);
    }
  }


  /* ---------- v18: heavy 워커 2기 — seg 전용(PP-MobileSeg+U2NetP) · deep 전용(Depth V2+CLIP)
   *   두 워커를 쓰지만 heavyBusy 전역 뮤텍스로 한 번에 1잡만 실행해 추론 메모리 피크를 1벌로 묶는다.
   *   (한 워커에 4모델을 다 올리면 세그 512×512 추론 피크에서 WASM 힙이 커져 렌더러가 OOM 크래시 → 분리)
   *   워커가 오류/타임아웃으로 죽으면 terminate 후 다음 잡 때 새 워커로 다시 띄운다(누수 방지). */
  function spawnHeavyWorker(kind) {
    var w = new Worker(WORKER_URL);
    w.__busy = false; w.__job = null; w.__timer = null; w.__kind = kind;
    w.onmessage = function (ev) { onHeavyMessage(ev, w); };
    w.onerror = function (ev) {
      if (ev && ev.preventDefault) { try { ev.preventDefault(); } catch (e) {} }
      if (state.heavyActive === w) failHeavy('worker error: ' + ((ev && ev.message) || 'unknown'), true);
    };
    w.onmessageerror = function () { if (state.heavyActive === w) failHeavy('worker message error', true); };
    return w;
  }
  function ensureHeavy(kind) {
    if (!state.hw[kind]) { try { state.hw[kind] = spawnHeavyWorker(kind); } catch (e) { state.hw[kind] = null; } }
    return state.hw[kind];
  }
  function dropHeavy(kind) {
    var hw = state.hw[kind];
    if (hw) {
      try { if (hw.__timer) clearTimeout(hw.__timer); } catch (e0) {}
      try { hw.terminate(); } catch (e1) {}
    }
    state.hw[kind] = null;
    if (state.heavyActive === hw) state.heavyActive = null;
  }
  function failHeavy(msg, recycle) {
    state.heavyLastFail = String(msg || '');
    var hw = state.heavyActive;
    var kind = hw && hw.__kind ? hw.__kind : null;
    var jobId = hw && hw.__job != null ? hw.__job : null;
    if (hw && hw.__timer) { clearTimeout(hw.__timer); hw.__timer = null; }
    if (hw) { hw.__busy = false; hw.__job = null; }
    state.heavyBusy = false; state.heavyActive = null;
    var j = jobId != null ? state.heavyJobs[jobId] : null;
    if (jobId != null) delete state.heavyJobs[jobId];
    if (j) {
      if (j.kind === 'seg') state.segFailCount++; else state.deepFailCount++;
      state.failCount++;
      try { j.resolve({ ok: false, fallback: true, reason: msg }); } catch (e) {}
    }
    if (recycle && kind) dropHeavy(kind);
    pumpHeavy();
  }
  function onHeavyMessage(ev, hw) {
    var d = ev.data;
    if (!d || !d.__psai_r) return;
    if (hw !== state.heavyActive) return;   // 오래된/중복 응답 무시
    if (hw.__timer) { clearTimeout(hw.__timer); hw.__timer = null; }
    var kind = hw.__kind;
    var jobId = hw.__job != null ? hw.__job : null;
    hw.__busy = false; hw.__job = null;
    state.heavyBusy = false; state.heavyActive = null;
    var job = jobId != null ? state.heavyJobs[jobId] : null;
    if (jobId != null) delete state.heavyJobs[jobId];
    if (job) {
      if (!d.ok) {
        state.heavyLastFail = 'result: ' + (d.error || 'inference failed');
        if (job.kind === 'seg') state.segFailCount++; else state.deepFailCount++;
        job.resolve({ ok: false, fallback: true, reason: d.error || 'inference failed' });
      } else if (job.kind === 'seg') {
        state.segRuns++;
        state.segLastMs = d.ms ? d.ms.total : 0;
        state.segLoadMs = d.ms ? d.ms.load : 0;
        try { job.resolve(describeSeg(d)); } catch (eS) { job.resolve({ ok: false, fallback: true, reason: 'seg decode failed' }); }
      } else if (job.kind === 'depth') {
        state.depthRuns++;
        state.deepRuns++;
        state.depthLastMs = d.ms ? d.ms.depth : 0;
        state.deepLoadDepthMs = d.ms ? d.ms.load : 0;
        job.resolve({ ok: true, depth: d.depth || null, ms: d.ms || null });
      } else if (job.kind === 'clip') {
        state.clipRuns++;
        state.clipLastMs = d.ms ? d.ms.clip : 0;
        state.deepLoadClipMs = d.ms ? d.ms.load : 0;
        job.resolve({ ok: true, clip: d.clip || null, ms: d.ms || null });
      }
    }
    /* v18: 작업이 끝난 무거운 워커는 곧바로 종료해 WASM 힙을 회수한다(모델 상주 최대 1종 · 다음 잡 때 새 워커로 지연 로드) */
    if (kind) dropHeavy(kind);
    pumpHeavy();
  }
  function pumpHeavy() {
    if (state.heavyBusy || !state.heavyQueue.length) return;
    var job = state.heavyQueue.shift();
    var hw = ensureHeavy(job.kind);
    if (!hw) {
      if (job.kind === 'seg') state.segFailCount++; else state.deepFailCount++;
      try { job.resolve({ ok: false, fallback: true, reason: 'heavy worker unavailable' }); } catch (e) {}
      pumpHeavy();
      return;
    }
    state.heavyBusy = true; state.heavyActive = hw;
    hw.__busy = true; hw.__job = job.id;
    state.heavyJobs[job.id] = job;
    var limit = job.kind === 'seg' ? SEG_TIMEOUT : DEEP_TIMEOUT;
    hw.__timer = setTimeout(function () {
      if (state.heavyActive !== hw || hw.__job !== job.id) return;
      state.heavyTimeouts++; state.timeouts++;
      failHeavy('timeout ' + limit + 'ms', true);
    }, limit);
    try { hw.postMessage({ __psai: 1, id: job.id, buf: job.buf, w: job.w, h: job.h, kind: job.kind }, [job.buf]); }
    catch (e) {
      if (hw.__timer) { clearTimeout(hw.__timer); hw.__timer = null; }
      hw.__busy = false; hw.__job = null; state.heavyBusy = false; state.heavyActive = null;
      delete state.heavyJobs[job.id];
      if (job.kind === 'seg') state.segFailCount++; else state.deepFailCount++;
      job.resolve({ ok: false, fallback: true, reason: 'postMessage failed' });
      pumpHeavy();
    }
  }
  function enqueueHeavy(rgba, w, h, kind) {
    if (!isSupported()) return Promise.resolve({ ok: false, fallback: true, reason: 'heavy worker unavailable' });
    var copy;
    try { copy = new Uint8ClampedArray(rgba).buffer; } catch (e) { return Promise.resolve({ ok: false, fallback: true, reason: 'copy failed' }); }
    return new Promise(function (resolve) {
      var job = { id: state.heavySeq++, buf: copy, w: w, h: h, kind: kind, resolve: resolve };
      state.heavyQueue.push(job);
      pumpHeavy();
    });
  }

  /* v18: CLIP 프롬프트 한글 라벨 + 시맨틱 요약 변환 */
  var DEEP_KO = {
    pro_fineart: '파인아트 프로 인상', pro_editorial: '에디토리얼 프로 인상', pro_award: '수상작·마스터 인상', pro_commercial: '상업 프로 인상', pro_gallery: '갤러리 전시작 인상',
    snap_casual: '휴대폰 스냅 느낌', snap_flash: '직광 플래시 아마추어 느낌', snap_blur: '흔들린 아마추어 느낌', snap_mistake: '구도·노출 실수 느낌',
    light_soft: '부드러운 확산광', light_golden: '골든아워 역광·림라이트', light_blue: '블루아워 블루 톤', light_dramatic: '극적 명암(키아로스쿠로)', light_neon: '야간 네온 인공광', light_window: '창가 자연광',
    light_harsh: '한낮 강한 햇빛', light_flat: '밋밋한 균일광', light_dark: '어두운 저노출', light_over: '과노출·하얗게 날아감',
    comp_thirds: '삼분할 교점 배치', comp_symmetry: '대칭·반영 구도', comp_leading: '리딩라인 유도', comp_minimal: '미니멀 여백', comp_frame: '프레임 인 프레임', comp_layers: '전경·중경·배경 레이어',
    comp_clutter: '복잡한 배경', comp_center: '중앙 배치 스냅 구도', comp_cut: '가장자리 잘림', comp_tilt: '기울어진 수평',
    col_harmonious: '조화로운 배색', col_vibrant: '선명한 채도', col_muted: '절제된 저채도', col_mono: '모노크롬', col_pastel: '파스텔', col_oversat: '과포화', col_muddy: '탁한 색', col_warm: '따뜻한 톤', col_cool: '차가운 톤', col_complement: '보색 대비(틸·오렌지)',
    mood_serene: '고요·평온', mood_nostalgic: '노스탤지어·그리움', mood_dramatic: '긴장·드라마틱', mood_joyful: '활기·기쁨', mood_lonely: '고독·사색', mood_romantic: '로맨틱·다정', mood_mysterious: '신비·몽환', mood_epic: '웅장·숭고', mood_cold: '냉정·건조', mood_cozy: '아늑·일상',
    story_decisive: '결정적 순간의 거리 사진', story_doc: '다큐멘터리·휴먼 감정', story_portrait: '표정·성격이 드러나는 인물', story_place: '장소의 분위기', story_abstract: '빛과 형태의 추상', story_record: '기록용 스틸', story_generic: '주제 없이 무작위',
    g_portrait: '인물', g_landscape: '풍경', g_night: '야경', g_astro: '천체', g_arch: '건축·실내', g_food: '음식', g_macro: '접사', g_street: '거리·스냅', g_abstract: '추상',
    dep_layered: '깊이감 있는 레이어', dep_bokeh: '얕은 심도·보케', dep_flat: '납작한 압축 시점', dep_wide: '팬포커스 풍경', dep_isolated: '배경에서 분리된 주제',
    tech_sharp: '또렷한 디테일', tech_soft: '약간 흐릿·초점 흐림', tech_noisy: '고감도 노이즈', tech_clean: '깨끗한 화질',
    orig_unique: '독창적 시점', orig_artistic: '예술적 실험', orig_cliche: '흔한 클리셰', orig_ordinary: '평범한 기록'
  };

  /* heavy 워커 응답(깊이+CLIP) → 요약 객체. 64×64 깊이맵은 deepCache 에만 보관하고 raw 에는 수치 요약만 남긴다. */
  function describeDeep(d) {
    var out = { ok: false, engine: 'Depth Anything V2 Small + CLIP ViT-B/32', ms: d.ms || null };
    if (d.depth) {
      var dm = d.depth.metrics || {};
      out.ok = true;
      out.depth = {
        ok: true, engine: 'Depth Anything V2 Small (int8)', model: 'depth_anything_v2_small_quant.onnx',
        nearPct: dm.nearPct, midPct: dm.midPct, farPct: dm.farPct,
        contrast: dm.contrast, centerDelta: dm.centerDelta, topFar: dm.topFar, bottomNear: dm.bottomNear,
        perspective: dm.perspective, seam: dm.seam, farZeroPct: dm.farZeroPct, hotspot: dm.hotspot || null,
        shape: dm.shape || null, ms: d.ms ? d.ms.depth : 0, loadMs: d.ms ? d.ms.loadDepth : 0
      };
      out.depth.map = d.depth.map || null;   /* 64×64 깊이맵(메모리 캐시 전용 — 저장 안 함) */
    } else out.depth = { ok: false, reason: d.depthError || 'depth failed' };
    if (d.clip) {
      out.ok = true;
      var top = d.clip.top || {}, groups = d.clip.groups || {};
      var imp = {};
      Object.keys(top).forEach(function (gid) {
        imp[gid] = { id: top[gid].id, ko: DEEP_KO[top[gid].id] || top[gid].id, p: top[gid].p };
      });
      function mass(gid, prefix) {
        var sum = 0;
        (groups[gid] || []).forEach(function (x) { if (String(x[0]).indexOf(prefix) === 0) sum += x[1]; });
        return Math.round(sum * 1000) / 1000;
      }
      var proMass = mass('pro', 'pro_'), snapMass = mass('pro', 'snap_');
      var moods = (groups.mood || []).slice(0, 3).map(function (x) { return { id: x[0], ko: DEEP_KO[x[0]] || x[0], p: x[1] }; });
      out.clip = {
        ok: true, engine: 'CLIP ViT-B/32 (zero-shot · 사전 계산 텍스트 임베딩)', model: 'clip_vit_b32_vision_quant.onnx',
        pro: proMass, amateur: snapMass,
        lightGood: mass('light', 'light_') - mass('light', 'light_harsh') - mass('light', 'light_flat') - mass('light', 'light_dark') - mass('light', 'light_over'),
        compGood: mass('comp', 'comp_') - mass('comp', 'comp_clutter') - mass('comp', 'comp_center') - mass('comp', 'comp_cut') - mass('comp', 'comp_tilt'),
        top: top, imp: imp, moods: moods, groups: groups,
        ms: d.clip.ms || 0, loadMs: d.ms ? d.ms.loadClip : 0
      };
    } else out.clip = { ok: false, reason: d.clipError || 'clip failed' };
    return out;
  }

  /* 세그멘테이션 응답 → 요약(클래스 점유율) + 128×128 마스크 3종 */
  function describeSeg(d) {
    var N = 128 * 128;
    var counts = d.counts || [];
    var top = [];
    var pctOf = {};
    counts.forEach(function (c) {
      var id = c[0], pct = Math.round(c[1] / N * 1000) / 10;
      var label = ADE_LABEL[id] || ('class' + id);
      top.push({ id: id, label: label, ko: ADE_KO[id] || label, pct: pct });
      pctOf[id] = pct;
    });
    var subjSum = 0, skySum = 0;
    for (var i = 0; i < N; i++) { if (d.subject[i] > 128) subjSum++; skySum += d.sky[i]; }
    return {
      ok: true, kind: 'seg', engine: 'PP-MobileSeg-Base ADE20K + U2NetP',
      models: { seg: 'pp_mobileseg_base_ade20k_128.onnx', subject: 'u2netp.onnx' },
      top: top.slice(0, 8),
      skyPct: Math.round(skySum / N / 255 * 1000) / 10,
      personPct: pctOf[12] || 0, subjectPct: Math.round(subjSum / N * 1000) / 10,
      treePct: pctOf[4] || 0, waterPct: Math.round(((pctOf[21] || 0) + (pctOf[26] || 0) + (pctOf[60] || 0) + (pctOf[128] || 0)) * 10) / 10,
      buildingPct: Math.round(((pctOf[1] || 0) + (pctOf[48] || 0) + (pctOf[25] || 0)) * 10) / 10,
      ms: d.ms || null,
      masks: { w: 128, h: 128, label: d.label, sky: d.sky, subject: d.subject }
    };
  }

  /* 워커 응답(인덱스 기반) → 라벨·태그가 붙은 설명 객체 */
  function describe(d, w, h) {
    var dets = [];
    var occSum = 0, personBoxes = [];
    var seen = {};
    (d.dets || []).forEach(function (x) {
      var cls = x[0], score = x[1], x1 = x[2], y1 = x[3], x2 = x[4], y2 = x[5];
      var label = COCO[cls] || ('obj' + cls);
      var area = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
      occSum += area;
      dets.push({ cls: cls, label: label, labelKo: COCO_KO[cls] || label, score: score, x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
      if (label === 'person') personBoxes.push({ x: x1, y: y1, w: x2 - x1, h: y2 - y1, score: score });
      if (!seen[label]) seen[label] = { label: label, labelKo: COCO_KO[cls] || label, score: score, count: 0 };
      seen[label].count++;
      if (score > seen[label].score) seen[label].score = score;
    });
    var mainObjects = Object.keys(seen).map(function (k) { return seen[k]; })
      .sort(function (a, b) { return b.score - a.score; }).slice(0, 5);
    // 구도 균형: 인물 무게중심 → 3분할 교차점/중앙 중 가장 가까운 점까지의 거리
    var balance = null;
    if (personBoxes.length) {
      var sx = 0, sy = 0, sw = 0;
      personBoxes.forEach(function (b) { var a = b.w * b.h; sx += (b.x + b.w / 2) * a; sy += (b.y + b.h / 2) * a; sw += a; });
      var cx = sw > 0 ? sx / sw : 0.5, cy = sw > 0 ? sy / sw : 0.5;
      var pts = [[0.5, 0.5], [1 / 3, 1 / 3], [2 / 3, 1 / 3], [1 / 3, 2 / 3], [2 / 3, 2 / 3]];
      var best = 99;
      pts.forEach(function (p) { var dd = Math.hypot(cx - p[0], cy - p[1]); if (dd < best) best = dd; });
      balance = Math.round(clamp(100 * (1 - best / 0.34), 0, 100));
    }
    var occupancy = Math.round(clamp(occSum * 100, 0, 100));
    // 장면 태그(다중 라벨): top-5 확률을 규칙별로 합산
    var tags = {}, top5 = [];
    (d.top5 || []).forEach(function (t) {
      var idx = t[0], p = t[1];
      var label = IMAGENET[idx] || ('class ' + idx);
      top5.push({ idx: idx, label: label, p: Math.round(p * 1000) / 1000 });
      for (var ri = 0; ri < SCENE_RULES.length; ri++) {
        if (SCENE_RULES[ri].re.test(label)) { tags[SCENE_RULES[ri].tag] = (tags[SCENE_RULES[ri].tag] || 0) + p; }
      }
    });
    var sceneTags = Object.keys(tags).map(function (k) { return { tag: k, p: Math.round(tags[k] * 1000) / 1000 }; })
      .filter(function (x) { return x.p >= 0.08; }).sort(function (a, b) { return b.p - a.p; }).slice(0, 4);
    return {
      ok: true, engine: 'NanoDet-Plus + MobileNetV3', models: { obj: 'nanodet_plus_m_1.5x_416', cls: 'mobilenetv3_large_100.ra_in1k' },
      dets: dets.slice(0, 10), persons: personBoxes.length, mainObjects: mainObjects,
      occupancy: occupancy, top5: top5, sceneTags: sceneTags, balance: balance,
      ms: d.ms ? { obj: d.ms.obj, cls: d.ms.cls, total: d.ms.total } : null
    };
  }

  /* RGBA 버퍼(w×h)를 복사해 워커로 보내고 분석 결과를 돌려준다. 절대 reject 하지 않는다. */
  function enqueue(rgba, w, h, kind) {
    init();
    if (state.failed || !state.workerCount) return Promise.resolve({ ok: false, fallback: true, reason: state.reason || 'unavailable' });
    var copy;
    try { copy = new Uint8ClampedArray(rgba).buffer; } catch (e) { return Promise.resolve({ ok: false, fallback: true, reason: 'copy failed' }); }
    return new Promise(function (resolve) {
      var job = { id: state.seq++, buf: copy, w: w, h: h, kind: kind || '', resolve: resolve };
      state.queue.push(job);
      pump();
    });
  }
  function analyze(rgba, w, h) { return enqueue(rgba, w, h, ''); }
  function analyzeSeg(rgba, w, h) { return enqueueHeavy(rgba, w, h, 'seg'); }
  /* v18: 깊이 잡 → CLIP 잡을 각각 전용 워커에서 순차 실행(모델 동시 상주 0). 결과를 describeDeep 이 아는 모양으로 합친다. */
  function analyzeDeep(rgba, w, h) {
    var t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    return enqueueHeavy(rgba, w, h, 'depth').then(function (dep) {
      if (!dep || !dep.ok) {
        var ms0 = { depth: 0, clip: 0, total: 0, loadDepth: 0, loadClip: 0 };
        return { ok: false, engine: 'Depth Anything V2 Small + CLIP ViT-B/32', ms: ms0, depthError: (dep && dep.reason) || 'depth failed' };
      }
      return enqueueHeavy(rgba, w, h, 'clip').then(function (clp) {
        var now = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
        var ms = {
          depth: dep.ms ? dep.ms.depth : 0, clip: (clp && clp.ms) ? clp.ms.clip : 0,
          total: Math.round(now - t0), loadDepth: dep.ms ? dep.ms.load : 0, loadClip: (clp && clp.ms) ? clp.ms.load : 0
        };
        var out = { ok: true, engine: 'Depth Anything V2 Small + CLIP ViT-B/32', ms: ms, depth: dep.depth || null };
        if (clp && clp.ok && clp.clip) out.clip = clp.clip; else out.clipError = (clp && clp.reason) || 'clip failed';
        return out;
      });
    });
  }

  /* v17: 사진 id → 세그멘테이션 마스크(캐시) — 필요할 때만 사진 blob 에서 계산한다.
   * 반환: { ok, summary, masks:{w,h,label,sky,subject} } — 실패해도 reject 하지 않는다.
   * 같은 사진에 동시 요청이 들어오면 진행 중인 작업을 공유하고(단일 비행), 첫 시도가 워커 오류/타임아웃으로 실패하면
   * 워커 교체를 기다렸다가 1회만 재시도한다(두 워커가 동시에 모델을 올려 OOM 나는 상황 방지). */
  var segPending = {};
  function masksFor(photoId) {
    if (maskCache[photoId]) {
      var hit = maskCache[photoId];
      maskOrder = maskOrder.filter(function (x) { return x !== photoId; }); maskOrder.push(photoId);
      return Promise.resolve({ ok: true, summary: hit.summary, masks: hit });
    }
    if (segPending[photoId]) return segPending[photoId];
    var attempt = function (n) {
      return masksForOnce(photoId).then(function (r) {
        if (r && r.ok) return r;
        if (n >= 2) return r;
        state.segFailCount = Math.max(0, state.segFailCount - 1);   // 재시도 몫은 실패로 세지 않는다
        return new Promise(function (res) { setTimeout(function () { res(masksForOnce(photoId, true)); }, 400); })
          .then(function (r2) { return (r2 && r2.ok) ? r2 : { ok: false, fallback: true, reason: (r2 && r2.reason) || 'seg retry failed' }; });
      });
    };
    var pr = attempt(1).then(function (r) { delete segPending[photoId]; return r; }, function () { delete segPending[photoId]; return { ok: false, fallback: true, reason: 'seg error' }; });
    segPending[photoId] = pr;
    return pr;
  }

  function masksForOnce(photoId, retry) {
    if (!root.PSApp || !root.PSApp.getPhotoBlob) return Promise.resolve({ ok: false, fallback: true, reason: 'no app api' });
    return bestBlobForAI(photoId).then(function (res) {
      if (!res || !res.blob) return { ok: false, fallback: true, reason: 'no blob' };
      var url = URL.createObjectURL(res.blob);
      return new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () {
          try {
            var side = Math.max(img.naturalWidth, img.naturalHeight) || 1;
            var sc = Math.min(1, 512 / side);
            var w = Math.max(1, Math.round(img.naturalWidth * sc)), h = Math.max(1, Math.round(img.naturalHeight * sc));
            var c = document.createElement('canvas'); c.width = w; c.height = h;
            var cx = c.getContext('2d', { willReadFrequently: true });
            cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
            cx.drawImage(img, 0, 0, w, h);
            var data = cx.getImageData(0, 0, w, h).data;
            c.width = 0; c.height = 0;   /* v18: 캔버스 백스토어 즉시 해제 */
            URL.revokeObjectURL(url);
            resolve(analyzeSeg(data, w, h));
          } catch (e) { URL.revokeObjectURL(url); resolve({ ok: false, fallback: true, reason: 'decode failed' }); }
        };
        img.onerror = function () { URL.revokeObjectURL(url); resolve({ ok: false, fallback: true, reason: 'image load failed' }); };
        img.src = url;
      });
    }).then(function (r) {
      if (!r || !r.ok) return r || { ok: false, fallback: true, reason: 'seg failed' };
      var summary = { ok: true, engine: r.engine, models: r.models, top: r.top, skyPct: r.skyPct, personPct: r.personPct, subjectPct: r.subjectPct,
        treePct: r.treePct, waterPct: r.waterPct, buildingPct: r.buildingPct, ms: r.ms };
      var rec = { w: 128, h: 128, label: r.masks.label, sky: r.masks.sky, subject: r.masks.subject, summary: summary };
      maskCache[photoId] = rec;
      maskOrder.push(photoId);
      while (maskOrder.length > MASK_LIMIT) { var old = maskOrder.shift(); if (old !== photoId) delete maskCache[old]; }
      try { attachDepthSeparation(photoId); } catch (eSep) {}
      try { if (root.PSApp.setAiSeg) root.PSApp.setAiSeg(photoId, summary); } catch (eP) {}
      try { root.dispatchEvent(new CustomEvent('ps-aiseg', { detail: { photoId: photoId, summary: summary } })); } catch (eD) {}
      return { ok: true, summary: summary, masks: rec };
    }).catch(function () { return { ok: false, fallback: true, reason: 'seg error' }; });
  }
  function cachedMasks(photoId) { return maskCache[photoId] || null; }
  function putMasks(photoId, rec) { if (!rec) return; maskCache[photoId] = rec; maskOrder.push(photoId); }
  function dropMasks(photoId) { delete maskCache[photoId]; maskOrder = maskOrder.filter(function (x) { return x !== photoId; }); }


  /* v18: AI 입력용 사진 blob — 미리보기(≤1080px WebP)/원본을 우선하고, 아직 준비 중이면 잠깐 기다린다.
   * (v17 은 360px 썸네일만 받아 CLIP 시맨틱·깊이 품질이 떨어졌다 — v18 에서는 고해상 미리보기를 쓴다.) */
  function bestBlobForAI(photoId) {
    if (!root.PSApp || !root.PSApp.getPhotoBlob) return Promise.resolve(null);
    var tries = 0;
    var once = function () {
      return root.PSApp.getPhotoBlob(photoId).then(function (res) {
        if (res && res.blob && (res.full || res.preview)) return res;
        if (tries >= 4) return res;
        tries++;
        return new Promise(function (r) { setTimeout(r, 350); }).then(once);
      });
    };
    return once().catch(function () { return null; });
  }

  /* ---------- v18: 깊이 · CLIP 시맨틱 (사진 id 단위 지연 계산 + LRU 캐시) ---------- */
  /* 주 피사체(U2NetP 마스크) 평균 깊이 − 배경 평균 깊이 = subjectLift (0~1).
   * 두 결과(세그·깊이) 중 늦게 도착한 쪽이 이 함수를 다시 불러 요약을 갱신한다. */
  function attachDepthSeparation(photoId) {
    var dm = deepCache[photoId], mm = maskCache[photoId];
    if (!dm || !mm || !dm.map || !mm.subject) return;
    var subjSum = 0, subjN = 0, bgSum = 0, bgN = 0;
    for (var y = 0; y < 64; y++) {
      var sy = Math.min(127, Math.floor(y * 128 / 64));
      for (var x = 0; x < 64; x++) {
        var sx = Math.min(127, Math.floor(x * 128 / 64));
        var s = mm.subject[sy * 128 + sx];
        var dv = dm.map[y * 64 + x];
        if (s > 128) { subjSum += dv; subjN++; } else if (s < 40) { bgSum += dv; bgN++; }
      }
    }
    if (!subjN || !bgN) return;
    var lift = Math.round((subjSum / subjN - bgSum / bgN) / 255 * 1000) / 1000;
    dm.summary.subjectLift = lift;
    dm.summary.subjectDepth = Math.round(subjSum / subjN / 255 * 1000) / 1000;
    dm.summary.bgDepth = Math.round(bgSum / bgN / 255 * 1000) / 1000;
    try { if (root.PSApp && root.PSApp.setAiDeep) root.PSApp.setAiDeep(photoId, dm.summary); } catch (e1) {}
  }

  var deepPending = {};
  /* 사진 id → 깊이+CLIP 시맨틱 요약(캐시). 실패해도 reject 하지 않는다. 첫 실패는 워커 교체 후 1회 재시도. */
  function deepFor(photoId) {
    if (deepCache[photoId]) {
      var hit = deepCache[photoId];
      deepOrder = deepOrder.filter(function (x) { return x !== photoId; }); deepOrder.push(photoId);
      return Promise.resolve({ ok: true, summary: hit.summary, map: hit.map, w: hit.w, h: hit.h });
    }
    if (deepPending[photoId]) return deepPending[photoId];
    var attempt = function (n) {
      return deepForOnce(photoId).then(function (r) {
        if (r && r.ok) return r;
        if (n >= 2) return r;
        state.deepFailCount = Math.max(0, state.deepFailCount - 1);
        return new Promise(function (res) { setTimeout(function () { res(deepForOnce(photoId, true)); }, 400); })
          .then(function (r2) { return (r2 && r2.ok) ? r2 : { ok: false, fallback: true, reason: (r2 && r2.reason) || 'deep retry failed' }; });
      });
    };
    var pr = attempt(1).then(function (r) { delete deepPending[photoId]; return r; }, function () { delete deepPending[photoId]; return { ok: false, fallback: true, reason: 'deep error' }; });
    deepPending[photoId] = pr;
    return pr;
  }

  function deepForOnce(photoId, retry) {
    if (!root.PSApp || !root.PSApp.getPhotoBlob) return Promise.resolve({ ok: false, fallback: true, reason: 'no app api' });
    return bestBlobForAI(photoId).then(function (res) {
      if (!res || !res.blob) return { ok: false, fallback: true, reason: 'no blob' };
      var url = URL.createObjectURL(res.blob);
      return new Promise(function (resolve) {
        var img = new Image();
        img.onload = function () {
          try {
            var side = Math.max(img.naturalWidth, img.naturalHeight) || 1;
            /* v18: CLIP 양자화 모델은 축소 필터에 민감 → 미리보기 최대 1024px 로 넘겨 워커에서 바이큐빅(224)으로 줄인다 */
            var sc = Math.min(1, DEEP_MAX_SIDE / side);
            var w = Math.max(1, Math.round(img.naturalWidth * sc)), h = Math.max(1, Math.round(img.naturalHeight * sc));
            var c = document.createElement('canvas'); c.width = w; c.height = h;
            var cx = c.getContext('2d', { willReadFrequently: true });
            cx.imageSmoothingEnabled = true; cx.imageSmoothingQuality = 'high';
            cx.drawImage(img, 0, 0, w, h);
            var data = cx.getImageData(0, 0, w, h).data;
            c.width = 0; c.height = 0;   /* v18: 캔버스 백스토어 즉시 해제(메모리 피크↓) */
            URL.revokeObjectURL(url);
            resolve(analyzeDeep(data, w, h));
          } catch (e) { URL.revokeObjectURL(url); resolve({ ok: false, fallback: true, reason: 'decode failed' }); }
        };
        img.onerror = function () { URL.revokeObjectURL(url); resolve({ ok: false, fallback: true, reason: 'image load failed' }); };
        img.src = url;
      });
    }).then(function (raw) {
      if (!raw || !raw.ok) return raw || { ok: false, fallback: true, reason: 'deep failed' };
      var r = describeDeep(raw);                       /* 원시 워커 결과 → 요약(수치) + 64×64 맵(메모리) */
      if (!r || !r.ok) return { ok: false, fallback: true, reason: 'deep describe failed' };
      var depSum = (r.depth && r.depth.ok) ? Object.assign({}, r.depth) : (r.depth || { ok: false });
      var mapArr = (r.depth && r.depth.ok && depSum.map) ? depSum.map : null;
      if (depSum.map) delete depSum.map;              /* 요약(저장용)에는 64×64 픽셀을 넣지 않는다 */
      var summary = {
        ok: true, engine: r.engine, ms: r.ms,
        depth: depSum, clip: r.clip || { ok: false }
      };
      var rec = { map: mapArr, w: 64, h: 64, summary: summary };
      deepCache[photoId] = rec;
      deepOrder.push(photoId);
      while (deepOrder.length > DEEP_LIMIT) { var old = deepOrder.shift(); if (old !== photoId) delete deepCache[old]; }
      attachDepthSeparation(photoId);
      try { if (root.PSApp.setAiDeep) root.PSApp.setAiDeep(photoId, summary); } catch (eP) {}
      try { root.dispatchEvent(new CustomEvent('ps-aideep', { detail: { photoId: photoId, summary: summary } })); } catch (eD) {}
      return { ok: true, summary: summary, map: rec.map, w: 64, h: 64 };
    }).catch(function () { return { ok: false, fallback: true, reason: 'deep error' }; });
  }
  function cachedDeep(photoId) { return deepCache[photoId] || null; }
  function dropDeep(photoId) { delete deepCache[photoId]; deepOrder = deepOrder.filter(function (x) { return x !== photoId; }); }

  /* 앱 시작 시 1회 예열: 메인 스레드 YuNet(ai-face.js) 로드 뒤에 워커 모델을 순서대로 초기화해
   * 여러 ORT WASM 인스턴스가 동시에 컴파일되는 순간의 메모리 스파이크를 피한다. */
  var prewarmPromise = null;
  function preload() {
    if (prewarmPromise) return prewarmPromise;
    init();
    if (state.failed || !state.workerCount) { prewarmPromise = Promise.resolve(false); return prewarmPromise; }
    prewarmPromise = analyze(new Uint8ClampedArray(8 * 8 * 4).fill(128), 8, 8).then(function (r) { return !!(r && r.ok); }, function () { return false; });
    return prewarmPromise;
  }

  function status() {
    return {
      supported: isSupported(), workers: state.workerCount, failed: state.failed, reason: state.reason,
      runs: state.runs, failCount: state.failCount, timeouts: state.timeouts, lastMs: state.lastMs, lastBreak: state.lastBreak,
      avgMs: state.runs ? Math.round(state.totalMs / state.runs) : 0,
      segRuns: state.segRuns, segFailCount: state.segFailCount, segLastMs: state.segLastMs, segLoadMs: state.segLoadMs,
      deepRuns: state.deepRuns, deepFailCount: state.deepFailCount, depthLastMs: state.depthLastMs, clipLastMs: state.clipLastMs,
      deepLoadDepthMs: state.deepLoadDepthMs, deepLoadClipMs: state.deepLoadClipMs, depthRuns: state.depthRuns, clipRuns: state.clipRuns,
      heavyTimeouts: state.heavyTimeouts, heavyQueued: state.heavyQueue.length, heavyBusy: state.heavyBusy, heavyLastFail: state.heavyLastFail,
      segModels: { seg: 'assets/models/pp_mobileseg_base_ade20k_128.onnx', u2netp: 'assets/models/u2netp.onnx' },
      deepModels: { depth: 'assets/models/depth_anything_v2_small_quant.onnx', clip: 'assets/models/clip_vit_b32_vision_quant.onnx', clipText: 'assets/models/clip_text_embeddings.json' },
      models: { nanodet: 'assets/models/nanodet_plus_1.5x_416.onnx', mobilenetv3: 'assets/models/mobilenetv3_large_100.onnx' },
      labels: { coco: COCO.length, imagenet: IMAGENET.length, ade: ADE_LABEL.length }
    };
  }

  /* v17: ADE20K 영문 라벨(점유율 상위 클래스 표시용 — 150개 중 자주 쓰는 것만, 나머지는 classN) */
  var ADE_LABEL = ['wall', 'building', 'sky', 'floor', 'tree', 'ceiling', 'road', 'bed ', 'windowpane', 'grass', 'cabinet', 'sidewalk', 'person', 'earth', 'door', 'table', 'mountain', 'plant', 'curtain', 'chair', 'car', 'water', 'painting', 'sofa', 'shelf', 'house', 'sea', 'mirror', 'rug', 'field', 'armchair', 'seat', 'fence', 'desk', 'rock', 'wardrobe', 'lamp', 'bathtub', 'railing', 'cushion', 'base', 'box', 'column', 'signboard', 'chest of drawers', 'counter', 'sand', 'sink', 'skyscraper', 'fireplace', 'refrigerator', 'grandstand', 'path', 'stairs', 'runway', 'case', 'pool table', 'pillow', 'screen door', 'stairway', 'river', 'bridge', 'bookcase', 'blind', 'coffee table', 'toilet', 'flower', 'book', 'hill', 'bench', 'countertop', 'stove', 'palm', 'kitchen island', 'computer', 'swivel chair', 'boat', 'bar', 'arcade machine', 'hovel', 'bus', 'towel', 'light', 'truck', 'tower', 'chandelier', 'awning', 'streetlight', 'booth', 'television receiver', 'airplane', 'dirt track', 'apparel', 'pole', 'land', 'bannister', 'escalator', 'ottoman', 'bottle', 'buffet', 'poster', 'stage', 'van', 'ship', 'fountain', 'conveyer belt', 'canopy', 'washer', 'plaything', 'swimming pool', 'stool', 'barrel', 'basket', 'waterfall', 'tent', 'bag', 'minibike', 'cradle', 'oven', 'ball', 'food', 'step', 'tank', 'trade name', 'microwave', 'pot', 'animal', 'bicycle', 'lake', 'dishwasher', 'screen', 'blanket', 'sculpture', 'hood', 'sconce', 'vase', 'traffic light', 'tray', 'ashcan', 'fan', 'pier', 'crt screen', 'plate', 'monitor', 'bulletin board', 'shower', 'radiator', 'glass', 'clock', 'flag'];
  var ADE_EN = ADE_LABEL;

  root.PSAIVision = {
    analyze: analyze,
    analyzeSeg: analyzeSeg,
    analyzeDeep: analyzeDeep,
    masksFor: masksFor,
    cachedMasks: cachedMasks,
    putMasks: putMasks,
    dropMasks: dropMasks,
    deepFor: deepFor,
    cachedDeep: cachedDeep,
    dropDeep: dropDeep,
    preload: preload,
    status: status,
    COCO: COCO, COCO_KO: COCO_KO, IMAGENET: IMAGENET, ADE_KO: ADE_KO, DEEP_KO: DEEP_KO,
    labelObject: function (i) { return COCO_KO[i] || COCO[i] || ''; },
    state: state
  };
})(window);
