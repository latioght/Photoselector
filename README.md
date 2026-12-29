# 📸 포토 셀렉터 v5

갤럭시 앨범 사진을 한 번에 **셀렉 · 채점 · EXIF · 구도 30 · 캐논 피킹 · 스튜디오 · 인스타**까지 다루는 사진 셀렉 도구입니다.
모든 사진 분석과 저장은 **기기 안에서만** 이루어지며, 사진이 서버로 전송되지 않습니다.

## 바로 쓰기

| 방법 | 링크 | 설명 |
|---|---|---|
| 🌐 웹 (PWA) | https://latioght.github.io/photo-selector/ | 브라우저에서 바로 실행 · Chrome 메뉴 → **홈 화면에 추가**로 앱처럼 설치 · 오프라인 지원 |
| 📦 Android APK | [Releases → v5](https://github.com/latioght/photo-selector/releases/tag/v5) | `PhotoSelector-v5.apk` 다운로드 → 설치 (debug 서명, 갤럭시에 바로 설치 가능) |
| ⚙️ Actions 빌드 | [Actions](https://github.com/latioght/photo-selector/actions) | `Build Android APK` 실행 결과 Artifacts 에서도 받을 수 있음 |

> APK 는 처음 설치 시 "출처를 알 수 없는 앱 설치"를 허용해야 할 수 있습니다.

## v5 주요 기능

- **IndexedDB 영구 저장** — 앱을 나갔다 와도 사진·썸네일·점수·구도·EXIF·메모가 기기에 남아요 (`목록 비우기` 를 눌렀을 때만 삭제)
- **초고속 대량 처리 (최대 1,000장)** — 3-레인 병렬 디코딩, 처리 속도·남은 시간(ETA) 표시
- **캐논 스타일 라이브뷰** — 피킹 컬러(빨강/노랑/파랑), 지브라 패턴(하이라이트 경고), RGB+휘도 히스토그램
- **구도 30가지 분석 + 크롭 사각형** — 황금비·황금나선·3분할·대칭·리딩라인·헤드룸 등
- **EXIF 프레임 · 급별 ZIP 앨범** — 화이트/블랙/폴라로이드 프레임 PNG, `S급_앨범.zip` 폴더 묶기
- **스튜디오** — 장노출 스태킹 · 파노라마 · 2.5D 릴리프(OBJ)
- **인스타 탭** — 인스타그램 공식 내보내기 `.zip` 을 읽어 게시물/보관 스토리 사진 관리 (네트워크·로그인 없음)
- **CSV · JSON · TXT 내보내기**

## APK 전용 기능 (Android WebView 래퍼)

- 앱 소스 전체를 `assets/` 에 **내장** → 설치 후 **오프라인에서도 즉시 실행**
- WebView 파일 선택기: **다중 사진 선택(`EXTRA_ALLOW_MULTIPLE`)**, `image/*`, `.zip` 지원
- **폴더 통째로 불러오기** — `ACTION_OPEN_DOCUMENT_TREE` 로 폴더를 고르면 하위 폴더 사진까지 불러옴
- 다운로드(PNG·CSV·TXT·JSON·OBJ·ZIP)를 **`Download/PhotoSelector/`** 폴더에 실제 파일로 저장 + 토스트 안내
- 뒤로가기 버튼: 열린 시트/상세 닫기 → WebView 히스토리 → 앱 종료
- IndexedDB · DOM Storage · 파일/콘텐츠 접근 활성화

## 저장소 구조

```
├── index.html, styles.css      # 앱 UI
├── exif.js, zip.js, zip-write.js, idb.js, engine.js, studio.js, instagram.js, app.js
├── manifest.json, sw.js        # PWA (홈 화면에 추가 · 오프라인)
├── icons/                      # PWA 아이콘 (192/512/maskable/apple-touch)
├── android/                    # 순수 Gradle Android WebView 앱 (minSdk 24 · targetSdk 34)
│   ├── app/src/main/java/com/latioght/photoselector/MainActivity.java
│   └── app/src/main/assets/ps-android-shim.js   # blob 저장 · 폴더 선택 브리지
└── .github/workflows/
    ├── build-apk.yml           # assembleDebug → PhotoSelector-v5.apk → Artifact + Release
    └── deploy-pages.yml        # GitHub Pages (main) 자동 배포
```

## 빌드 방법

```bash
cd android
./gradlew assembleDebug
# → android/app/build/outputs/apk/debug/app-debug.apk
```

빌드 시 Gradle `copyWebApp` 태스크가 저장소 루트의 웹 앱 파일(`index.html`, `*.js`, `*.css`, `manifest.json`, `icons/`)을
`android/app/build/generated/webappAssets/` 로 복사해 APK 에 넣습니다. 웹 앱 파일을 고친 뒤 다시 빌드하면 APK 도 함께 갱신됩니다.

- 요구 사항: JDK 17, Android SDK (compileSdk 34). GitHub Actions(`ubuntu-latest`)에서는 자동으로 설치됩니다.
- CI: `main` 에 push 하면 `Build Android APK` 와 `Deploy GitHub Pages` 가 자동 실행됩니다.

## 개인정보

- 사진은 기기 밖으로 나가지 않습니다. 외부 서버 요청·분석·추적 코드가 없습니다.
- 웹 버전(GitHub Pages)은 정적 파일만 호스팅하며, 모든 데이터는 브라우저 IndexedDB 에 저장됩니다.
- APK 는 `https://photoselector.local/` 가상 출처로 내장 에셋만 서빙합니다(외부 네트워크 미사용).

## 라이선스

개인 프로젝트 — 소스는 참고용으로 공개되어 있습니다.
