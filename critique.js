/* PhotoCritique (v18) — 인간 전문가 수준의 구조화 사진 비평
 * - 입력: 엔진 v8 점수·raw(6지표·구도 30지표·인간 시각) · 온디바이스 AI
 *     YuNet 얼굴 · NanoDet 객체 · MobileNetV3 장면 · PP-MobileSeg-Base+U2NetP 세그멘테이션 ·
 *     Depth Anything V2 Small 깊이(레이어·원근·깊이 분리) · CLIP ViT-B/32 시맨틱(빛·구도·색·감정·이야기·장르·독창성) · EXIF
 * - 출력: "한 줄 핵심 평론 + 인상(빛·깊이·감정) + 강점 2~3 + 치명적 아쉬움 2~3 + 항목별 6진단 +
 *         크롭/시선 제안 + 바로 적용할 수치 보정 레시피 + 다음 촬영 실전 팁(시찬님 장비 5D4·80D·AE-1 / 70-200·50·55-250)"
 * - 모든 표시 점수는 -100~200 단일 체계(PSScoreScale.toDisplay) — 원시 0~100 지표는 내부 계산에만 쓴다.
 * - 깊이·이야기 점수는 모델 출력에서 계산하는 "해석 지수"이며 공식 미학 점수가 아니다(화면에도 그렇게 표기).
 * - 수치 레시피는 PSProDevelop.diagnose( ) 의 실제 파라미터 그대로이고, "Auto-Develop 적용" 버튼이 같은 값을 현상 패널에 넣는다.
 * - 순수 계산은 build(ctx), 화면 출력은 render(el, ctx). 외부 요청 없음. */
(function (root) {
  'use strict';

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }
  function num(v, d) { v = Number(v); return isFinite(v) ? v : (d == null ? 0 : d); }
  function r0(v) { return Math.round(num(v)); }
  function r1(v) { return Math.round(num(v) * 10) / 10; }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }
  function pct(v) { return Math.round(num(v) * 100) + '%'; }
  function SD(v) { var sc = root.PSScoreScale; return sc ? sc.toDisplay(v) : Math.round(clamp(num(v), 0, 100) * 3 - 100); }
  function SD1(v) { var sc = root.PSScoreScale; return sc ? sc.toDisplay1(v) : Math.round((clamp(num(v), 0, 100) * 3 - 100) * 10) / 10; }

  var GENRE_KO = { portrait: '인물', landscape: '풍경', night: '야경', astro: '천체', arch: '건축·실내', food: '음식', macro: '접사·정물', street: '거리·스냅' };

  /* CLIP 프롬프트 한글명 (ai-vision.js DEEP_KO 와 동일 — 단독 로드돼도 동작하도록 복사본 유지) */
  var KO = {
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
  function ko(id) {
    var m = root.PSAIVision && root.PSAIVision.DEEP_KO;
    return (m && m[id]) || KO[id] || id || '';
  }

  /* CLIP 그룹 확률 헬퍼: 그룹 안에서 해당 promptId 확률(없으면 0) */
  function gp(clip, gid, pid) {
    if (!clip || !clip.ok || !clip.groups) return 0;
    var arr = clip.groups[gid] || [];
    for (var i = 0; i < arr.length; i++) if (arr[i][0] === pid) return num(arr[i][1], 0);
    return 0;
  }
  function gsum(clip, gid, ids) {
    var s = 0;
    for (var i = 0; i < ids.length; i++) s += gp(clip, gid, ids[i]);
    return s;
  }

  function focalRange(f) {
    f = num(f, 0);
    if (!f) return null;
    if (f < 24) return { key: 'ufw', ko: '초광각', tip: '가까운 것으로 과감히 다가가 넓은 공간감을 담아보세요' };
    if (f < 35) return { key: 'w', ko: '광각', tip: '리딩라인과 전경을 함께 담으면 깊이가 살아요' };
    if (f < 70) return { key: 'std', ko: '표준', tip: '눈으로 보는 느낌과 가장 가까워 일상·인물에 두루 좋아요' };
    if (f < 135) return { key: 'st', ko: '준망원', tip: '배경을 압축하고 피사체를 떼어내기 좋아요' };
    if (f < 300) return { key: 't', ko: '망원', tip: '멀리 있는 피사체·압축 풍경에 강해요' };
    return { key: 'ut', ko: '초망원', tip: '얕은 화각으로 디테일을 크게 담아요' };
  }

  function gearComment(ctx) {
    var exif = ctx.exif || (ctx.raw && ctx.raw.exif) || null;
    if (!exif || !exif.found) return { text: 'EXIF 촬영 정보가 없는 사진이에요(스크린샷·편집본 등) — 화각·장비 코멘트는 EXIF가 있는 원본에서 정확해집니다.', focal: null };
    var f35 = num(exif.focalLength35, 0) || num(exif.focalLength, 0);
    var fr = focalRange(f35);
    var bits = [];
    var cam = [exif.make, exif.model].filter(Boolean).join(' ').trim();
    if (cam) bits.push(cam);
    if (exif.lens) bits.push(exif.lens);
    if (f35) bits.push(f35 + 'mm' + (exif.focalLength35 ? ' (35mm 환산)' : ''));
    if (exif.fNumber) bits.push('f/' + exif.fNumber);
    if (exif.exposureTime) bits.push(exif.exposureTime >= 1 ? exif.exposureTime + 's' : '1/' + Math.round(1 / exif.exposureTime) + 's');
    if (exif.iso) bits.push('ISO ' + exif.iso);
    var text = bits.length ? bits.join(' · ') : 'EXIF 있음';
    if (fr) text += ' — ' + fr.ko + ' 화각대예요. ' + fr.tip + '.';
    if (exif.fNumber && exif.fNumber <= 2.2) text += ' 조리개를 크게 열어 배경 분리에 유리한 세팅이에요.';
    else if (exif.fNumber && exif.fNumber >= 8) text += ' 조리개를 조여 화각 전체의 선명도를 노린 세팅이에요.';
    if (exif.exposureTime && exif.exposureTime > 0 && exif.exposureTime < 1 / 60 && !exif.iso) text += ' 느린 셔터라 삼각대·손떨림 보정을 확인해 보세요.';
    if (exif.iso && exif.iso >= 3200) text += ' 고감도 ISO라 암부 노이즈를 한 스톱 낮춰볼 여지가 있어요.';
    return { text: text, focal: f35 || null, range: fr ? fr.ko : null, exif: exif };
  }

  /* 다음 촬영 실전 팁 — 시찬님 보유 장비(5D4 · 80D · AE-1 / EF 70-200 f/2.8L · EF 50 f/1.8 STM · EF-S 55-250) 맥락 */
  function shootingTips(ctx, st) {
    var tips = [];
    var exif = st.gear.exif || null;
    var model = exif ? String(exif.model || '') : '';
    var f35 = exif ? (num(exif.focalLength35, 0) || num(exif.focalLength, 0)) : 0;
    var fr = focalRange(f35);
    var depth = st.depth, clip = st.clip, seg = st.seg, aiV = st.aiV;
    // 1) 화각·장비
    if (/5D|Mark IV/i.test(model)) {
      tips.push('5D Mark IV(풀프레임) — ' + (fr ? fr.ko + ' ' + r0(f35) + 'mm' : '지금 화각') + ': ' + (fr && (fr.key === 't' || fr.key === 'st') ? '형아백통(70-200mm f/2.8L)은 최대 개방 f/2.8에서 배경을 더 부드럽게 뭉갤 수 있어요. 한 스톱 열어 f/2.8로 한 컷 더.' : (fr && fr.key === 'w' ? '풀프레임 광각은 가장자리 왜곡이 적어 수평만 잡으면 공간감이 살아나요.' : 'EF 50mm f/1.8 STM은 f/2.8로 조이면 가장자리까지 또렷해져요.')));
    } else if (/80D/i.test(model)) {
      tips.push('EOS 80D(APS-C 1.6×) — ' + (f35 ? f35 + 'mm(환산)' : '지금 화각') + ': 환산 1.6배라 같은 거리에서 더 망원처럼 보여요. EF-S 55-250mm는 환산 88–400mm, 풍경은 넓은 쪽이 필요하면 50mm로 뒤로 물러나 보세요.');
    } else if (/AE-?1/i.test(model)) {
      tips.push('AE-1(35mm 필름) — 필름은 하이라이트가 먼저 날아가니 밝은 피사체 기준으로 −0.5EV, 스캔 후 그림자에서 +0.5EV을 회수하는 브래킷이 안전해요.');
    } else {
      tips.push('보유 장비 기준 — 5D4 풀프레임 + EF 70-200 f/2.8L(압축·배경 분리), 50mm f/1.8(표준·저광량), 80D + EF-S 55-250(환산 400mm 망원)을 상황별로 나눠 쓰면 화각 스펙트럼이 넓어져요.');
    }
    // 2) 빛 (CLIP·노출)
    if (clip && clip.ok) {
      var li = clip.imp.light ? clip.imp.light.id : '';
      if (/over|harsh/.test(li)) tips.push('빛: ' + ko(li) + ' 인상 — 하이라이트 우선 노출(−0.7EV)과 지브라를 켜고, 피사체를 그늘·역광 쪽으로 돌리거나 촬영 시각을 골든아워로 옮겨 보세요.');
      else if (/dark|flat/.test(li)) tips.push('빛: ' + ko(li) + ' 인상 — 노출 +0.3~0.7EV 또는 빛이 드는 방향으로 반 발짝 이동. 창가·측광(스팟)으로 피사체 기준으로 재 보세요.');
      else if (/golden|blue|dramatic/.test(li)) tips.push('빛: ' + ko(li) + ' 인상 — 좋은 빛을 잡았어요. 같은 자리에서 노출 브래킷(−0.7/0/+0.7EV) 3컷을 찍어 롤오프를 비교해 보세요.');
    } else if (st.ex.clipHi >= 0.03) tips.push('빛: 하이라이트 ' + r1(st.ex.clipHi * 100) + '% 날아감 — −0.7EV + 하이라이트 우선으로 찍으면 계조가 살아나요.');
    // 3) 구도 (CLIP·구도 30지표)
    if (clip && clip.ok) {
      var ci = clip.imp.comp ? clip.imp.comp.id : '';
      if (/clutter|cut|tilt/.test(ci)) tips.push('구도: ' + ko(ci) + ' 인상 — 배경의 선·간판·사람을 걷어내거나 반 발짝 옆으로 이동해 겹침을 최소화하고, 수평계를 켜 0.5° 이내로 맞춰 보세요.');
      else if (/center/.test(ci)) tips.push('구도: 중앙 배치 스냅 구도 인상 — 피사체를 3분할 교점(또는 황금비 38.2%/61.8%)으로 옮긴 같은 구도를 한 컷 더 찍어 비교해 보세요.');
      else if (/thirds|leading|frame|minimal|layers|symmetry/.test(ci)) tips.push('구도: ' + ko(ci) + ' 인상 — 의도가 읽혀요. 전경 요소(난간·나뭇잎·그림자)를 하나 더 끼워 깊이를 한 겹 늘려 보세요.');
    }
    // 4) 깊이
    if (depth && depth.ok) {
      if (depth.nearPct < 6) tips.push('깊이: 근경이 ' + depth.nearPct + '%뿐이에요 — 전경에 난간·풀·돌 같은 요소를 프레임 아래에 살짝 넣으면 레이어가 3겹으로 분리됩니다.');
      else if (depth.hotspot && (depth.hotspot.x < 0.28 || depth.hotspot.x > 0.72)) tips.push('깊이: 가까운 영역 무게중심이 화면 (' + Math.round(depth.hotspot.x * 100) + '%, ' + Math.round(depth.hotspot.y * 100) + '%) 한쪽에 쏠려 있어요 — 피사체를 교점 쪽으로 옮기거나 주변을 크롭해 보세요.');
      else if (depth.contrast < 0.12) tips.push('깊이: 깊이 대비 ' + depth.contrast + '로 평평해요 — f 값을 낮추거나(얕은 심도) 가까운 것·먼 것을 함께 담아 원근을 강조해 보세요.');
    }
    // 5) 세그·객체
    if (seg && seg.ok && seg.skyPct >= 20) tips.push('하늘 ' + seg.skyPct + '% — 하늘 마스크로 하이라이트만 −25·파란 채도를 −10 다듬으면 하늘이 차분해져요.');
    if (aiV && aiV.ok && aiV.persons >= 2 && aiV.balance != null && aiV.balance < 60) tips.push('인물 ' + aiV.persons + '명의 무게중심이 교점에서 벗어나 있어요 — 단체는 한 줄 정렬 또는 3분할 교점에 주인공을 두면 묶여 보여요.');
    // 6) 초점·흔들림
    if (st.sc.sharp < 62) tips.push('초점: 셔터를 1/초점거리×2 이상으로 올리고, 1:1 루페로 주 피사체 핀을 확인한 뒤 같은 구도 2컷 이상 찍는 습관을.');
    if (st.exif && st.exif.fNumber >= 16 && st.sc.sharp < 78) tips.push('조리개 f/' + st.exif.fNumber + '는 회절로 선명도가 떨어져요 — f/8~f/11로 한 스톱 이상 열어 보세요.');
    // 중복 제거, 최대 4개
    var out = [];
    for (var i = 0; i < tips.length && out.length < 4; i++) {
      var key = tips[i].slice(0, 14);
      if (!out.some(function (x) { return x.slice(0, 14) === key; })) out.push(tips[i]);
    }
    return out;
  }

  function build(ctx) {
    var sc = ctx.scores || {};
    var raw = ctx.raw || {};
    var ex = raw.exposure || {};
    var wb = raw.wb || {};
    var co = raw.color || {};
    var vis = raw.vision || {};
    var hum = vis.human || {};
    var ton = vis.tonal || {};
    var sal = vis.saliency || {};
    var vcol = vis.color || {};
    var c30 = raw.comp30 || {};
    var st = raw.sharp || {};
    var genre = ctx.genre || sc.genre || 'street';
    var aiV = (ctx.aiVision && ctx.aiVision.ok) ? ctx.aiVision : ((raw.aiVision && raw.aiVision.ok) ? raw.aiVision : null);
    var aiF = raw.aiFace || null;
    var seg = ctx.aiSeg || raw.aiSeg || null;
    var depth = ctx.aiDepth || raw.aiDepth || null;
    var clip = ctx.aiClip || raw.aiClip || null;
    if (depth && !depth.ok) depth = null;
    if (clip && !clip.ok) clip = null;
    var total = SD(sc.total);
    var grade = sc.grade || (root.PhotoEngine && root.PhotoEngine.gradeOf ? root.PhotoEngine.gradeOf(r0(sc.total)) : 'D');
    var gi = (root.PhotoEngine && root.PhotoEngine.gradeInfo) ? root.PhotoEngine.gradeInfo(grade) : { title: '' };
    var exif = ctx.exif || (raw.exif && raw.exif.found ? raw.exif : null);
    var gear = gearComment(ctx);

    /* ---------- 해석 지수: 깊이(Depth Anything) · 이야기·독창성(CLIP) — 휴리스틱임을 명시 ---------- */
    var depthScore = null;
    if (depth) {
      depthScore = clamp(50 + (depth.contrast || 0) * 120 + (depth.seam || 0) * 120 + (depth.centerDelta || 0) * 25 +
        (depth.subjectLift != null ? depth.subjectLift * 25 : 0) - ((depth.nearPct < 4 || depth.nearPct > 92) ? 12 : 0), 0, 100);
      depthScore = r0(depthScore);
    }
    var storyScore = null;
    if (clip) {
      var storyGood = gsum(clip, 'story', ['story_decisive', 'story_doc', 'story_portrait', 'story_place', 'story_abstract']);
      var storyBad = gsum(clip, 'story', ['story_record', 'story_generic']);
      var origGood = gsum(clip, 'original', ['orig_unique', 'orig_artistic']);
      var origBad = gsum(clip, 'original', ['orig_cliche', 'orig_ordinary']);
      storyScore = clamp(50 + 30 * (storyGood - storyBad) + 25 * (origGood - origBad) + 20 * (num(clip.pro) - num(clip.amateur)), 0, 100);
      storyScore = r0(storyScore);
    }

    /* ---------- 항목별 진단 (6개) ---------- */
    var aspects = [];

    // 1) 구도·시선 유도
    var comp = r0(sc.composition);
    var compBits = [];
    if (c30.structure != null) compBits.push('구조 ' + SD(c30.structure) + ' · 균형 ' + SD(c30.balance) + ' · 정리 ' + SD(c30.hygiene) + ' · 여백 ' + SD(c30.space));
    if (vis.tilt && vis.tilt.axis && vis.tilt.axis !== 'none' && num(vis.tilt.deg) >= 0.5) compBits.push('기울기 ' + r1(vis.tilt.deg) + '°');
    if (hum.gazeScore != null) compBits.push('시선 유도 ' + SD(hum.gazeScore) + '점');
    if (clip && clip.imp.comp) compBits.push('시맨틱 ' + clip.imp.comp.ko + ' ' + Math.round(clip.imp.comp.p * 100) + '%');
    if (c30.improvements && c30.improvements.length) compBits.push('보완: ' + c30.improvements.slice(0, 2).map(function (it) { return it.label + ' ' + SD(it.score); }).join(', '));
    var compNote = compBits.join(' · ') || '구도 30지표 데이터가 없어 점수만 표시합니다.';
    if (comp < 62) compNote += '. 주 피사체를 3분할 교점이나 황금비 지점에 두고 수평을 맞춰 보세요.';
    else if (comp >= 82) compNote += '. 구도 축이 뚜렷해 시선이 주제로 자연스럽게 모입니다.';
    aspects.push({ key: 'comp', label: '구도·시선 유도', score: SD(comp), raw: comp, note: compNote });

    // 2) 빛·노출
    var expScore = r0(sc.exposure);
    var expBits = [];
    if (ex.mean != null) expBits.push('평균 밝기 ' + r0(ex.mean));
    expBits.push('하이라이트 날림 ' + r1(num(ex.clipHi) * 100) + '% · 섀도우 뭉개짐 ' + r1(num(ex.clipLo) * 100) + '%');
    if (ton.drStops != null) expBits.push('DR ' + r1(ton.drStops) + '스톱');
    if (ex.noiseSigma != null) expBits.push('노이즈 σ' + r1(ex.noiseSigma));
    if (clip && clip.imp.light) expBits.push('빛 인상 ' + clip.imp.light.ko + ' ' + Math.round(clip.imp.light.p * 100) + '%');
    var expNote = expBits.join(' · ');
    if (expScore < 62) expNote += '. 하이라이트를 살리고(노출 −0.3~0.7EV) 섀도우를 들어 올려 보세요.';
    else if (expScore >= 82) expNote += '. 밝기와 계조가 안정적이라 톤 조정 여지가 넓어요.';
    aspects.push({ key: 'exposure', label: '빛·노출·DR', score: SD(expScore), raw: expScore, note: expNote });

    // 3) 색감·화이트밸런스
    var colorScore = r0(sc.color), wbScore = r0(sc.wb);
    var cwbRaw = Math.round((colorScore + wbScore) / 2);
    var colBits = ['색감 ' + SD(colorScore) + ' · WB ' + SD(wbScore)];
    if (co.oversatPct != null) colBits.push('과포화 ' + r1(num(co.oversatPct) * 100) + '%');
    if (wb.rbDev != null) colBits.push('색캐스트 R−B ' + (num(wb.rbDev) >= 0 ? '+' : '') + (num(wb.rbDev) * 100).toFixed(1));
    if (vcol.harmonyScore != null) colBits.push('색조 조화 ' + SD(vcol.harmonyScore));
    if (hum.colorMood && hum.colorMood.timeBand && hum.colorMood.timeBand !== 'unknown') {
      var tb = { day: '주간', golden: '골든아워', blue: '블루아워', night: '야간' }[hum.colorMood.timeBand] || hum.colorMood.timeBand;
      colBits.push('시간대 ' + tb);
    }
    if (clip && clip.imp.color) colBits.push('색 인상 ' + clip.imp.color.ko + ' ' + Math.round(clip.imp.color.p * 100) + '%');
    var colNote = colBits.join(' · ');
    if (cwbRaw < 62) colNote += '. 색온도·틴트를 캐스트 반대 방향으로 옮기고 채도를 −10~15로 정리해 보세요.';
    else if (cwbRaw >= 82) colNote += '. 색온도와 채도가 장면과 잘 어울려요.';
    aspects.push({ key: 'color', label: '색감·화이트밸런스', score: SD(cwbRaw), raw: cwbRaw, note: colNote });

    // 4) 초점·피사체 분리
    var sharpScore = r0(sc.sharp);
    var sepBits = [];
    if (sal.sepRatio != null) sepBits.push('피사체 분리도 ' + r1(sal.sepRatio) + '배');
    if (st.bokeh != null) sepBits.push('보케 ' + r1(st.bokeh));
    if (aiV) {
      if (aiV.mainObjects && aiV.mainObjects.length) sepBits.push('객체 ' + aiV.mainObjects.slice(0, 3).map(function (o) { return (o.labelKo || o.label) + (o.count > 1 ? '×' + o.count : ''); }).join(', '));
      if (aiV.persons) sepBits.push('인물 ' + aiV.persons + '명');
      if (aiV.occupancy != null) sepBits.push('화면 점유율 ' + aiV.occupancy + '%');
    }
    if (aiF && aiF.ok) sepBits.push('YuNet 얼굴 ' + (aiF.count || 0) + '명');
    if (seg && seg.ok) sepBits.push('세그 피사체 ' + seg.subjectPct + '% · 하늘 ' + seg.skyPct + '%');
    if (depth && depth.subjectLift != null) sepBits.push('깊이 분리 ' + (depth.subjectLift >= 0 ? '+' : '') + depth.subjectLift);
    var sharpNote = sepBits.join(' · ') || '확장 지표 없음';
    if (sharpScore < 62) sharpNote += '. 1/초점거리 이상 셔터로 2컷 이상 찍고, 1:1 확대로 핀을 확인하세요.';
    else if (sharpScore >= 82) sharpNote += '. 주 피사체에 핀이 정확히 들어갔어요.';
    aspects.push({ key: 'sharp', label: '초점·피사체 분리', score: SD(sharpScore), raw: sharpScore, note: sharpNote });

    // 5) 공간·깊이 (Depth Anything V2)
    var depthNote;
    if (depth) {
      depthNote = 'Depth V2 — 근경 ' + depth.nearPct + '% · 중경 ' + depth.midPct + '% · 원경 ' + depth.farPct + '% · 깊이 대비 ' + depth.contrast +
        ' · 원근 기울기 ' + (depth.perspective >= 0 ? '+' : '') + depth.perspective + ' · 중심 근접도 ' + (depth.centerDelta >= 0 ? '+' : '') + depth.centerDelta +
        (depth.hotspot ? ' · 가까운 영역 (' + Math.round(depth.hotspot.x * 100) + '%, ' + Math.round(depth.hotspot.y * 100) + '%)' : '');
      if (depth.nearPct < 6) depthNote += '. 근경이 거의 없어 한 겹 평평해요 — 전경 요소를 넣으면 공간감이 살아납니다.';
      else if (depth.contrast >= 0.2) depthNote += '. 전경·중경·배경이 또렷이 분리된 입체감 있는 화면이에요.';
      else if (depth.perspective >= 0.15) depthNote += '. 지면에서 먼 곳으로 뻗는 원근선이 깊이를 만들어 줍니다.';
      depthNote += ' (해석 지수 — 모델 출력 기반 참고값)';
      aspects.push({ key: 'depth', label: '공간·깊이', score: SD(depthScore), raw: depthScore, note: depthNote });
    } else {
      aspects.push({ key: 'depth', label: '공간·깊이', score: null, raw: null, note: '깊이 모델 결과 대기 중 — 상세를 열면 Depth Anything V2 Small 이 단안 깊이를 계산합니다.' });
    }

    // 6) 이야기·독창성 (CLIP 시맨틱)
    var storyNote;
    if (clip) {
      var sm = (clip.moods || []).map(function (m) { return m.ko + ' ' + Math.round(m.p * 100) + '%'; }).join(' · ');
      storyNote = 'CLIP — 분위기 ' + (sm || '—') + ' · 이야기 인상 ' + (clip.imp.story ? clip.imp.story.ko : '—') + ' ' + Math.round((clip.imp.story ? clip.imp.story.p : 0) * 100) + '%' +
        ' · 독창성 ' + (clip.imp.original ? clip.imp.original.ko : '—') + ' ' + Math.round((clip.imp.original ? clip.imp.original.p : 0) * 100) + '%' +
        ' · 전문가 인상 ' + Math.round(num(clip.pro) * 100) + '% vs 스냅 ' + Math.round(num(clip.amateur) * 100) + '%';
      if (storyScore < 45) storyNote += '. 주제·순간이 모호해요 — 무엇을 왜 찍는지 한 문장으로 정하고, 사람·움직임·결정적 순간을 기다려 보세요.';
      else if (storyScore >= 70) storyNote += '. 장면의 분위기와 시선이 또렷해 사진에 이야기가 읽힙니다.';
      storyNote += ' (CLIP zero-shot 해석 지수 — 미학 정답 아님)';
      aspects.push({ key: 'story', label: '이야기·독창성', score: SD(storyScore), raw: storyScore, note: storyNote });
    } else {
      aspects.push({ key: 'story', label: '이야기·독창성', score: null, raw: null, note: 'CLIP 시맨틱 결과 대기 중 — 상세를 열면 78개 프롬프트로 빛·구도·감정·이야기를 읽습니다.' });
    }

    // 7) 화각·장비 (점수 없음)
    aspects.push({ key: 'gear', label: '화각·장비', score: null, raw: null, note: gear.text });

    /* ---------- 인상 한 단락 (시맨틱 + 깊이 + 세그) ---------- */
    var impressionBits = [];
    if (clip) {
      var lightTxt = clip.imp.light ? clip.imp.light.ko : null, compTxt = clip.imp.comp ? clip.imp.comp.ko : null, colTxt = clip.imp.color ? clip.imp.color.ko : null;
      if (lightTxt || compTxt || colTxt) impressionBits.push('CLIP 시맨틱으로 읽으면 ' + [lightTxt ? '빛 ' + lightTxt : '', compTxt ? compTxt : '', colTxt ? colTxt : ''].filter(Boolean).join('·') + '의 인상이 가장 강합니다.');
      if (clip.moods && clip.moods.length) impressionBits.push('분위기는 ' + clip.moods.slice(0, 2).map(function (m) { return m.ko + '(' + Math.round(m.p * 100) + '%)'; }).join(', ') + ' 쪽으로 기울어요.');
    }
    if (depth) {
      impressionBits.push('깊이는 근경 ' + depth.nearPct + '% · 중경 ' + depth.midPct + '% · 원경 ' + depth.farPct + '%로 ' +
        (depth.contrast >= 0.2 ? '레이어가 분명하고' : (depth.contrast >= 0.12 ? '무난하게' : '다소 평평하게')) + ' 읽힙니다' +
        (depth.hotspot ? ' (가까운 영역 무게중심 ' + Math.round(depth.hotspot.x * 100) + '%, ' + Math.round(depth.hotspot.y * 100) + '%)' : '') + '.');
    }
    if (seg && seg.ok && seg.top && seg.top.length) {
      impressionBits.push('세그멘테이션 상위는 ' + seg.top.slice(0, 3).map(function (t) { return t.ko + ' ' + t.pct + '%'; }).join(' · ') + '.');
    }
    var impression = impressionBits.join(' ');

    /* ---------- 강점 / 아쉬움 ---------- */
    var strengths = [];
    var expert = ctx.expert || sc.expert || null;
    function pushUnique(arr, line, max) {
      if (!line || arr.length >= max) return;
      var key = String(line).slice(0, 16);
      if (arr.some(function (x) { return String(x).slice(0, 16) === key; })) return;
      arr.push(line);
    }
    if (expert && Array.isArray(expert.strengths)) expert.strengths.forEach(function (s) { if (strengths.length < 3 && s) strengths.push(String(s)); });
    if (clip && clip.pro >= 0.45) pushUnique(strengths, '시맨틱 인상 — 전문가·작품 사진 쪽 확률이 ' + Math.round(clip.pro * 100) + '%로 높고, 스냅 느낌은 ' + Math.round(clip.amateur * 100) + '%에 그쳐요.', 3);
    if (depth && depth.contrast >= 0.2) pushUnique(strengths, '깊이 — 전경·중경·배경 레이어가 뚜렷해 (깊이 대비 ' + depth.contrast + ') 공간감이 살아 있어요.', 3);
    if (depth && depth.subjectLift != null && depth.subjectLift >= 0.12) pushUnique(strengths, '피사체 분리 — 주 피사체가 배경보다 깊이에서 ' + depth.subjectLift + ' 앞서 있어 시선이 자연스럽게 주제에 꽂힙니다.', 3);
    if (clip && clip.moods && clip.moods[0] && clip.moods[0].p >= 0.45) pushUnique(strengths, '분위기 — ' + clip.moods[0].ko + ' 감정이 ' + Math.round(clip.moods[0].p * 100) + '%로 일관돼 사진의 톤이 흔들리지 않아요.', 3);
    if (sc.sharp >= 80) pushUnique(strengths, '초점·선명도 ' + SD(sharpScore) + '점 — 주 피사체의 핀이 정확하고 디테일이 살아 있어요.', 3);
    if (sc.exposure >= 80) pushUnique(strengths, '빛·노출 ' + SD(expScore) + '점 — 밝기와 계조가 안정적이에요 (하이라이트 날림 ' + r1(num(ex.clipHi) * 100) + '%, DR ' + r1(num(ton.drStops, 0)) + '스톱).', 3);
    if (cwbRaw >= 80) pushUnique(strengths, '색감·WB ' + SD(cwbRaw) + '점 — 색온도와 채도가 장면 분위기와 잘 맞아요.', 3);
    if (comp >= 80) pushUnique(strengths, '구도 ' + SD(comp) + '점 — ' + (c30.strengths && c30.strengths[0] ? c30.strengths[0].label + ' ' + SD(c30.strengths[0].score) + '점이 특히 좋아요.' : '구도 축이 안정적이에요.'), 3);
    if (aiV && aiV.balance != null && aiV.balance >= 75) pushUnique(strengths, '인물·주제 구도 균형 ' + SD(aiV.balance) + '점 — 무게중심이 3분할·중앙에 잘 놓였어요.', 3);
    if (seg && seg.ok && seg.skyPct >= 15) pushUnique(strengths, '하늘 영역 ' + seg.skyPct + '%가 화면에 포함되어 있어 하늘 마스크로 부분 보정하기 좋아요.', 3);
    if (!strengths.length) strengths.push('점수가 낮은 컷이지만 기록이 남아 있어 다음 촬영에서 충분히 개선할 수 있어요.');

    var weaknesses = [];
    var recipe = ctx.recipe || [];
    recipe.slice(0, 3).forEach(function (r) { if (r && r.title) pushUnique(weaknesses, r.title + ' — ' + (r.action || ''), 3); });
    if (clip && clip.amateur >= 0.35) pushUnique(weaknesses, '스냅 느낌 ' + Math.round(clip.amateur * 100) + '% — ' + ko(clip.imp.pro ? clip.imp.pro.id : '') + ' 쪽 신호가 강해요. 배경 정리·빛 방향·수평부터 손보면 인상이 확 올라갑니다.', 3);
    if (clip && clip.imp.comp && /clutter|cut|tilt/.test(clip.imp.comp.id)) pushUnique(weaknesses, '구도 — 시맨틱이 ' + clip.imp.comp.ko + '(' + Math.round(clip.imp.comp.p * 100) + '%)을 지적해요. 배경 요소를 걷어내거나 크롭으로 정리하세요.', 3);
    if (clip && clip.imp.light && /harsh|flat|dark|over/.test(clip.imp.light.id)) pushUnique(weaknesses, '빛 — 시맨틱이 ' + clip.imp.light.ko + '(' + Math.round(clip.imp.light.p * 100) + '%)을 지적해요. 노출·화이트밸런스로 보완하거나 빛 방향을 바꿔 보세요.', 3);
    if (depth && depth.nearPct < 6) pushUnique(weaknesses, '깊이 — 근경이 ' + depth.nearPct + '%뿐이라 화면이 평평해요. 전경 요소 하나면 레이어가 살아납니다.', 3);
    if (depth && depth.hotspot && (depth.hotspot.x < 0.28 || depth.hotspot.x > 0.72) && !(c30.crop && !c30.crop.none)) pushUnique(weaknesses, '깊이·무게 — 가까운 영역이 화면 (' + Math.round(depth.hotspot.x * 100) + '%, ' + Math.round(depth.hotspot.y * 100) + '%)에 치우쳐 있어요. 크롭이나 촬영 위치로 균형을 잡아 보세요.', 3);
    if (expert && Array.isArray(expert.fixes)) expert.fixes.forEach(function (f) { pushUnique(weaknesses, String(f).replace(/^\d+\.\s*/, ''), 3); });
    if (comp < 62) pushUnique(weaknesses, '구도 ' + SD(comp) + '점 — 피사체를 3분할 교점/황금비에 두고 수평을 맞춰 보세요.', 3);
    if (expScore < 62) pushUnique(weaknesses, '노출 ' + SD(expScore) + '점 — 하이라이트 날림 ' + r1(num(ex.clipHi) * 100) + '% / 섀도우 ' + r1(num(ex.clipLo) * 100) + '%를 조정하세요.', 3);
    if (sharpScore < 62) pushUnique(weaknesses, '초점 ' + SD(sharpScore) + '점 — 셔터를 2배 빠르게 하고 초점 영역을 주 피사체에 고정하세요.', 3);
    if (cwbRaw < 62) pushUnique(weaknesses, '색감·WB ' + SD(cwbRaw) + '점 — 과포화 ' + r1(num(co.oversatPct) * 100) + '%를 낮추고 색온도를 보정하세요.', 3);
    if (!weaknesses.length) weaknesses.push('눈에 띄게 부족한 항목이 없어요 — 지금의 구도·빛을 한 단계 더 다듬어 보세요.');

    /* ---------- 크롭 · 시선 제안 ---------- */
    var cropTip = '';
    if (c30.crop && !c30.crop.none && c30.crop.text) cropTip = c30.crop.text;
    if (depth && depth.hotspot) {
      var hx = depth.hotspot.x, hy = depth.hotspot.y;
      if (hx > 0.68) cropTip += (cropTip ? ' · ' : '') + '가까운 주제가 오른쪽(' + Math.round(hx * 100) + '%)에 있으니 왼쪽 여백을 조금 덜어내 3분할 오른쪽 교점에 앉히세요.';
      else if (hx < 0.32) cropTip += (cropTip ? ' · ' : '') + '가까운 주제가 왼쪽(' + Math.round(hx * 100) + '%)에 있으니 오른쪽 여백을 조금 덜어내 보세요.';
    }
    if (hum.gazeScore != null && hum.gazeScore < 55) cropTip += (cropTip ? ' · ' : '') + '시선 유도 ' + SD(hum.gazeScore) + '점 — 유도선(도로·난간·빛줄기)이 주 피사체를 향하도록 구도를 다듬어 보세요.';
    if (!cropTip) cropTip = '구도·수평이 안정적이에요 — 1:1로 확인하며 미세한 크롭만 점검하세요.';

    /* ---------- 수치 보정 레시피 (Auto-Develop 와 같은 진단값) ---------- */
    var steps = [];
    var autoSummary = '';
    if (root.PSProDevelop && root.PSProDevelop.diagnose) {
      try {
        var A = root.PSProDevelop.diagnose({ scores: sc, raw: raw });
        autoSummary = A.summary || '';
        (A.items || []).forEach(function (it) {
          if (it.on && it.value) steps.push({ label: it.label, value: String(it.value), reason: it.reason || '' });
        });
      } catch (eA) { autoSummary = ''; }
    }
    if (!steps.length) steps.push({ label: '자동 보정', value: '이미 균형이 잘 잡혀 추가 보정 불필요', reason: '' });

    /* ---------- 다음 촬영 실전 팁 ---------- */
    var stState = { sc: sc, ex: ex, gear: gear, exif: exif, depth: depth, clip: clip, seg: seg, aiV: aiV };
    var tips = shootingTips(ctx, stState);

    /* ---------- 한 줄 핵심 평론 ---------- */
    var topStrong = (expert && expert.strengths && expert.strengths[0]) ? String(expert.strengths[0]).split(' — ')[0] : (strengths[0] || '').split(' — ')[0];
    var topWeak = (recipe[0] && recipe[0].title) ? recipe[0].title : (weaknesses[0] || '').split(' — ')[0];
    var headline = grade + '등급 ' + total + '점' + (gi.title ? ' (' + gi.title + ')' : '') + ' — ';
    if (clip && clip.imp.light && clip.imp.mood) {
      headline += clip.imp.light.ko + ' 빛과 ' + (clip.moods && clip.moods[0] ? clip.moods[0].ko : clip.imp.mood.ko) + ' 분위기가 화면의 인상을 만들고, ';
    }
    if (topStrong && topWeak) headline += topStrong + '은 살아 있으나 ' + topWeak + '이 가장 먼저 고칠 지점입니다.';
    else if (topWeak) headline += topWeak + '을 먼저 고쳐 보세요.';
    else headline += topStrong ? topStrong + '이 강점이에요.' : '전체적으로 균형 잡힌 컷이에요.';

    /* 세그멘테이션 요약 */
    var segText = '';
    if (seg && seg.ok) {
      var topSeg = (seg.top || []).slice(0, 4).map(function (t) { return t.ko + ' ' + t.pct + '%'; }).join(' · ');
      segText = '세그멘테이션(PP-MobileSeg-Base ADE20K + U2NetP): ' + topSeg + ' — 주 피사체 ' + seg.subjectPct + '%, 하늘 ' + seg.skyPct + '%' + (seg.ms ? ' · ' + (seg.ms.total || 0) + 'ms' : '');
    } else {
      segText = '세그멘테이션 미계산 — 현상 → 마스크 탭의 “세그멘테이션 계산”을 누르면 피사체·배경·하늘 점유율과 자동 마스크를 쓸 수 있어요.';
    }
    var depthText = depth ? ('깊이(Depth Anything V2 Small int8): 근경 ' + depth.nearPct + '% · 중경 ' + depth.midPct + '% · 원경 ' + depth.farPct + '% · 깊이 대비 ' + depth.contrast + (depth.ms ? ' · ' + depth.ms + 'ms' : '')) : '깊이 미계산 — 상세를 열면 자동 계산됩니다.';
    var clipText = clip ? ('CLIP ViT-B/32 zero-shot: 전문가 인상 ' + Math.round(num(clip.pro) * 100) + '% · 스냅 ' + Math.round(num(clip.amateur) * 100) + '% · 빛 ' + Math.round(num(clip.lightGood) * 100) + '% · 구도 ' + Math.round(num(clip.compGood) * 100) + '%' + (clip.ms ? ' · ' + clip.ms + 'ms' : '')) : 'CLIP 시맨틱 미계산 — 상세를 열면 자동 계산됩니다.';

    return {
      id: ctx.id || '', total: total, grade: grade, genre: genre, genreKo: GENRE_KO[genre] || genre,
      headline: headline, impression: impression, strengths: strengths.slice(0, 3), weaknesses: weaknesses.slice(0, 3),
      aspects: aspects, steps: steps, autoSummary: autoSummary, segText: segText, depthText: depthText, clipText: clipText,
      cropTip: cropTip, tips: tips, focal: gear.focal, focalRange: gear.range || null,
      hasDepth: !!depth, hasClip: !!clip, hasSeg: !!(seg && seg.ok)
    };
  }

  function render(el, ctx) {
    if (!el) return null;
    var m = build(ctx);
    var h = '';
    h += '<div class="dc-head"><span class="dc-title">AI 전문가 비평</span>' +
      '<span class="dc-badge">' + esc(m.genreKo) + ' · ' + m.grade + ' ' + m.total + '점</span>' +
      '<span class="dc-badge muted">온디바이스 v18</span></div>';
    h += '<p class="dc-headline">' + esc(m.headline) + '</p>';
    if (m.impression) h += '<p class="dc-impression">' + esc(m.impression) + '</p>';
    h += '<div class="dc-cols">';
    h += '<div class="dc-col good"><h4>강점</h4><ul>' + m.strengths.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div>';
    h += '<div class="dc-col bad"><h4>아쉬운 점 · 개선 포인트</h4><ul>' + m.weaknesses.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul></div>';
    h += '</div>';
    h += '<div class="dc-aspects" aria-label="항목별 진단">';
    m.aspects.forEach(function (a) {
      var has = a.score != null;
      var v = has ? clamp(a.score, -100, 200) : 0;
      var wPct = has ? clamp((v + 100) / 300 * 100, 2, 100) : 0;
      var cls = !has ? '' : (a.raw >= 80 ? '' : (a.raw >= 58 ? ' mid' : ' low'));
      h += '<div class="dc-aspect" data-aspect="' + esc(a.key) + '"><span class="dca-l">' + esc(a.label) + '</span>' +
        '<span class="dca-bar" aria-hidden="true">' + (has ? '<span class="dca-fill' + cls + '" style="display:block;width:' + wPct.toFixed(1) + '%"></span>' : '') + '</span>' +
        '<span class="dca-n mono">' + (has ? v : '—') + '</span>' +
        '<span class="dc-aspect-note">' + esc(a.note) + '</span></div>';
    });
    h += '</div>';
    h += '<div class="dc-crop"><b>크롭 · 시선 제안</b> ' + esc(m.cropTip) + '</div>';
    h += '<div class="dc-recipe"><h4>바로 적용 가능한 수치 보정 레시피</h4><div class="dc-recipe-list">';
    m.steps.forEach(function (s) { h += '<span class="dc-step"><b>' + esc(s.label) + '</b> ' + esc(s.value) + '</span>'; });
    h += '</div><div class="dc-apply">' +
      '<button type="button" class="btn btn-sm btn-primary" id="dcApply">Auto-Develop 적용</button>' +
      '<span class="dc-apply-note">현상 패널에 같은 값을 넣고 보정 후 예상 점수를 다시 계산합니다 · 원본은 보존</span>' +
      '</div></div>';
    if (m.tips && m.tips.length) {
      h += '<div class="dc-tips"><h4>다음 촬영 실전 팁 <span class="muted">(보유 장비 기준)</span></h4><ul>' + m.tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>';
    }
    h += '<div class="dc-foot"><p>' + esc(m.depthText) + '</p><p>' + esc(m.clipText) + '</p><p>' + esc(m.segText) + '</p></div>';
    el.innerHTML = h;

    var btn = el.querySelector('#dcApply');
    if (btn) btn.addEventListener('click', function () {
      var ok = false;
      if (root.PSProDevelop && root.PSProDevelop.applyRecipeFromCritique) ok = root.PSProDevelop.applyRecipeFromCritique();
      if (root.PSApp && root.PSApp.toast) root.PSApp.toast(ok ? 'AI 비평 레시피를 현상 패널에 적용했어요 — 슬라이더로 미세 조정하세요' : '먼저 사진을 열어 주세요');
      var panel = document.getElementById('lrTonePanel');
      if (panel && ok) { try { panel.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
    });
    return m;
  }

  root.PSCritique = { build: build, render: render, focalRange: focalRange, gearComment: gearComment, shootingTips: shootingTips };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.PSCritique;
})(typeof window !== 'undefined' ? window : globalThis);
