/* PhotoI18n v1 (v12.1) — 앱 다국어 지원 (한국어 ko · English en · 中文 zh · Deutsch de · 日本語 ja)
 * - 설정 → 언어에서 고르면 즉시 주요 UI(탭 · 스튜디오 도구 · v12 허브 · 설정 · EXIF 프레임 커스터마이즈 라벨)를 바꾼다.
 * - [data-i18n="키"] 요소는 textContent, [data-i18n-ph="키"] 요소는 placeholder 를 사전 값으로 바꾼다.
 * - 선택 언어는 localStorage 'ps:lang:v1' 에 저장되고 다음 실행 때 그대로 유지된다.
 * - 사전에 없는 키/언어는 한국어 원문을 유지한다(빈 화면 방지). */
(function (root) {
  'use strict';

  var LS_LANG = 'ps:lang:v1';
  var LANGS = [
    { id: 'ko', name: '한국어', native: '한국어 (ko)' },
    { id: 'en', name: 'English', native: 'English (en)' },
    { id: 'zh', name: '中文', native: '中文 (zh)' },
    { id: 'de', name: 'Deutsch', native: 'Deutsch (de)' },
    { id: 'ja', name: '日本語', native: '日本語 (ja)' }
  ];

  /* 키 → [ko, en, zh, de, ja] */
  var DICT = {
    'tab.analyze': ['셀렉', 'Select', '选择', 'Auswahl', '選択'],
    'tab.studio': ['스튜디오', 'Studio', '工作室', 'Studio', 'スタジオ'],
    'tab.report': ['리포트', 'Report', '报告', 'Bericht', 'レポート'],
    'tab.insta': ['인스타', 'Insta', '社交', 'Insta', 'インスタ'],
    'tab.records': ['기록', 'Records', '记录', 'Verlauf', '記録'],

    'tool.stack': ['장노출 스택', 'Long Exposure', '长曝光堆栈', 'Langzeit', '長時間露光'],
    'tool.pano': ['파노라마', 'Panorama', '全景', 'Panorama', 'パノラマ'],
    'tool.relief': ['3D 릴리프', '3D Relief', '3D 浮雕', '3D-Relief', '3Dレリーフ'],
    'tool.exif': ['EXIF 프레임', 'EXIF Frame', 'EXIF 边框', 'EXIF-Rahmen', 'EXIFフレーム'],
    'tool.album': ['ZIP 앨범', 'ZIP Album', 'ZIP 相册', 'ZIP-Album', 'ZIPアルバム'],
    'tool.film': ['필름 롤', 'Film Rolls', '胶片卷', 'Filmrollen', 'フィルムロール'],
    'tool.astro': ['천체 플래너', 'Astro Planner', '天文规划', 'Astro-Planer', '天体プランナー'],
    'tool.loupe': ['비교 루페', 'Compare Loupe', '对比放大镜', 'Vergleichslupe', '比較ルーペ'],
    'tool.ig': ['인스타 3×3', 'Insta 3×3', '社交 3×3', 'Insta 3×3', 'インスタ 3×3'],
    'tool.xmp': ['XMP', 'XMP', 'XMP', 'XMP', 'XMP'],
    'tool.meter': ['노출계', 'Light Meter', '测光表', 'Belichtungsmesser', '露出計'],
    'tool.gear': ['장비', 'Gear', '设备', 'Ausrüstung', '機材'],
    'tool.gearstats': ['장비 통계', 'Gear Stats', '器材统计', 'Ausrüstungsstatistik', '機材統計'],
    'tool.map': ['여수 지도', 'Yeosu Map', '丽水地图', 'Yeosu-Karte', '麗水マップ'],
    'tool.golden': ['골든아워', 'Golden Hour', '黄金时刻', 'Goldene Stunde', 'ゴールデンアワー'],
    'tool.export': ['워터마크 내보내기', 'Watermark Export', '水印导出', 'Wasserzeichen-Export', 'ウォーターマーク書き出し'],
    'tool.gearlog': ['장비 로그', 'Gear Log', '器材日志', 'Ausrüstungsprotokoll', '機材ログ'],

    'tool.match': ['컬러 매칭', 'Color Match', '色彩匹配', 'Farbabgleich', 'カラーマッチ'],
    'tool.level': ['수평·크롭', 'Auto Level', '水平·裁剪', 'Nivellieren', '水平・トリム'],
    'tool.split': ['캐러셀 분할', 'Carousel Split', '轮播分割', 'Karussell-Teilen', 'カルーセル分割'],
    'tool.pack': ['시퀀스·콜라주', 'Sequence · Collage', '序列·拼图', 'Sequenz · Collage', 'シーケンス・コラージュ'],
    'tool.portfolio': ['포트폴리오 웹북', 'Portfolio Book', '作品集网页书', 'Portfolio-Buch', 'ポートフォリオ'],
    'tool.cr2': ['.CR2 RAW', '.CR2 RAW', '.CR2 RAW', '.CR2 RAW', '.CR2 RAW'],
    'tool.insights': ['습관·검색·백업', 'Insights · Search · Backup', '习惯·搜索·备份', 'Gewohnheit · Suche · Backup', '習慣・検索・バックアップ'],
    'group.shoot': ['촬영 도구', 'Shooting', '拍摄工具', 'Aufnahme', '撮影ツール'],
    'group.edit': ['편집·내보내기', 'Edit & Export', '编辑·导出', 'Bearbeiten · Export', '編集・書き出し'],
    'group.analyze': ['분석·관리', 'Analyze & Manage', '分析·管理', 'Analyse · Verwaltung', '分析・管理'],

    /* v14: 라이트룸 모바일 5탭 · 분석 하위 내비 */
    'tab.library': ['라이브러리', 'Library', '库', 'Bibliothek', 'ライブラリ'],
    'tab.edit': ['편집', 'Edit', '编辑', 'Bearbeiten', '編集'],
    'tab.tools': ['도구', 'Tools', '工具', 'Werkzeuge', 'ツール'],
    'tab.analysis': ['분석', 'Analyze', '分析', 'Analyse', '分析'],
    'tab.settings': ['설정', 'Settings', '设置', 'Einstellungen', '設定'],
    'sub.report': ['리포트', 'Report', '报告', 'Bericht', 'レポート'],
    'sub.insta': ['인스타 @latioght', 'Insta @latioght', '社交 @latioght', 'Insta @latioght', 'インスタ @latioght'],
    'sub.records': ['기록', 'Records', '记录', 'Verlauf', '記録'],

    'tool.lut': ['컬러 그레이딩 LUT', 'Color Grading LUT', '调色 LUT', 'Farb-LUT', 'カラーグレーディング LUT'],
    'tool.contact': ['밀착 인화지', 'Contact Sheet', '密排印相纸', 'Kontaktbogen', '密着焼きシート'],
    'tool.dof': ['DoF·화각·ND', 'DoF · FOV · ND', '景深·视角·ND', 'DoF · FOV · ND', '被写界深度・画角・ND'],
    'tool.print': ['인쇄·해상도', 'Print Check', '印刷·分辨率', 'Druck-Check', '印刷・解像度'],
    'tool.recap': ['연간 결산', 'Year Recap', '年度总结', 'Jahresrückblick', '年間まとめ'],
    'tool.dup': ['중복 정리', 'Duplicate Cleaner', '重复清理', 'Duplikat-Bereiniger', '重複整理'],
    'tool.event': ['행사 분류', 'Event Sort', '活动分类', 'Event-Sortierung', 'イベント分類'],

    'hub.title': ['v15 도구 · 장비 프로필', 'v15 Tools · Gear Profiles', 'v15 工具 · 设备配置', 'v15 Werkzeuge · Ausrüstung', 'v15 ツール・機材プロフィール'],
    'hub.lut': ['컬러 그레이딩 LUT', 'Color Grading LUT', '调色 LUT', 'Farb-LUT', 'カラーグレーディング LUT'],
    'hub.contact': ['밀착 인화지', 'Contact Sheet', '密排印相纸', 'Kontaktbogen', '密着焼きシート'],
    'hub.dof': ['DoF·화각·ND', 'DoF · FOV · ND', '景深·视角·ND', 'DoF · FOV · ND', '被写界深度・画角・ND'],
    'hub.print': ['인쇄·해상도', 'Print Check', '印刷·分辨率', 'Druck-Check', '印刷・解像度'],
    'hub.recap': ['연간 결산', 'Year Recap', '年度总结', 'Jahresrückblick', '年間まとめ'],
    'hub.dup': ['중복 정리', 'Duplicate Cleaner', '重复清理', 'Duplikat-Bereiniger', '重複整理'],
    'hub.event': ['행사 분류', 'Event Sort', '活动分类', 'Event-Sortierung', 'イベント分類'],
    'hub.meter': ['노출계', 'Light Meter', '测光表', 'Belichtungsmesser', '露出計'],
    'hub.astro': ['천체 플래너', 'Astro Planner', '天文规划', 'Astro-Planer', '天体プランナー'],
    'hub.loupe': ['비교 루페', 'Compare Loupe', '对比放大镜', 'Vergleichslupe', '比較ルーペ'],
    'hub.film': ['필름 롤', 'Film Rolls', '胶片卷', 'Filmrollen', 'フィルムロール'],
    'hub.ig': ['인스타 3×3', 'Insta 3×3', '社交 3×3', 'Insta 3×3', 'インスタ 3×3'],
    'hub.xmp': ['XMP 사이드카', 'XMP Sidecar', 'XMP 边车文件', 'XMP-Sidecar', 'XMPサイドカー'],
    'hub.gear': ['장비 프로필', 'Gear Profiles', '设备配置', 'Ausrüstungsprofile', '機材プロフィール'],
    'hub.gearstats': ['장비 통계', 'Gear Stats', '器材统计', 'Ausrüstungsstatistik', '機材統計'],
    'hub.map': ['여수 지도', 'Yeosu Map', '丽水地图', 'Yeosu-Karte', '麗水マップ'],
    'hub.golden': ['골든아워', 'Golden Hour', '黄金时刻', 'Goldene Stunde', 'ゴールデンアワー'],
    'hub.export': ['워터마크 내보내기', 'Watermark Export', '水印导出', 'Wasserzeichen-Export', 'ウォーターマーク書き出し'],
    'hub.gearlog': ['장비 로그', 'Gear Log', '器材日志', 'Ausrüstungsprotokoll', '機材ログ'],

    'panel.film.title': ['필름 스캔 롤 관리', 'Film Scan Rolls', '胶片扫描卷管理', 'Film-Scanrollen', 'フィルムスキャンロール'],
    'panel.astro.title': ['천체사진 · 별궤적 출사 플래너', 'Astro & Star Trail Planner', '天文 · 星轨拍摄计划', 'Astro- & Sternspuren-Planer', '天体・星の軌跡プランナー'],
    'panel.loupe.title': ['비교 루페 (2분할)', 'Compare Loupe (Split)', '对比放大镜（分屏）', 'Vergleichslupe (geteilt)', '比較ルーペ（分割）'],
    'panel.ig.title': ['인스타 피드 3×3 미리보기', 'Instagram 3×3 Preview', '社交动态 3×3 预览', 'Instagram 3×3-Vorschau', 'インスタ 3×3 プレビュー'],
    'panel.xmp.title': ['라이트룸 .xmp 사이드카 내보내기', 'Lightroom .xmp Sidecar Export', 'Lightroom .xmp 边车导出', 'Lightroom .xmp-Sidecar exportieren', 'Lightroom .xmp サイドカー書き出し'],
    'panel.meter.title': ['스마트폰 카메라 노출계', 'Phone Camera Light Meter', '手机摄像头测光表', 'Handy-Kamera-Belichtungsmesser', 'スマホカメラ露出計'],
    'panel.gear.title': ['장비 프로필', 'Gear Profiles', '设备配置', 'Ausrüstungsprofile', '機材プロフィール'],
    'panel.gearstats.title': ['렌즈·초점거리·장비 사용 통계', 'Lens, Focal Length & Gear Stats', '镜头·焦距·器材使用统计', 'Objektiv-, Brennweiten- & Ausrüstungsstatistik', 'レンズ・焦点距離・機材使用統計'],
    'panel.map.title': ['여수 출사 지도 · GPS 히트맵', 'Yeosu Photo Map · GPS Heatmap', '丽水拍摄地图 · GPS 热力图', 'Yeosu-Fotokarte · GPS-Heatmap', '麗水撮影マップ・GPSヒートマップ'],
    'panel.golden.title': ['노출 시뮬레이터 · 황금/블루아워 계산기', 'Exposure Simulator · Golden/Blue Hour', '曝光模拟器 · 黄金/蓝调时刻', 'Belichtungssimulator · Goldene/Blue Hour', '露出シミュレーター・ゴールデン/ブルーアワー'],
    'panel.export.title': ['워터마크·서명 배치 + 리사이즈 일괄 내보내기', 'Watermark & Batch Resize Export', '水印·署名 + 批量调整尺寸导出', 'Wasserzeichen & Stapel-Export', 'ウォーターマーク・一括リサイズ書き出し'],
    'panel.gearlog.title': ['셔터 카운트·장비 로그 & 출사 체크리스트', 'Shutter Count, Gear Log & Checklist', '快门数·器材日志 & 出行清单', 'Auslösungen, Ausrüstungsprotokoll & Checkliste', 'シャッター数・機材ログ & 撮影チェックリスト'],
    'hub.match': ['컬러 매칭', 'Color Match', '色彩匹配', 'Farbabgleich', 'カラーマッチ'],
    'hub.level': ['수평·크롭', 'Auto Level', '水平·裁剪', 'Nivellieren', '水平・トリム'],
    'hub.split': ['캐러셀 분할', 'Carousel Split', '轮播分割', 'Karussell-Teilen', 'カルーセル分割'],
    'hub.pack': ['시퀀스·콜라주', 'Sequence · Collage', '序列·拼图', 'Sequenz · Collage', 'シーケンス・コラージュ'],
    'hub.portfolio': ['포트폴리오 웹북', 'Portfolio Book', '作品集网页书', 'Portfolio-Buch', 'ポートフォリオ'],
    'hub.cr2': ['.CR2 RAW 뷰어', '.CR2 RAW Viewer', '.CR2 RAW 查看器', '.CR2 RAW-Viewer', '.CR2 RAW ビューア'],
    'hub.insights': ['습관·검색·백업', 'Insights · Search · Backup', '习惯·搜索·备份', 'Gewohnheit · Suche · Backup', '習慣・検索・バックアップ'],
    'panel.lut.title': ['컬러 그레이딩 · LUT 24종 + .cube', 'Color Grading · 24 LUTs + .cube', '调色 · 24 种 LUT + .cube', 'Farb-LUT · 24 + .cube', 'カラーグレーディング · LUT 24種 + .cube'],
    'panel.match.title': ['사진별 컬러 매칭 (Match Look)', 'Color Match (Match Look)', '照片色彩匹配', 'Farbabgleich (Match Look)', 'カラーマッチ (Match Look)'],
    'panel.level.title': ['수평 자동 교정 · 최대 내접 크롭', 'Auto Level & Crop', '自动水平校正·最大内接裁剪', 'Auto-Nivellieren & Zuschnitt', '水平自動補正・最大内接トリム'],
    'panel.split.title': ['인스타 캐러셀 자동 분할기 (파노라마 컷)', 'Instagram Carousel Splitter', 'Instagram 轮播自动分割', 'Instagram-Karussell-Teiler', 'Instagram カルーセル分割'],
    'panel.pack.title': ['캐러셀 시퀀서 · 콜라주 · 5색 팔레트 무드보드', 'Carousel Sequencer · Collage · Moodboard', '轮播排序·拼图·五色情绪板', 'Karussell · Collage · Moodboard', 'カルーセル・コラージュ・ムードボード'],
    'panel.portfolio.title': ['기간·요일·시간 지정 포트폴리오 PDF/웹북', 'Period Portfolio PDF / Web Book', '按期间·星期·时间作品集 PDF/网页书', 'Zeitraum-Portfolio PDF/Webbuch', '期間・曜日・時刻ポートフォリオ PDF'],
    'panel.cr2.title': ['캐논 .CR2 RAW 기본 헤더 / 내장 프리뷰 뷰어', 'Canon .CR2 RAW Preview Viewer', '佳能 .CR2 RAW 内嵌预览查看器', 'Canon .CR2 RAW-Vorschau-Viewer', 'キヤノン .CR2 RAW プレビュー'],
    'panel.insights.title': ['촬영 습관·슬럼프 대시보드 · 통합 검색 · 백업 매니페스트', 'Habit Dashboard · Unified Search · Backup Manifest', '拍摄习惯·搜索·备份清单', 'Gewohnheits-Dashboard · Suche · Backup', '撮影習慣・検索・バックアップ'],
    'panel.contact.title': ['필름 35mm 밀착 인화지 (Contact Sheet)', '35mm Contact Sheet', '35mm 密排印相纸', '35mm-Kontaktbogen', '35mm 密着焼きシート'],
    'panel.dof.title': ['피사계 심도 · 화각 · 과초점 · ND 계산기', 'DoF · FOV · Hyperfocal · ND Calculator', '景深·视角·超焦距·ND 计算器', 'DoF · FOV · ND-Rechner', '被写界深度・画角・ND 計算機'],
    'panel.print.title': ['인쇄·전시·액자 해상도 체크 (300dpi)', 'Print Resolution Check (300dpi)', '印刷·展览·相框分辨率检查 (300dpi)', 'Druckauflösung-Check (300dpi)', '印刷・展示・額装 解像度チェック (300dpi)'],
    'panel.recap.title': ['촬영일 달력 히트맵(잔디) · 연간 결산 카드', 'Shooting Calendar Heatmap & Year Recap', '拍摄日历热力图与年度总结', 'Kalender-Heatmap & Jahresrückblick', '撮影カレンダーヒートマップ・年間まとめ'],
    'panel.dup.title': ['유사·중복 사진 자동 정리', 'Similar & Duplicate Photo Cleaner', '相似·重复照片自动整理', 'Ähnliche & doppelte Fotos bereinigen', '類似・重複写真の自動整理'],
    'panel.event.title': ['방송부·행사 사진 일괄 분류', 'Event Photo Auto Sort', '活动照片批量分类', 'Event-Fotos automatisch sortieren', 'イベント写真の一括分類'],

    'settings.title': ['설정', 'Settings', '设置', 'Einstellungen', '設定'],
    'settings.lang': ['언어', 'Language', '语言', 'Sprache', '言語'],
    'settings.langLabel': ['앱 표시 언어', 'App language', '应用显示语言', 'App-Sprache', 'アプリの表示言語'],
    'settings.langHint': ['선택 즉시 주요 화면(탭 · 스튜디오 도구 · 설정 · EXIF 프레임 커스터마이즈 라벨)이 바뀌고 이 기기에 저장됩니다.',
      'Switches the main UI (tabs, studio tools, settings, EXIF frame customize labels) immediately and saves on this device.',
      '立即切换主要界面（标签、工作室工具、设置、EXIF 边框自定义标签）并保存在本机。',
      'Ändert sofort die wichtigsten Bereiche (Tabs, Studio-Werkzeuge, Einstellungen, EXIF-Rahmen-Labels) und speichert auf diesem Gerät.',
      '主要画面（タブ・スタジオツール・設定・EXIFフレームのカスタマイズラベル）がすぐ切り替わり、この端末に保存されます。'],

    'exif.tab.frame': ['프레임', 'Frame', '边框', 'Rahmen', 'フレーム'],
    'exif.tab.text': ['텍스트', 'Text', '文字', 'Text', 'テキスト'],
    'exif.tab.look': ['배경·비율', 'Look & Ratio', '背景·比例', 'Hintergrund · Format', '背景・比率'],
    'exif.tab.custom': ['커스터마이즈', 'Customize', '自定义', 'Anpassen', 'カスタマイズ'],

    'ex.bg': ['배경색', 'Background color', '背景颜色', 'Hintergrundfarbe', '背景色'],
    'ex.tcolor': ['글자색', 'Text color', '文字颜色', 'Textfarbe', '文字色'],
    'ex.padInside': ['내부 여백 포함 (여백 안에 사진과 글자를 배치)', 'Include inner padding (place photo and text inside)', '包含内边距（在边距内排布照片与文字）', 'Innenabstand einschließen (Foto und Text innerhalb)', '内側の余白を含める（余白内に写真と文字を配置）'],
    'ex.padTop': ['상단 여백 (px)', 'Top padding (px)', '上边距 (px)', 'Oberer Abstand (px)', '上余白 (px)'],
    'ex.padBottom': ['하단 여백 (px)', 'Bottom padding (px)', '下边距 (px)', 'Unterer Abstand (px)', '下余白 (px)'],
    'ex.padLeft': ['좌측 여백 (px)', 'Left padding (px)', '左边距 (px)', 'Linker Abstand (px)', '左余白 (px)'],
    'ex.padRight': ['우측 여백 (px)', 'Right padding (px)', '右边距 (px)', 'Rechter Abstand (px)', '右余白 (px)'],
    'ex.alpha': ['투명도', 'Opacity', '透明度', 'Deckkraft', '不透明度'],
    'ex.fsize': ['글자 크기', 'Font size', '字体大小', 'Schriftgröße', '文字サイズ'],
    'ex.align': ['정렬', 'Alignment', '对齐', 'Ausrichtung', '配置'],
    'ex.style': ['글꼴 스타일', 'Font style', '字体样式', 'Schriftstil', 'フォントスタイル'],
    'ex.weight': ['글자 굵기', 'Font weight', '字体粗细', 'Schriftstärke', '文字の太さ'],
    'ex.family': ['글꼴', 'Font family', '字体', 'Schriftart', 'フォント'],
    'ex.divider': ['구분선', 'Divider', '分隔符', 'Trennzeichen', '区切り文字'],
    'ex.topLabel': ['상단 라벨', 'Top label', '顶部标签', 'Oberes Label', '上部ラベル'],
    'ex.tpl1': ['1줄 서식', 'Line 1 template', '第 1 行格式', 'Zeile-1-Vorlage', '1行目フォーマット'],
    'ex.tpl2': ['2줄 서식', 'Line 2 template', '第 2 行格式', 'Zeile-2-Vorlage', '2行目フォーマット'],

    'ex.opt.left': ['왼쪽', 'Left', '左', 'Links', '左'],
    'ex.opt.center': ['가운데', 'Center', '居中', 'Mitte', '中央'],
    'ex.opt.right': ['오른쪽', 'Right', '右', 'Rechts', '右'],
    'ex.opt.normal': ['보통', 'Normal', '常规', 'Normal', '標準'],
    'ex.opt.italic': ['기울임', 'Italic', '斜体', 'Kursiv', '斜体'],
    'ex.opt.w300': ['얇게', 'Thin', '细', 'Dünn', '細め'],
    'ex.opt.w400': ['보통', 'Regular', '常规', 'Normal', '標準'],
    'ex.opt.w500': ['중간', 'Medium', '中等', 'Mittel', 'やや細め'],
    'ex.opt.w600': ['약간 굵게', 'Semi Bold', '半粗', 'Halbfett', 'やや太め'],
    'ex.opt.w700': ['굵게', 'Bold', '粗体', 'Fett', '太字'],
    'ex.opt.w800': ['아주 굵게', 'Extra Bold', '特粗', 'Extrafett', '極太'],
    'ex.opt.sans': ['고딕 (Inter)', 'Sans (Inter)', '黑体 (Inter)', 'Serifenlos (Inter)', 'ゴシック (Inter)'],
    'ex.opt.serif': ['명조 (Serif)', 'Serif', '衬线 (Serif)', 'Serif', '明朝 (Serif)'],
    'ex.opt.tabular': ['숫자 고정폭 (Inter)', 'Tabular numerals (Inter)', '等宽数字 (Inter)', 'Tabellenziffern (Inter)', '等幅数字 (Inter)']
  };

  /* 기존 index.html 요소(속성 없이 문장만 있는 곳)를 키에 연결하는 선택자 표 */
  var SELECTORS = {
    '#tabAnalyze span:not(.tab-count)': 'tab.library',
    '#tabEditor span:not(.tab-count)': 'tab.edit',
    '#tabStudio span': 'tab.tools',
    '#tabReport span': 'tab.analysis',
    '#tabSettings span': 'tab.settings',
    '#tabInsta span:not(.tab-count)': 'tab.insta',
    '#tabRecords span:not(.tab-count)': 'tab.records',
    '#lrSubnav [data-subtab="report"]': 'sub.report',
    '#lrSubnav [data-subtab="insta"]': 'sub.insta',
    '#lrSubnav [data-subtab="records"]': 'sub.records',
    '#viewSettings .lr-head h2': 'settings.title',
    '#v12Hub h2': 'hub.title'
  };
  /* 스튜디오 seg 버튼(24개) — data-tool 로 키 매핑 */
  var TOOL_KEYS = { stack: 'tool.stack', pano: 'tool.pano', relief: 'tool.relief', exif: 'tool.exif', album: 'tool.album', film: 'tool.film', astro: 'tool.astro', loupe: 'tool.loupe', ig: 'tool.ig', xmp: 'tool.xmp', meter: 'tool.meter', gear: 'tool.gear', gearstats: 'tool.gearstats', map: 'tool.map', golden: 'tool.golden', export: 'tool.export', gearlog: 'tool.gearlog', lut: 'tool.lut', contact: 'tool.contact', dof: 'tool.dof', print: 'tool.print', recap: 'tool.recap', dup: 'tool.dup', event: 'tool.event', match: 'tool.match', level: 'tool.level', split: 'tool.split', pack: 'tool.pack', portfolio: 'tool.portfolio', cr2: 'tool.cr2', insights: 'tool.insights' };
  var HUB_KEYS = { meter: 'hub.meter', astro: 'hub.astro', loupe: 'hub.loupe', film: 'hub.film', ig: 'hub.ig', xmp: 'hub.xmp', gear: 'hub.gear', gearstats: 'hub.gearstats', map: 'hub.map', golden: 'hub.golden', export: 'hub.export', gearlog: 'hub.gearlog', lut: 'hub.lut', contact: 'hub.contact', dof: 'hub.dof', print: 'hub.print', recap: 'hub.recap', dup: 'hub.dup', event: 'hub.event', match: 'hub.match', level: 'hub.level', split: 'hub.split', pack: 'hub.pack', portfolio: 'hub.portfolio', cr2: 'hub.cr2', insights: 'hub.insights' };
  var PANEL_TITLES = {
    stPanelFilm: 'panel.film.title', stPanelAstro: 'panel.astro.title', stPanelLoupe: 'panel.loupe.title',
    stPanelIg: 'panel.ig.title', stPanelXmp: 'panel.xmp.title', stPanelMeter: 'panel.meter.title', stPanelGear: 'panel.gear.title',
    stPanelGearStats: 'panel.gearstats.title', stPanelMap: 'panel.map.title', stPanelGolden: 'panel.golden.title',
    stPanelExport: 'panel.export.title', stPanelGearLog: 'panel.gearlog.title',
    stPanelLut: 'panel.lut.title', stPanelContact: 'panel.contact.title', stPanelDof: 'panel.dof.title',
    stPanelPrint: 'panel.print.title', stPanelRecap: 'panel.recap.title', stPanelDup: 'panel.dup.title', stPanelEvent: 'panel.event.title',
    stPanelMatch: 'panel.match.title', stPanelLevel: 'panel.level.title', stPanelSplit: 'panel.split.title',
    stPanelPack: 'panel.pack.title', stPanelPortfolio: 'panel.portfolio.title', stPanelCr2: 'panel.cr2.title', stPanelInsights: 'panel.insights.title'
  };

  var state = { lang: 'ko', inited: false };

  function $(id) { return document.getElementById(id); }

  function t(key) {
    var row = DICT[key];
    if (!row) return '';
    var idx = { ko: 0, en: 1, zh: 2, de: 3, ja: 4 }[state.lang];
    if (idx == null) idx = 0;
    return row[idx] != null ? row[idx] : row[0];
  }

  function apply() {
    // 1) data-i18n / data-i18n-ph 속성
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (el) {
      var key = el.getAttribute('data-i18n');
      var val = t(key);
      if (val) el.textContent = val;
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-ph]'), function (el) {
      var val = t(el.getAttribute('data-i18n-ph'));
      if (val) el.setAttribute('placeholder', val);
    });
    // 2) 선택자 표
    Object.keys(SELECTORS).forEach(function (sel) {
      Array.prototype.forEach.call(document.querySelectorAll(sel), function (el) {
        var val = t(SELECTORS[sel]);
        if (val) el.textContent = val;
      });
    });
    // 3) 스튜디오 도구 seg 버튼
    Array.prototype.forEach.call(document.querySelectorAll('.studio-seg .seg-btn[data-tool]'), function (b) {
      var key = TOOL_KEYS[b.getAttribute('data-tool')];
      if (key && t(key)) b.textContent = t(key);
    });
    // 4) v12+ 홈 허브 버튼
    Array.prototype.forEach.call(document.querySelectorAll('#v12Hub [data-v12-tool]'), function (btn) {
      var key = HUB_KEYS[btn.getAttribute('data-v12-tool')];
      var b = btn.querySelector('b');
      if (key && b && t(key)) b.textContent = t(key);
    });
    // 5) v12 패널 제목
    Object.keys(PANEL_TITLES).forEach(function (id) {
      var h = document.querySelector('#' + id + ' .tool-head h2');
      if (h && t(PANEL_TITLES[id])) h.textContent = t(PANEL_TITLES[id]);
    });
    // 6) 커스터마이즈 select 옵션 (한글 라벨 → 선택 언어)
    var optMap = {
      exTextAlign: { left: 'ex.opt.left', center: 'ex.opt.center', right: 'ex.opt.right' },
      exFontStyle: { normal: 'ex.opt.normal', italic: 'ex.opt.italic' },
      exFontWeight: { 300: 'ex.opt.w300', 400: 'ex.opt.w400', 500: 'ex.opt.w500', 600: 'ex.opt.w600', 700: 'ex.opt.w700', 800: 'ex.opt.w800' },
      exFontFamily: { sans: 'ex.opt.sans', serif: 'ex.opt.serif', tabular: 'ex.opt.tabular' }
    };
    Object.keys(optMap).forEach(function (id) {
      var sel = $(id);
      if (!sel) return;
      Array.prototype.forEach.call(sel.options, function (op) {
        var k = optMap[id][op.value];
        if (k && t(k)) op.textContent = t(k);
      });
    });
    // 현재 언어 표시
    var now = $('langNow');
    if (now) {
      var cur = LANGS.filter(function (l) { return l.id === state.lang; })[0] || LANGS[0];
      now.textContent = cur.native;
    }
    var sel = $('langSelect');
    if (sel && sel.value !== state.lang) sel.value = state.lang;
    try { root.dispatchEvent(new CustomEvent('ps-lang-changed', { detail: { lang: state.lang } })); } catch (e) {}
  }

  function setLang(code) {
    var ok = LANGS.some(function (l) { return l.id === code; });
    if (!ok) code = 'ko';
    state.lang = code;
    try { root.localStorage.setItem(LS_LANG, code); } catch (e) {}
    apply();
    try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast((LANGS.filter(function (l) { return l.id === code; })[0] || {}).native + ' — language changed'); } catch (e2) {}
    return code;
  }

  function getLang() { return state.lang; }

  function init() {
    if (state.inited) return;
    state.inited = true;
    var saved = '';
    try { saved = root.localStorage.getItem(LS_LANG) || ''; } catch (e) {}
    state.lang = LANGS.some(function (l) { return l.id === saved; }) ? saved : 'ko';
    var sel = $('langSelect');
    if (sel) {
      sel.innerHTML = LANGS.map(function (l) { return '<option value="' + l.id + '">' + l.native + '</option>'; }).join('');
      sel.value = state.lang;
      sel.addEventListener('change', function () { setLang(sel.value); });
    }
    apply();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  root.PSI18n = {
    LANGS: LANGS, DICT: DICT,
    t: t, getLang: getLang, setLang: setLang, apply: apply
  };
})(window);
