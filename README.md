# Photoselector v16 (대청소 · 버튼 재배치 · 즉시 코멘트 · 온디바이스 AI 확장 · 큐 Append)

갤럭시 앨범 사진을 한 번에 **온디바이스 AI(YuNet 얼굴 · NanoDet 객체 검출 · MobileNetV3 장면 분류) · 비파괴 현상 12슬라이더·톤 커브·8색 HSL·Auto-Develop · 3D LUT 24종 · EXIF 프레임 22종 · 파노라마·캐러셀 분할·장노출 스태킹·콜라주·포트폴리오 PDF/웹북·.CR2 뷰어·EXIF/SHA-256 내보내기**까지 다루고,
**@latioght 인스타 723장 성장 그래프 · 개선 리포트 · 장비 통계 · 촬영 인사이트 · Firebase 클라우드 동기화**를 내장한 사진 셀렉 도구입니다.

## v16 새 기능 (독립 Android APK 전용 · `versionCode 16` / `versionName "16.0"` · 동일 debug keystore SHA-256 `021824bb3203a2c4cf9f9abcee07f6505fa22c589c6e59854569034c38b80937`)

> 미니앱 업데이트 없음. v15 자산(비파괴 현상 12·톤 커브·HSL·Auto-Develop, 컬러 매칭, 수평 자동 교정, 캐러셀 분할, 기간 포트폴리오 PDF/웹북, 콜라주, 습관·검색·매니페스트, .CR2 뷰어, YuNet 회전 폴백, LUT 24종, EXIF 프레임 22종·로고 13종, 5개국어, 723장 시드, `photoselector-e64b0` Firebase) 유지.

### 1) 잡기능 정리 — 최종 핵심만 유지
- **삭제(모듈·패널·버튼·i18n·SW 프리캐시까지)**: `photo-map.js`(여수 지도) · `golden-hour.js`(골든/블루아워) · `gear-log.js`(셔터 로그·체크리스트) · `event-sort.js`(행사 6탭 분류) · `astro-planner.js`(천체 플래너) · `film-roll.js`(필름 롤) · `xmp.js`(XMP 사이드카) · `ig-grid.js`(인스타 3×3) · `light-meter.js`(별도 노출계) · `print-check.js`(인쇄 300dpi) · `contact-sheet.js`(밀착 인화지) · `dof-calc.js`(DoF·ND) · `vision-slot.js`(클라우드 Vision 슬롯) + 3D 릴리프·ZIP 앨범·시퀀서/무드보드 패널 정리.
- **유지**: 라이브러리(추가·날짜 묶기·앨범·등급/장면 필터·중복 정리·스마트 검색) / 편집(현상 12·톤 커브·HSL·Auto-Develop·LUT 24·비포/애프터·수평 교정·컬러 매칭·클리핑 경고) / 도구 8종 / 분석 3세그먼트 / 설정(언어·보유 장비·Firebase·저장소 관리).

### 2) 버튼 재배치 — 5탭 중심 단순 동선
- 홈 허브 26버튼·스튜디오 31종 제거. 하단 5탭(`라이브러리 · 편집 · 도구 · 분석 · 설정`).
- **라이브러리 상단 액션 3개만**: `+ 사진 추가` / `+ 폴더·ZIP`(미니 메뉴: 앨범 폴더째 · ZIP) / `정렬·필터`(아이콘 1개). 분석 중에도 항상 활성.
- **도구 탭**: 2열 카드 **8종** 한 화면 — EXIF 프레임 · 상하좌우 파노라마 · 캐러셀 분할 · 장노출 스태킹 · 콜라주 2×2·3×3 · 포트폴리오 PDF·웹북 · .CR2 RAW 뷰어 · EXIF·SHA-256 내보내기.
- **분석 탭**: 상단 세그먼트 `성장 그래프 | 리포트 | 장비·인사이트` (장비 통계 + 촬영 인사이트/스마트 검색). 연간 결산(잔디 히트맵)은 성장 그래프 하단.
- **설정**: 언어 · **보유 장비**(5D4/80D/AE-1 + 렌즈 3종) · Firebase 동기화 · **저장소 관리**(사진/썸네일/미리보기 용량, 미리보기 캐시만 비우기, 전체 비우기).

### 3) 사진 1탭 → 첫 뷰포트 즉시 코멘트
- 상세 첫 화면(`#dHero`): 컴팩트 미리보기 + **점수(-100~200) · 등급 · 장면 태그** 배지 + **핵심 1줄 총평** + **AI 상세 코멘트**(전문가 강점 + 온디바이스 AI 객체/장면 + 확장 지표 + 상대 순위) + **보완점 TOP 3** + 바로 실행 **`편집하기` · `프레임` · `연사 비교`** 버튼이 스크롤 없이 보인다.
- 편집 스트립: 자동 · 현상 · LUT · **수평** · **매칭** · 프레임 · 비교 · 정보(8종).

### 4) 온디바이스 AI 확장 + 확장 비교 지표 + 처리 속도
- **새 모델 2종 번들(외부 요청 0 · Apache-2.0)**:
  - `assets/models/nanodet_plus_1.5x_416.onnx` (3.8MB · OpenCV Zoo NanoDet-Plus-m-1.5x 416 · Apache-2.0): COCO 80종 객체 검출 → 인물 수·주요 객체 태그·화면 점유율·얼굴/구도 균형.
  - `assets/models/mobilenetv3_large_100.onnx` (21.9MB · timm mobilenetv3_large_100.ra_in1k · Apache-2.0): ImageNet-1k 분류 → top-5 + 장면 태그 다중 라벨(바다·수변, 산·자연, 도시·건축, 꽃·식물, 음식·카페, 장비·카메라, 동물, 탈것·이동, 실내·일상).
  - YuNet(232KB, 90°/270° 회전 폴백) 유지. `ai-worker.js` 워커 풀(최대 2)에서 ONNX Runtime Web WASM 실행. 순차 예열로 초기 동시 컴파일 스파이크 방지.
- **확장 비교 지표(`compare-metrics.js`)**: 피사체 분리도·보케 / 미시 대비·텍스처 선예도 / 동적 범위 활용률 / 색조 조화도 / 팔레트 엔트로피 / 노이즈 추정 σ / 화면 점유율 · 인물 수 · 주요 객체 · 장면 / 얼굴·구도 균형 + **전체 순위 · 장르 평균 대비 Δ · 장르 백분위 · 연사/유사 컷 대비 Δ점과 강점·약점 차이**.
- **비교 루페(2장)**: `#lpMetrics`에 항목별 A/B 막대(0~100) + `Δ` + `A 승/B 승/무승부` 배지. 상세 정보 영역에도 확장 지표·상대 비교 표시.
- **처리 속도**: Worker 풀 최대 6(코어-1) · OffscreenCanvas 비동기 WebP 인코딩 · **미리보기(≤1080×2340) 캐시를 백그라운드 큐로 분리**(점수·코멘트 먼저 표시) · `createImageBitmap` 리사이즈 디코드 · AI 워커 병렬.
  - 실측(실사진 12장, 390×844 모바일 Chromium): v15 장당 평균 919~986ms → **v16 678~716ms**, 점수·코멘트 표시 처리량 2.87~2.95장/초 → **4.07~4.75장/초**(AI 2모델 추가 포함 · 미리보기 캐시까지 포함 3.17~3.48장/초).

### 5) 분석 중 사진 추가 (Append Queue)
- 큐 기반 파이프라인 재설계: 분석 중에도 `+ 사진 추가` / `+ 폴더·ZIP`가 비활성화되지 않고 **기존 대기 큐 뒤에 이어 붙음**(초기화 없음).
- 동일 파일(`name+size+lastModified` 해시) 중복 자동 스킵 → 토스트 `N장 추가됨 (중복 M장 건너뜀)`.
- 슬림 플로팅 진행바: `완료 / 전체 큐`(실시간 증가) · 예상 남은 시간 · 일시정지/재개/취소.
- 완료된 사진부터 그리드로 실시간 스트리밍, 진행 중에도 탭해서 코멘트 확인 가능.

# Photoselector v15 (최종 완성판)

갤럭시 앨범 사진을 한 번에 **비파괴 현상 12슬라이더 · 톤 커브 4채널 · HSL 8색 컬러 믹서 · Auto-Develop · 컬러 매칭 · 수평 자동 교정 · 인스타 캐러셀 분할 · 기간 포트폴리오 PDF/웹북 · 3D LUT 24종 · 온디바이스 YuNet 얼굴 검출**까지 다루고,
**@latioght 인스타 723장 실력 분석 그래프 · 개선 리포트 · 촬영 습관 대시보드 · Firebase 클라우드 동기화**를 내장한 사진 셀렉 도구입니다.

## v15 새 기능 (독립 Android APK 전용 · `versionCode 15` / `versionName "15.0"` · 동일 debug keystore)

> 미니앱 업데이트 없음. v14 자산(LUT 24종·.cube·비포/애프터, 밀착 인화지, 잔디 달력·연간 결산, DoF·화각·ND, 인쇄 해상도, 클리핑 경고, 중복 정리, 행사 분류, YuNet ONNX·ORT WASM 로컬 번들, EXIF 프레임 22종·로고 13종, Adobe Lightroom Mobile 스타일 UI, 5개국어, 723장 시드, `photoselector-e64b0` Firebase) 그대로 유지.

- **⑰⑱㉘ 풀 비파괴 현상 엔진 + 톤 커브 + HSL + Auto-Develop (`pro-develop.js`)** — 비파괴 슬라이더 12종(노출 EV·대비·하이라이트·섀도우·화이트·블랙·색온도·틴트·채도·생동감·선명도·비네팅), RGB+R/G/B 4채널 톤 커브(캔버스 포인트 드래그 · PCHIP 단조 3차 보간 256 LUT), 8색(빨강·주황·노랑·초록·아쿠아·파랑·보라·마젠타)×H/S/L HSL 컬러 믹서. **Auto-Develop**: 점수·raw 지표(클리핑·색캐스트·계조 폭·기울기)를 진단해 부족한 항목만 노출·하이라이트/섀도우·대비·WB·채도·선명도·추천 LUT·수평값을 한 번에 산출·적용하고, 보정된 픽셀을 엔진 v8 로 다시 채점해 **보정 전/후 예상 점수**를 표시. 항목별 ON/OFF · **비파괴 JSON 저장/복원/내보내기** · 조정본 PNG. 상세 편집기 스트립의 `자동 / 현상` 버튼과 통합.
- **㉛ 사진별 컬러 매칭 Match Look (`color-match.js`)** — 기준 사진 1장의 LAB 평균·표준편차를 추출해 대상 사진을 Reinhard 컬러 트랜스퍼로 매칭. 강도 0~100% 슬라이더, 전/후/기준 3분할 미리보기, PNG 저장, 선택 사진 전체 적용 ZIP.
- **㉒㉞ 수평 자동 교정 & 최대 내접 크롭 (`auto-level.js`)** — 소벨 엣지 방향 히스토그램(Hough-lite)으로 기울기를 추정해 ±N° 자동 회전, 잘림 없는 최대 내접 크롭 사각형 미리보기, 수동 미세 슬라이더(±15°), PNG 저장.
- **㊳ 인스타 캐러셀 자동 분할기 (`carousel-split.js`)** — 와이드·파노라마 사진을 인스타 4:5(1080×1350) 또는 1:1(1080×1080) 비율의 2~6장 이음새 없는 연속 슬라이드로 칼분할(겹침 0·세로 크롭) + 미리보기 스트립 + JPEG ZIP/갤러리 일괄 저장.
- **㊴ 기간·요일·시간 지정 포트폴리오 PDF/웹북 (`portfolio-book.js`)** — 시작 날짜·요일·시간 ~ 끝 날짜·요일·시간과 최소 점수·S/A급 조건으로 사진을 자동 셀렉, 표지(제목·`© latioght`·작가 노트) + EXIF 표기 사진 페이지로 웹북 생성. `window.print()` A4 `@page` 인쇄/PDF 저장 + 단독 HTML 웹북 저장.
- **⑲⑳㉑ 캐러셀 시퀀서 · 콜라주 · 5색 팔레트 무드보드 (`studio-pack.js`)** — 색온도/밝기/점수 자동 정렬 + 드래그·↑↓ 순서 변경·저장, 2×2/3×3/매거진 콜라주 PNG, K-means 대표 5색(HEX 복사·비율 바) 무드보드 카드 PNG(1080×1350).
- **㉔㉕㉖ 습관·슬럼프 대시보드 · 통합 검색/스마트 컬렉션 · 백업 매니페스트 (`insights-backup.js`)** — 12개월 막대·점수 이동평균·최근 4주 추세·장비 편중 HHI·슬럼프 감지(점수 하락/빈도 급감/촬영 공백), 태그·키워드·장비·장소·점수·날짜 통합 검색 + 조건 저장/재실행, 파일명·날짜·점수·크기·SHA-256 체크섬 CSV/JSON.
- **㊱ 캐논 .CR2 RAW 기본 헤더/내장 프리뷰 뷰어 (`cr2-viewer.js`)** — TIFF/IFD 직접 파싱으로 .CR2 내장 JPEG 프리뷰 추출 + 카메라·렌즈·ISO·셔터·조리개·촬영시각 표시(디모자이킹 미지원 · 1차 선별용 안내).
- **㉙ 선택적 클라우드 Vision AI 슬롯 (`vision-slot.js`)** — 설정에서 사용자 개인 API 키 입력·사용 켜기(기본 꺼짐·하드코딩 0·localStorage 경고)일 때만 "연결 테스트"로 외부 호출. 끄면 100% 오프라인.
- **YuNet 회전 폴백 (`ai-face.js`)** — 1차 0° 검출이 0명일 때만 90°/270° 회전 재검사(정상 컷은 추가 추론 0회 · 속도 영향 0). 검출 상자를 원본 좌표로 역변환.
- **5개국어 i18n 갱신** — v15 도구 7종·허브·패널 제목 5개 언어(ko/en/zh/de/ja).

## v14 기능 (유지)

갤럭시 앨범 사진을 한 번에 **3D LUT 24종 컬러 그레이딩 · 온디바이스 YuNet 얼굴 검출 · 실시간 스트리밍 분석 · 셀렉 · 채점 · EXIF · 구도 30 · 캐논 피킹 · 스튜디오**까지 다루고,
**@latioght 인스타 723장 실력 분석 그래프 · 개선 리포트 · 잔디 달력 · Firebase 클라우드 동기화**를 내장한 사진 셀렉 도구입니다.

## v14 새 기능 (독립 Android APK 전용 · `versionCode 14` / `versionName "14.0"` · 동일 debug keystore)

> 미니앱 업데이트 없음. v13 자산(YuNet ONNX·ORT WASM 로컬 번들, EXIF 프레임 22종·로고 13종, 장비 통계·여수 지도·골든아워·워터마크 내보내기·장비 로그, 날짜별 묶기, 5개국어, 723장 시드, `photoselector-e64b0` Firebase) 그대로 유지.

- **⑪ 컬러 그레이딩 · 내장 3D LUT 24종 + `.cube` (`lut-pack.js`)** — 실제 캔버스 픽셀에 25³ 격자 LUT를 트라이리니어 보간으로 적용(CSS 필터 아님). 필름·인물·시네마·야경·흑백 24종: Kodak Gold 200 · Portra 400/800 · CineStill 800T · Ektar 100 · Superia 400 · Velvia 50 · Provia 100F · Classic Chrome · Ilford HP5 · Tri-X 400 · Teal & Orange · Moody Forest · Blue Hour · Soft Matte + **Soft Skin · Clean Bright · Golden Hour Warm · Nordic Cool · Tokyo Night · Cafe Vintage · Silver Gelatin B&W · High Key B&W · Muted Green**. 각 프리셋 그레인·할레이션 후처리, 카테고리 칩(전체/필름/인물/시네마/야경·쿨/흑백/내 `.cube`) + **실시간 썸네일 미리보기**, 강도 0~100%, **좌우 드래그 비포/애프터 슬라이더**, `.cube` 3D LUT 파일 파싱(DOMAIN_MIN/MAX·TITLE), JPEG/PNG 내보내기(APK `Pictures/포토셀렉터/LUT/`).
- **⑫·㉟ 유사·중복 사진 자동 정리 (`dup-cleaner.js`)** — 사진별 dHash 64비트 + 컬러 히스토그램 4×4×4 로 다른 날 찍은 비슷한 구도까지 묶음(밝기 조건으로 어두운 사진 함정 차단, 대표 사진 그리디 묶음). 그룹별 베스트 1장 보존 추천(종합 점수 최고) + 나머지 삭제 후보 체크 + **절약 가능 용량(MB)**, 체크 후보는 앱에서 비파괴 "제외" 표시만(실제 삭제는 갤러리).
- **⑬ 방송부·행사 사진 일괄 분류 (`event-sort.js`)** — YuNet 얼굴 수 + 장면·흔들림 지표로 `독사진 / 2인 / 단체사진(3+) / 무대·야간 / 풍경·공간 / 흔들림·제외 후보` 6탭 자동 분류. 탭 전체 선택 · 앨범에 담기 · 워터마크 내보내기 도구로 넘기기 연결.
- **⑭ 인쇄·전시·액자 해상도 체크 (`print-check.js`)** — `4×6 · 5×7 · A4 · A3 · A2 · 전시 20×30" · 정사각 12×12" · 직접 cm/inch` 프리셋 × (5D4 6720×4480 · 80D 6000×4000 · 선택 사진 실제 px) 유효 DPI 표(300 우수 / 200~299 양호 / 150~199 주의 / <150 부족) + **잘리는 크롭 비율 시각화** + 300dpi 최대 인화 크기.
- **⑮ 촬영일 달력 히트맵(잔디) & 연간 결산 카드 (`year-recap.js`)** — 인스타 723장 + 내 사진 촬영일을 합친 GitHub 잔디형 연간 히트맵(2023~2026 연도 전환) + 결산 카드(총 촬영일 · 최다 촬영 월 · 평균 점수 · 최고점 컷 · 성장폭 · 주로 쓴 장비) + **1080×1350 PNG 카드 저장**.
- **⑯·㉚ 피사계 심도·화각·과초점·ND 계산기 (`dof-calc.js`)** — `EOS 5D Mark IV (1.0×)` vs `EOS 80D (1.6×)` 나란히 비교, 보유 렌즈 프리셋(70-200mm f/2.8L · 50mm f/1.8 · 55-250mm f/4-5.6) · 초점거리 · 조리개 · 거리 입력 → 전방/후방/총 심도 · 과초점 거리 · 수평/수직/대각 화각 · 35mm 환산 초점거리 + SVG 단면도 + **ND4~ND1000 (1~10스톱) 장노출 셔터 계산기**.
- **㉝ 필름 35mm 밀착 인화지 (`contact-sheet.js`)** — AE-1 필름 롤/선택 사진 최대 36컷을 검은 배경 · 35mm 스프로킷 천공 · 프레임 번호 01A~36A · 헤더(카메라 · 필름명 · 날짜)가 들어간 2400px 폭 포스터로 생성 + PNG 저장(APK `Pictures/포토셀렉터/Contact/`).
- **㊲ 히스토그램·클리핑 경고 (`clipping.js`)** — 상세 뷰어 우상단 경고 아이콘 토글: 하이라이트 날아간 픽셀 빨강 `#FF3B30` · 섀도우 뭉개진 픽셀 파랑 `#0A84FF` 실시간 오버레이 + `%` 수치(라이트룸 기준: 채널 250+/8−).
- **Adobe Lightroom Mobile 스타일 UI/UX (`styles.css` · `lr-editor.js`)** — 딥 블랙(`#0B0B0C` 배경 · `#161618` 카드 · 흰색 8% 경계선 · Adobe Blue `#1473E6`) · 하단 고정 5탭(`라이브러리 / 편집 / 도구 / 분석 / 설정`, 모노크롬 라인 아이콘 · 44px 이상 터치) · 분석 하위 내비(리포트/인스타/기록). 상세 사진 보기 = 풀블리드 사진 + 상단 최소 아이콘(← · 얼굴 · 클리핑 · 내보내기) + 하단 가로 스크롤 도구 스트립(**자동 / 라이트 / LUT / 프레임 / 비교 / 정보**), 자동·라이트는 실제 픽셀 톤 조정(레벨 스트레치·노출 EV·대비·따뜻함·채도) 미리보기와 조정본 PNG 저장. 홈 허브는 촬영/편집·내보내기/분석·관리 3그룹 카드로 재정리.
- **YuNet 실전 인물사진 검증 + 소형 오검출 필터** — 마스크·안경·선글라스·클로즈업 저조도·단체 네컷 실사진으로 검출 수·점수·ms 전수 측정. 프레임 한 변 2.5% 미만의 자잘한 박스는 오검출로 보고 제거(`MIN_FACE_SIDE=0.025`).


## v13 새 기능 (독립 Android APK 전용 · `versionCode 13` / `versionName "13.0"` · 동일 debug keystore)

> 미니앱 업데이트 없음. 기존 `downloads/포토셀렉터_v11_단독실행.html` 보존. v12 자산·보안 설정·5개국어·Lightroom UI·723장 시드·Firebase `photoselector-e64b0` 그대로 유지.

- **온디바이스 YuNet 얼굴 검출 (`ai-face.js` + `assets/models/yunet_2023mar.onnx` 232KB Apache-2.0 + `assets/ort/` onnxruntime-web 1.19.2 WASM 로컬 번들)** — 외부 CDN 0, 완전 오프라인. 분석용 640×640 BGR 입력 → score=√(cls·obj) · NMS 0.3 · 최대 20명. 실제 얼굴 수·바운딩 박스·5 키포인트로 ① 독사진/2인/단체 자동 분류 ② 얼굴 위치 기반 여백·가장자리 잘림 평가 ③ 얼굴 영역 라플라시안 분산 기반 인물 초점 실측을 채점에 반영(종합 ±8 이내). 상세 뷰어 `얼굴 검출 (YuNet)` 토글 오버레이 + 인스펙터 얼굴 카드. ORT/WASM 실패·얼굴 0명은 v8 휴리스틱 원점수로 안전 폴백. CSP에 `'wasm-unsafe-eval'` + `worker-src 'self' blob:` 최소 추가, `MainActivity` 가 `.wasm`→`application/wasm` 서빙.
- **⑥ 렌즈·초점거리·장비 사용 통계 (`gear-stats.js`)** — EXIF+필름 롤 기준 카메라별(5D4·80D·AE-1) · 렌즈별(70-200mm f/2.8L·50mm f/1.8·55-250mm f/4-5.6·필름명) · 초점거리 구간 · 조리개 · 셔터 · ISO 분포 + 장비별 평균 점수 Lightroom 톤 SVG 차트.
- **⑦ 여수 출사 지도 · GPS 히트맵 (`photo-map.js`)** — 타일 서버 없이 SVG로 그리는 여수 해안선 벡터 미니맵(기준 34.7604°N 127.6622°E · 돌산·오동도·만성리·소호·이순신광장·웅천·여수충무고·여서로타리·해양공원 라벨). EXIF GPS 사진을 0.8km 클러스터링 → 장소별 장수·평균 점수·베스트 컷 + Google/Naver 지도 링크.
- **⑧ 노출 시뮬레이터 & 황금/블루아워 계산기 (`golden-hour.js`)** — 여수 기준 선택 날짜의 천문박명(-18°)·항해박명·여명·골든아워(-4°~+6° 오전/오후)·일출·남중·일몰·블루아워(-6°~-4°) 타임라인. 조리개 f/1.4~f/22 · 셔터 30s~1/8000s · ISO 50~25600 · 장면 EV 슬라이더 → 실시간 밝기 미리보기 · 설정 EV100 · 예상 심도(하이퍼포컬 H=f²/Nc+f, 5D4 c=0.0288 / 80D 0.0179) · 핸드헬드 흔들림(1/(f×크롭), 5D4 1.0× vs 80D 1.6×).
- **⑨ 워터마크·서명 배치 + 리사이즈 일괄 내보내기 (`export-batch.js`)** — 기본 `© latioght`, 위치 9곳·투명도·크기·여백·글자색·글꼴·그림자·품질. 프리셋 `인스타 4:5 (1080×1350)` / `인스타 정사각 (1080×1080)` / `인스타 가로 (1080px)` / `블로그 (1600px)` / `원본`. 여러 장 일괄 → APK는 MediaStore `Pictures/포토셀렉터/Export/`, 웹은 `.zip`. (원본/1600px 프리셋은 앱이 보관한 최대 1080px 폭 프리뷰 해상도 기준 — v8부터 원본 파일은 보관하지 않음)
- **⑩ 셔터 카운트·장비 로그 & 출사 체크리스트 (`gear-log.js`)** — 5D4·80D·AE-1 별 셔터 수(±100 스텝)·배터리 사이클·센서/렌즈 청소 주기(D-day) · 메모(localStorage). 출사 체크리스트 프리셋 4종(일반/스냅·천체·별궤적·인물/행사·필름(AE-1)) 항목 추가/수정/체크/삭제/초기화.
- **스튜디오 정리 & EXIF 프레임 개선** — 도구 17종을 카테고리 3그룹(촬영 도구 / 편집·내보내기 / 분석·관리)으로 묶고 5개국어 등록. EXIF 프레임은 **22종**(기존 16 + 신규 `Polaroid`·`35mm Sprocket`·`Gallery Mat`·`Magazine`·`Split Dual`·`Minimal Blur`), `logos/hasselblad.svg` 파일화(13종 파일 로고), 잘림 방지 자동 축소(fitWidth) · 정렬·굵기·색·여백·구분선·상단 라벨·토큰 서식이 전 테마에 실제 반영, 커스터마이즈 초기화 버튼.
- **삼성 갤러리식 날짜별 묶기** — 상단 필터 `전체` / `연도별` / `월별` / `일·요일별`(예: `2026년 10월 26일 (월)`) + 스티키 날짜 헤더(장수 표시). 날짜는 EXIF DateTimeOriginal 우선 → 파일 수정일(인스타 저장일) → 가져온 시각 순. 설정 localStorage 유지.

# Photoselector v12 (v12.1)

갤럭시 앨범 사진을 한 번에 **실시간 스트리밍 분석 · 셀렉 · 채점 · EXIF · 구도 30 · 캐논 피킹 · 스튜디오**까지 다루고,
**@latioght 인스타 723장 실력 분석 그래프 · 개선 리포트 · 점수 향상 로드맵 · Firebase 클라우드 동기화**를 내장한 사진 셀렉 도구입니다.

## v12 · v12.1 새 기능 (APK 전용 · 클린 모듈 · 보안 강화)

> 미니앱 업데이트는 중단하고 **독립 Android APK(`com.latioght.photoselector`, versionCode 12 / versionName 12.0, 동일 debug keystore)** 로 개발을 전환했습니다. 기존 `downloads/포토셀렉터_v11_단독실행.html` 은 보존합니다.

- **클린 모듈 분리** — `safe.js`(보안 유틸) · `i18n.js`(5개국어) · `exif-frame.js`(Exif Frame 테마) · `gear.js` · `light-meter.js` · `astro-planner.js` · `xmp.js` · `film-roll.js` · `loupe.js` · `ig-grid.js`. 각 파일은 단일 책임 + 짧은 함수 + 한글 주석.
- **보안 강화** — `AndroidManifest` `usesCleartextTraffic=false` · `allowBackup=false` · `CAMERA` 권한(런타임 요청). `MainActivity`: `setAllowFileAccessFromFileURLs/UniversalAccessFromFileURLs(false)`, 외부 호스트 403 차단(허용: Firebase/Google HTTPS만), 외부 https 링크는 브라우저 Intent 로 분리(http 차단), `@JavascriptInterface` 모든 파일·앨범 이름에 `sanitizeName()` 경로 순회(`..`)/구분자/제어문자 차단. 웹: Strict CSP 메타, `escHtml`·`sanitizeName`·`safeJsonParse` 스키마 검증. 금지 API 키 하드코딩 0.
- **정식 장비 프로필 (`gear.js`)** — Canon EOS 5D Mark IV(1.0×·30.4MP·6720×4480) · EOS 80D(1.6×·24.2MP) · AE-1(35mm 필름) · EF 70-200mm f/2.8L IS II USM(형아백통) · **EF 50mm f/1.8 STM** · **EF-S 55-250mm f/4-5.6 IS STM**. 추가/편집/삭제/사용 선택. 픽셀피치·500룰·NPF·화각 계산이 노출계·천체 플래너·EXIF 프레임과 공유.
- **⑥ 스마트폰 카메라 노출계 (`light-meter.js`)** — `CAMERA` 런타임 권한 + `getUserMedia` 후면 카메라 실시간 측광(권한 거부·카메라 없음 시 Sunny 16/수동 EV 자동 폴백). `M/Av/Tv/P` 모드, 특수상황 `야간·별궤적`(필름 상반칙 `t^p`) · `역광·설경 +1.7EV` · `인물·피부톤 +1.0EV` · `필름 Push/Pull ±stop`, 측광 `평가/중앙중점/스팟(터치)`, 캘리브레이션 ±EV, 측정값 → EXIF 프레임 전달.
- **② 천체사진·별궤적 출사 플래너 (`astro-planner.js`)** — 여수(34.7604°N, 127.6622°E) 기본, 오프라인 NOAA 태양 계산(일출·일몰·시민/항해/천문 박명·암야 지속), 저정밀 달 궤도식(월령·조도·달 뜨는/지는 시각·남중 고도), 은하수/별궤적 적기 점수, 장비별 500룰·NPF 표(5D4 vs 80D), 장노출 스태킹 원클릭 이동.
- **③ 비교 루페 (`loupe.js`)** — 2장 좌/우·상/하 분할, 100/200/400% 동기화 줌·팬, 좌측 픽/우측 픽/제외.
- **① 필름 스캔 롤 관리 (`film-roll.js`)** — AE-1 등 필름 롤(프리셋 7종+직접입력·ISO·현상소·촬영일·메모), 스캔본 묶기, 메타 일괄 기록(`filmMeta`), EXIF 프레임 일괄 연결.
- **④ 인스타 피드 3×3 미리보기 (`ig-grid.js`)** — 최근 @latioght 기록 + 내 사진 3×3 격자, 드래그·버튼 순서 변경, 실측 썸네일 톤 조화 점수(따뜻함·밝기·채도 편차).
- **⑤ 라이트룸 `.xmp` 사이드카 (`xmp.js`)** — `crs:PickStatus`/`xmp:Label`/`xmp:Rating`/`dc:title`/`dc:description`/`dc:subject` 유효 XMP XML, 단일 `.xmp` 또는 `.zip` 내보내기.
- **EXIF 프레임 스튜디오 v12.1 (`exif-frame.js`)** — Exif Frame 실제 앱 테마 **16종**(No frame · Just frame · Simple · **Strap(기본)** · One line · Two line · Shot on one line · Shot on two line · Film · Monitor · Lightroom · Custom One Line · Custom Two Line · Poster · Tip · Cinema Scope) + 기존 v11 6종 유지. 슬림 여백(Strap: 상단/좌/우 0px 풀블리드 + 하단 순백 바 6.8%). 커스터마이즈 탭(한글 라벨): 배경색 · 내부 여백 · 상단/하단/좌측/우측 여백 · 글자색/투명도/정렬 · 글꼴 스타일/굵기/크기/종류 · 상단 라벨 · 구분선 · 1줄/2줄 서식 토큰(`{MAKER}{BODY}{LENS}`, `{ISO}{MM}{F}{SEC}`, `{DIVIDER}`, `{TOP_LABEL}` 등). 브랜드 로고 `logos/*.svg` 12종(Canon·Olympus·Pentax·Ricoh 는 Wikimedia Commons PD, Sony·Nikon·FUJIFILM·Leica·LUMIX·Apple·SAMSUNG·Xiaomi 는 Simple Icons CC0) 로드, HASSELBLAD·일반은 인라인 벡터 폴백.
- **다국어 (`i18n.js`)** — 설정 → 언어: 한국어(ko) · English(en) · 中文(zh) · Deutsch(de) · 日本語(ja). 즉시 전환 + localStorage 저장.
- **유지된 v11 자산** — 2D 파노라마 · EXIF 프레임 스튜디오 · 인간 시각 평가 엔진 v8 · 리포트 · Firebase `photoselector-e64b0` · 723장 시드 · MAX_BATCH 10000 · 커스텀 앨범 · WebP 2단 캐시 · Foreground Service.

## v11 새 기능 (유지)

- **상하좌우 2D 파노라마 스티칭** — 수평 1D에서 **전방향 2D(`dx, dy`)**로 확장. 배치 모드 `자동 2D / 가로(좌↔우) / 세로(상↕하) / 2×2 격자 / 3×2 격자 / 자유 배치`.
  - **정렬 엔진**: 인접 쌍의 4방향(상·하·좌·우) 겹침 영역을 그레이 피라미드(180→480→1200→원본) 다중 스케일 **정규화 상호상관(NCC)**으로 매칭해 `(dx, dy)`와 신뢰도를 산출, **Prim 최대 신뢰도 스패닝 트리**로 기준 사진(자동 모드는 연결도 최대 = 중앙) 중심의 글로벌 좌표계를 조립.
  - **합성**: 겹침 영역 **코사인/선형 페더링**(2D 가중치 `wx·wy`) · **노출·밝기 자동 보정**(겹침 평균 RGB 비를 스패닝 트리로 전파) · **빈 검은 테두리 자동 크롭**(커버리지 마스크 최대 직사각형).
  - **수동 미세 이동**: 합성 후 타일을 클릭해 선택하고 드래그 또는 `X ±1/±10 · Y ±1/±10` 버튼으로 원본 픽셀 단위 보정, 초기화.
  - 실측(합성 2×2 겹침 컷 4장): `(0,-260) (300,0) (0,-260)` 오프셋 정확 복원(NCC 0.997) · 합성 820×680 · 원본 대비 MAE 2.68(JPEG 오차 수준) · 정렬 74ms · 합성 33ms.
- **Exif Frame 스타일 EXIF 프레임 스튜디오** — Google Play Exif Frame 앱과 같은 흐름: ① 사진 선택(1장·여러 장 일괄) → ② 하단 **가로 스크롤 템플릿 썸네일 바**(실제 사진이 입혀진 미리보기 카드, 탭 즉시 캔버스 반영) → ③ **세부 설정 탭(`프레임` / `텍스트` / `배경·비율`)** → ④ **`일괄 적용 · 저장`** 한 버튼으로 선택한 모든 사진에 같은 템플릿·설정 렌더링·저장.
  - **내장 벡터 브랜드 마크 14종**(외부 이미지 0, 100% 인라인 Canvas path): Canon · SONY · Nikon · FUJIFILM · **Leica(레드 닷)** · LUMIX/Panasonic · OLYMPUS/OM SYSTEM · RICOH · PENTAX · HASSELBLAD · Apple · SAMSUNG · Xiaomi · 일반(CAMERA). EXIF `Make/Model` 자동 매칭(`Canon EOS 80D`→`EOS 80D`, `ILCE-7M4`→`α7 IV`, `SM-S928N`→`Galaxy S24 Ultra`, `iPhone 16 Pro`).
  - **표시 정보 개별 토글**: 브랜드 로고 · 카메라명 · 렌즈 · 촬영 세팅(`24mm · f/2.8 · 1/250s · ISO 100`, canvas에서도 **tabular 숫자 고정폭**) · 촬영 일시 · GPS · 한 줄 캡션. EXIF 없는 필름 사진도 직접 입력 가능.
  - **프리미엄 템플릿 6종**: 클래식 화이트(순백 하단 바·좌측 카메라/렌즈·수직 1px 구분선·우측 로고+세팅) · 갤러리 매트(사방 균등 여백·넉넉한 하단 캡션) · 다크 필름(`#0E0E10` 차콜·실버 타이포·헤어라인) · 블러 카드(원본 블러 배경·라운드 카드·드롭 섀도우) · 필름 보더(검정 필름 테두리·하단 날짜/필름 스탬프) · 미니멀 센터(중앙 로고+1줄 세팅).
  - **비율 5종**(원본 / 4:5 인스타 / 1:1 / 16:9 / 3:4) — 모자란 공간을 여백으로 채워 상하좌우 밸런스 자동 유지. **여백 두께 · 모서리 라운드 · 글씨 크기 · 수직 구분선 ON/OFF · 저장 포맷(PNG/WebP/JPEG)**.
  - **저장**: 고해상도 캔버스 렌더 → 웹/미니앱은 `<a download>`(여러 장은 ZIP) · Android APK는 **`PSAndroid.saveToGalleryAlbum("EXIF Frame", …)`**로 실제 갤러리 앨범 저장.
- **유지된 v10 자산** — Adobe Lightroom UI·플랫 `Ps` 아이콘 · 인간 시각 평가 엔진 v8(19.25ms/장) · 리포트 탭(+23점 로드맵) · Firebase `photoselector-e64b0` · 서버 DB 723장+병합 · `↗` 723/723 · MAX_BATCH 10000 · 커스텀 앨범 CRUD·MediaStore · WebP 2단 캐시 · Foreground Service · 동일 패키지·서명.

## v10 기능 (유지)

- **Adobe Lightroom 정통 UI · UX · 아이콘** — Adobe Spectrum / Lightroom Classic·Mobile 디자인 언어로 전면 리디자인. 캔버스 `#141414` · 패널 `#1D1D1D` · 카드/컨트롤 `#252525` · 보더 `#323232`, 포인트는 절제된 Adobe Blue `#1473E6` / `#378EF0` 하나와 상태색(픽 `#2D9D78`, 제외 `#E34850`, 별점 `#E68619`). 모서리 2~4px·1px 디바이더·그라데이션/글로우/블러/알약 0, 모바일 하단 5탭 내비게이션 · 데스크톱 상단 모듈 스트립과 3단 패널. 앱 아이콘도 딥 네이비 `#001E36` + `#31A8FF` 정사각 아웃라인 + `Ps` 모노그램의 플랫 Adobe 스타일로 교체(PWA 6종 + Android 5밀도 + adaptive).
- **인간 시각 평가 엔진 v8** — 주 피사체 인지·시선 유도(Leading Lines·밝기차·분리비·배경 정리), 여백·프레임 잘림(Edge Clipping) 페널티, OKLab/L* 지각 명암·대비(암부·명부 디테일, 인위적 HDR·과채도 감점), 시간대(골든아워·블루아워·한낮·야간) 색온도 조화, 피부톤 기억색(OKLab 52°) 정확도. 점수 항목과 전문가 코멘트·보완 레시피에 모두 반영.
- **속도 최대치 최적화** — 엔진의 거대한 단일 `analyzePixels`를 TurboFan이 최적화할 수 있는 작은 패스(passMain/passGrad/passFlatNoise/passPoints)로 분리하고, 재사용 typed-array 아레나를 `analyzePixels → analyzeVision → analyzeComp30 → focusMap`이 공유. 480×360 분석 1장 기준 **v9(엔진 v7) 대비 약 5~6배 빠름**(88ms → ~16~21ms, 교차 벤치마크).
- **개선 리포트 탭** — 종합 실력 진단(0~100 / -100~200 병기 · 최근 추세 · 상위 10% 기준), 강점 TOP 2 · 약점 TOP 3, 장면별 성적표(평균 · 가장 많이 깎이는 항목 · 추천 카메라 세팅), **"이 3가지만 고치면 +XX점" 점수 향상 로드맵**(실데이터 빈도 기반 예상 상승폭), 다음 출사 실전 미션 체크리스트(저장됨), 월간/주간 성장 코멘트(구간별 상승·하락 지표 자동 요약), **Markdown 복사 / MD · TXT 내보내기**. 인스타 723장 시드 + 내 사진 EXIF 병합 자동 반영.
- **Firebase 클라우드 동기화(설정 화면)** — 새 전용 프로젝트(`photoselector-e64b0`) 설정이 기본 프리셋으로 입력됨. firebaseConfig JSON 또는 개별 항목 저장·수정·초기화, 연결 테스트(쓰기/읽기), 업로드/다운로드 동기화(Firestore `photoSelector_photos/{id}` 슬림 문서 + `photoSelector_reports/summary`, 옵션 시 Storage `photoSelector_previews/{id}.webp`), Firestore/Storage 보안 규칙 예시. SDK는 연결 테스트·동기화·자동 동기화를 켰을 때만 동적으로 로드 → 기본 오프라인/단독 HTML 외부 요청 0건. 기본 옵션은 **메타데이터만(무료 Spark 플랜 절약)**, 오프라인·미니앱 차단 환경에서는 안내만 남기고 내장 서버 DB(`ps:rec:*`) 유지.
- **유지된 v9 자산** — 10,000장 일괄·커스텀 앨범 CRUD·MediaStore 갤러리 내보내기·EXIF v6(GPS·촬영 환경)·인스타 723장 병합(`전체/인스타/내 사진`)·주간/월간/연간 그래프·WebP 2단 캐시·실시간 스트리밍 그리드·Android Foreground Service·MAX_BATCH 10000·`↗` 순수 링크. Worker에서도 `analyzeVision`을 실행하도록 보완.

## v8 기능 (유지)

- **속도 · 논블로킹 분석 파이프라인** — `createImageBitmap` 다운스케일 디코드 + 3개 Worker 풀(분석은 Worker, 디코드·인코드는 5개 비동기 레인)로 메인 UI 스레드 블로킹 없이 처리. v7 대비 메인 스레드 최대 스톨 302ms → 105ms. 내장 엔진도 v6으로 정밀 튜닝(Otsu 이중모드 · 얼굴 신뢰도 · 중앙 방향성 모션블러 · 천체/야경 점광원 상하 분리 · 연사 초점 가중치).
- **분석 도중 실시간 사진 보기** — 완료된 사진 카드가 그리드에 **바로바로 실시간 추가**되고, 분석이 끝나기 전에도 아무 카드나 탭해 상세 인스펙터·보완점·픽/제외를 즉시 볼 수 있어요. 진행률은 화면 하단의 **슬림 플로팅 진행 바**(`분석 중 42 / 200 · 완료된 사진부터 바로 볼 수 있어요 · [일시정지] [취소]`)로만 표시.
- **2단 캐시(low-storage)** — IndexedDB에는 카드용 썸네일(긴 변 360px WebP q0.74, 장당 ~10KB)과 화면용 미리보기(세로 1080×2340 / 가로 2340×1080 박스에 맞춘 WebP q0.84)만 저장. 원본 파일 바이너리는 분석 즉시 메모리에서 해제.
- **백그라운드 분석 지속 + 진행 알림** — Android APK는 `AnalysisForegroundService`(`foregroundServiceType="dataSync"` + WakeLock)로 상단 알림바에 `포토 셀렉터 분석 중 · 142 / 2,000장` 진행률을 표시하고, 웹/미니앱은 rAF 없이 Worker/MessageChannel로 계속 돌며 탭 제목도 `(42/200) 포토 셀렉터`로 갱신.
- **글씨체 통일** — JetBrains Mono 등 모노 폰트를 전부 제거하고 UI·숫자·캔버스를 **Pretendard 스택 + `tabular-nums`** 하나로 통일.
- **새 Ps 모노그램 아이콘** — Lightroom·Evoto·Canon 스타일 다크 네이비 라운드 스퀘어 + 절제된 라이트룸 블루 프레임 + 볼드 `Ps` + 서브라인. PWA 6종 + Android 런처 5밀도 + adaptive foreground/background 모두 교체.
- **프로 UI 다듬기** — 카드 호버/프레스, 정렬·필터 바, 진행률 바, 앨범·인스펙터 여백과 보더를 정갈하게 정리.

## v7 기능 (그대로 유지)

- **일괄 가져오기 2,000장 확장** — 1회 최대 `2,000장`까지(기존 1,000장), 배치·메모리 해제·진행률·일시정지·취소 그대로.
- **앨범 자동 분류 · 앨범별 보기** — 폴더(ZIP·드래그 포함) 경로(`webkitRelativePath`)로 앨범을 자동 분류하고, `전체 / 앨범별` 카드(커버·장수·평균점수)로 필터합니다. 모바일은 셀렉 화면의 가로 앨범 스트립, 데스크톱은 좌측 라이브러리 패널.
- **Evoto / Lightroom 감성 프로 UI/UX** — 뉴트럴 다크룸 차콜(`#0F1012` / `#16171A` / `#1E2024` / `#2A2D34`) + 단일 포인트 컬러 라이트룸 블루(`#4EA1FF`), Pretendard(tabular-nums — v8에서 모노 폰트 제거), 1.5px 모노크롬 라인 SVG 아이콘(이모지 제거, `↗` 포함).
- **적응형 레이아웃 (`<html data-wide>`)** — 390px 모바일은 컴팩트 상단바·하단 탭·44px 터치, ≥900px 데스크톱은 **좌측 앨범·필터 / 중앙 사진 그리드 / 우측 인스펙터(점수·히스토그램·EXIF·보완점)** 3단 구조.
- **새 프로 로고/앱 아이콘** — 다크 그래파이트 라운드 스퀘어 + 블루 링·화이트 조리개. PWA 아이콘 6종 + Android 런처(5밀도, adaptive foreground/background) 모두 교체.
- **v6.1 바로가기 수정 유지** — `↗`는 `target="_blank"` 없는 순수 `<a href="https://www.instagram.com/p/<code>/">`(44×44px).

## v6.1 수정 (외부 바로가기 버튼)

- **`↗` 바로가기 버튼 먹통 수정** — `target="_blank"`(새 창 요청)을 떼고 **평범한 `<a href="https://www.instagram.com/p/<code>/">` + `rel="noopener noreferrer"`** 로만 렌더링합니다. Pickle 미니앱 WebView에서 외부 링크 확인창이 정상적으로 뜹니다.
- **기록 탭에도 큰 `↗` 버튼** — `상위 대표작`과 같은 44×44px 둥근 사각 `↗` 버튼(`.ia-ext-link`)을 `사진 기록 · @latioght` 각 행 오른쪽에 추가하고, 작은 파란 글씨 링크는 게시물 코드만 남긴 회색 글씨로 정리했습니다.

## v6 새 기능

- **@latioght 인스타 723장 분석 내장** — 게시물 194개 · 사진 슬라이드 723장 전수 분석(2023.06 ~ 2026.11)을 앱을 열자마자 요약 카드로 보여 주고, `인스타` 탭에서 실력 성장 그래프(월별 42개월 곡선 / 연별 막대) · 연도별 평균 · 12단계 분포 히스토그램 · 상위 대표작 12컷 · 성장 스토리 · 강점/보완점/다음 단계 · 월별 메모 33개월 · 723장 사진 목록을 모두 보여 줍니다.
- **확정 스케일 -100 ~ 200점 (25점 간격 12단계)** — 200 전문가·프로 / 140 하이 아마추어 / 50 잘 찍는다 / -100 촬영 실패. 그래프 축·기준선·배지·점수 표기가 모두 이 스케일입니다.
- **사진 기록 탭** — 723장 기록을 연도별로 거르고 점수순·날짜순으로 정렬(보완 힌트·해상도·게시물 링크 포함), 아래에 이 기기 저장 기록과 **서버 DB에서 동기화된 다른 기기 기록**을 표시합니다.
- **서버 DB 동기화** — 미니앱 state(localStorage)에 `ps:insta:seed:v6`(723장 분석)와 사진별 `ps:rec:<id>`(점수·등급·보완점·픽/제외·메모·태그·폴더·촬영일·EXIF)를 자동 디바운스 저장하고, 앱을 열면 서버 DB에서 자동으로 불러옵니다. 상단에 `☁️ 서버 저장됨` / `오프라인 로컬` 상태 표시. 단독 HTML·APK는 내장 시드 + localStorage/IndexedDB로 같은 화면을 제공합니다.
- **안내 문구 정리** — `정직한 안내`, `솔직한 안내`, `갤러리에서 여는 팁`, `삼성 갤러리 여는 법` 배너/문구를 모두 삭제했습니다.
- **갤러리에서 열기 개선(APK)** — WebView 파일 선택기가 `ACTION_GET_CONTENT` + `Intent.createChooser`로 열리고, 삼성 갤러리(`com.sec.android.gallery3d`)가 설치돼 있으면 Chooser 최상단 우선 옵션(`EXTRA_INITIAL_INTENTS`)으로 들어갑니다. 다중 선택(`EXTRA_ALLOW_MULTIPLE`), `image/*`, `.zip` 지원 유지.

## v5 기능 (그대로 유지)

- **IndexedDB 영구 저장** — 앱을 나갔다 와도 사진·썸네일·점수·구도·EXIF·메모가 기기에 남아요 (`목록 비우기` 를 눌렀을 때만 삭제)
- **초고속 대량 처리 (최대 1,000장)** — 3-레인 병렬 디코딩, 처리 속도·남은 시간(ETA) 표시
- **캐논 스타일 라이브뷰** — 피킹 컬러(빨강/노랑/파랑), 지브라 패턴(하이라이트 경고), RGB+휘도 히스토그램
- **구도 30가지 분석 + 크롭 사각형** — 황금비·황금나선·3분할·대칭·리딩라인·헤드룸 등
- **EXIF 프레임 · 급별 ZIP 앨범** — 화이트/블랙/폴라로이드 프레임 PNG, `S급_앨범.zip` 폴더 묶기
- **스튜디오** — 장노출 스태킹 · 파노라마 · 2.5D 릴리프(OBJ)
- **인스타 탭 (내가 가져온 사진)** — 인스타그램 공식 내보내기 `.zip` 을 읽어 게시물/보관 스토리 사진을 v5 엔진(0~100)으로 평가
- **CSV · JSON · TXT 내보내기**

## APK 전용 기능 (Android WebView 래퍼)

- 앱 소스 전체를 `assets/` 에 **내장** → 설치 후 **오프라인에서도 즉시 실행**
- WebView 파일 선택기: **ACTION_GET_CONTENT + Chooser**, **삼성 갤러리 우선 옵션**, 다중 사진 선택(`EXTRA_ALLOW_MULTIPLE`), `image/*`, `.zip` 지원
- **폴더 통째로 불러오기** — `ACTION_OPEN_DOCUMENT_TREE` 로 폴더를 고르면 하위 폴더 사진까지 불러옴
- 다운로드(PNG·CSV·TXT·JSON·OBJ·ZIP)를 **`Download/PhotoSelector/`** 폴더에 실제 파일로 저장 + 토스트 안내
- 뒤로가기 버튼: 열린 시트/상세 닫기 → WebView 히스토리 → 앱 종료
- IndexedDB · DOM Storage · 파일/콘텐츠 접근 활성화

## 저장소 구조

```
├── index.html, styles.css      # 앱 UI
├── insta-seed.js               # @latioght 723장 분석 시드 (scores_summary.json 2026-12-30)
├── insta-analysis.js           # 723장 분석 렌더 · 성장 그래프 · 사진 기록 리스트
├── exif.js, zip.js, zip-write.js, idb.js, engine.js, studio.js (v11: 2D 파노라마 + EXIF 프레임 스튜디오), instagram.js, app.js
├── manifest.json, sw.js        # PWA (홈 화면에 추가 · 오프라인)
├── icons/                      # PWA 아이콘 (192/512/maskable/apple-touch)
├── android/                    # 순수 Gradle Android WebView 앱 (minSdk 24 · targetSdk 34)
│   ├── app/src/main/java/com/latioght/photoselector/MainActivity.java
│   └── app/src/main/assets/ps-android-shim.js   # blob 저장 · 폴더 선택 브리지
└── .github/workflows/
    ├── build-apk.yml           # assembleDebug → PhotoSelector-v8.apk → Artifact + Release
    └── deploy-pages.yml        # GitHub Pages (main) 자동 배포
```

## 빌드 방법

```bash
cd android
./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

빌드 시 Gradle `copyWebApp` 태스크가 저장소 루트의 웹 앱 파일(`index.html`, `*.js`, `*.css`, `manifest.json`, `icons/`)을
`android/app/build/generated/webappAssets/` 로 복사해 APK 에 넣습니다.

## 서버 DB(미니앱 state) 키

| 키 | 내용 |
|---|---|
| `ps:insta:seed:v6` | @latioght 723장 분석 시드 JSON (약 140 KB) |
| `ps:rec:<id>` | 사진별 평가 기록 (점수·등급·파트점수·보완점·픽/제외·메모·태그·폴더·촬영일·EXIF) |
| `ps:cfg:*` | 프리셋·가중치·셀렉 규칙·보기 설정 |
| `ps:item:<id>` | (v4 레거시) 이전 버전 평가 기록 — 기록 탭 '서버 DB에 저장된 내 기록'에 함께 표시 |

## 라이선스

개인 프로젝트 — 소스는 참고용으로 공개되어 있습니다.
