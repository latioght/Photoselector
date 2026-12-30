/* PhotoExifFrame v2 (v13) — Exif Frame 테마 22종 + 커스터마이즈 + 토큰 치환 + 레이아웃 계측 엔진
 * - 테마(22): v12.1 16종(No frame · Just frame · Simple · Strap · One line · Two line · Shot on one line ·
 *   Shot on two line · Film · Monitor · Lightroom · Custom One Line · Custom Two Line · Poster · Tip · Cinema Scope)
 *   + v13 6종(Polaroid · 35mm Sprocket · Gallery Mat · Magazine · Split Dual · Minimal Blur)
 * - 커스터마이즈(전 테마 공통 반영): 배경색 · 내부 여백 · 상/하/좌/우 여백 · 글자색/투명도/정렬 · 글꼴 스타일/굵기/크기/종류 ·
 *   상단 라벨 · 구분선 · 1줄/2줄 서식({MAKER}{BODY}{LENS}{ISO}{MM}{F}{SEC}{DATE}{GPS} 등 토큰)
 * - 긴 렌즈명·필름명도 잘리지 않도록 모든 글자 줄은 setTextFit 으로 가용 폭에 맞춰 자동 축소한다.
 * - 렌더마다 마지막 줄 배치를 lastRender 에 기록 → QA(잘림 · 겹침 · 캔버스 이탈) 자동 점검에 쓴다.
 * - 로고: logos/*.svg 13종(HASSELBLAD 포함) 로드, generic 만 인라인 벡터 폴백. */
(function (root) {
  'use strict';

  var S = root.PSSafe;
  var LOGO_DIR = 'logos/';
  var REF_W = 1000;                      // 여백·글자 크기 기준 폭(px). 실제 폭 PW 와의 비율로 환산한다.

  /* 브랜드 메타 — 스튜디오 BRANDS 키와 1:1. file 은 logos/<file>.svg, tint 면 단색 로고를 브랜드 색으로 입힌다. */
  var BRANDS = {
    canon: { name: 'Canon', color: '#BF1920', file: 'canon', tint: false },
    sony: { name: 'SONY', color: '#1A1A1A', file: 'sony', tint: true },
    nikon: { name: 'Nikon', color: '#1A1A1A', file: 'nikon', tint: true },
    fujifilm: { name: 'FUJIFILM', color: '#E60012', file: 'fujifilm', tint: true },
    leica: { name: 'Leica', color: '#E20613', file: 'leica', tint: true },
    lumix: { name: 'LUMIX', color: '#0055A4', file: 'panasonic', tint: true },
    olympus: { name: 'OLYMPUS', color: '#1A1A1A', file: 'olympus', tint: false },
    ricoh: { name: 'RICOH', color: '#D7063B', file: 'ricoh', tint: false },
    pentax: { name: 'PENTAX', color: '#EF120A', file: 'pentax', tint: false },
    hasselblad: { name: 'HASSELBLAD', color: '#1A1A1A', file: 'hasselblad', tint: false },
    apple: { name: 'Apple', color: '#1A1A1A', file: 'apple', tint: true },
    samsung: { name: 'SAMSUNG', color: '#1428A0', file: 'samsung', tint: true },
    xiaomi: { name: 'Xiaomi', color: '#FF6900', file: 'xiaomi', tint: true },
    generic: { name: '', color: '#1A1A1A', file: null, tint: false }
  };

  /* 테마 목록(표시 순서) — Exif Frame 16종 + v13 6종 */
  var TEMPLATES = [
    { id: 'x_none', name: 'No frame', sub: '프레임 없음' },
    { id: 'x_just', name: 'Just frame', sub: '얇은 균등 순백 테두리' },
    { id: 'x_simple', name: 'Simple', sub: '테두리 + 하단 중앙 2줄' },
    { id: 'x_strap', name: 'Strap', sub: '기본 추천 · 풀블리드 + 하단 바' },
    { id: 'x_oneline', name: 'One line', sub: '하단 중앙 1줄' },
    { id: 'x_twoline', name: 'Two line', sub: '하단 중앙 2줄' },
    { id: 'x_shotone', name: 'Shot on one line', sub: 'shot on Canon EOS 80D' },
    { id: 'x_shottwo', name: 'Shot on two line', sub: '좌하단 Shot on + 2줄' },
    { id: 'x_film', name: 'Film', sub: '사진 내 좌하단 앰버 스탬프' },
    { id: 'x_monitor', name: 'Monitor', sub: '얇은 다크 프레임 1줄' },
    { id: 'x_lightroom', name: 'Lightroom', sub: '흰 바 + 장비·세팅' },
    { id: 'x_custom1', name: 'Custom One Line', sub: '1줄 서식 자유 편집' },
    { id: 'x_custom2', name: 'Custom Two Line', sub: '2줄 서식 자유 편집' },
    { id: 'x_poster', name: 'Poster', sub: '상단 날짜+제목 · 하단 장소' },
    { id: 'x_tip', name: 'Tip', sub: '하단 팁 라벨 1줄' },
    { id: 'x_cinema', name: 'Cinema Scope', sub: '2.39:1 레터박스' },
    { id: 'x_polaroid', name: 'Polaroid', sub: '하단 두꺼운 여백 + 필기 캡션' },
    { id: 'x_sprocket', name: '35mm Sprocket', sub: '필름 천공 · 프레임 번호' },
    { id: 'x_gallerymat', name: 'Gallery Mat', sub: '미술관 두꺼운 매트 + 작품명' },
    { id: 'x_magazine', name: 'Magazine', sub: '화이트 에디토리얼 + 우측 메타' },
    { id: 'x_splitdual', name: 'Split Dual', sub: '좌/우 2컷 비교 프레임' },
    { id: 'x_minimalblur', name: 'Minimal Blur', sub: '배경 블러 + 라운드 사진' }
  ];
  var TEMPLATE_IDS = {};
  TEMPLATES.forEach(function (t) { TEMPLATE_IDS[t.id] = true; });

  /* 테마별 기본값. 여백 수치는 1000px 폭 기준 px — 렌더 시 PW/1000 배율을 곱한다.
   * barPct 는 사진 높이(PH) 대비 하단 바 비율. (0.06~0.07 로 얇게) */
  var DEFAULTS = {
    x_none: { bgColor: '#000000', padInside: true, padTop: 0, padBottom: 0, padLeft: 0, padRight: 0, textColor: '#FFFFFF', textAlpha: 1, textAlign: 'center', fontStyle: 'normal', fontWeight: 600, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: '', t2: '' },
    x_just: { bgColor: '#FFFFFF', padInside: true, padTop: 10, padBottom: 10, padLeft: 10, padRight: 10, textColor: '#111111', textAlpha: 1, textAlign: 'center', fontStyle: 'normal', fontWeight: 600, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: '', t2: '' },
    x_simple: { bgColor: '#FFFFFF', padInside: true, padTop: 10, padBottom: 88, padLeft: 10, padRight: 10, textColor: '#111111', textAlpha: 1, textAlign: 'center', fontStyle: 'normal', fontWeight: 800, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: '{MAKER} {BODY}', t2: '{LENS} {DIVIDER} {DATE}' },
    x_strap: { bgColor: '#FFFFFF', padInside: true, padTop: 0, padBottom: 0, padLeft: 0, padRight: 0, barPct: 0.068, textColor: '#111111', textAlpha: 1, textAlign: 'left', fontStyle: 'normal', fontWeight: 800, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: '{MAKER} {BODY}', t2: '{LENS}' },
    x_oneline: { bgColor: '#FFFFFF', padInside: true, padTop: 10, padBottom: 66, padLeft: 10, padRight: 10, textColor: '#111111', textAlpha: 1, textAlign: 'center', fontStyle: 'normal', fontWeight: 600, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: '{MAKER} {DIVIDER} {BODY} {DIVIDER} {LENS}', t2: '' },
    x_twoline: { bgColor: '#FFFFFF', padInside: true, padTop: 10, padBottom: 84, padLeft: 10, padRight: 10, textColor: '#111111', textAlpha: 1, textAlign: 'center', fontStyle: 'normal', fontWeight: 700, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: '{MAKER} {BODY}', t2: '{LENS} {DIVIDER} {MM} {DIVIDER} {F} {DIVIDER} {SEC} {DIVIDER} ISO {ISO}' },
    x_shotone: { bgColor: '#FFFFFF', padInside: true, padTop: 10, padBottom: 64, padLeft: 10, padRight: 10, textColor: '#111111', textAlpha: 1, textAlign: 'center', fontStyle: 'normal', fontWeight: 700, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: 'shot on {MAKER} {BODY}', t2: '' },
    x_shottwo: { bgColor: '#FFFFFF', padInside: true, padTop: 0, padBottom: 0, padLeft: 0, padRight: 0, barPct: 0.058, textColor: '#111111', textAlpha: 1, textAlign: 'left', fontStyle: 'normal', fontWeight: 800, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: 'Shot on {MAKER} {BODY}', t2: '{LENS}' },
    x_film: { bgColor: '#000000', padInside: true, padTop: 0, padBottom: 0, padLeft: 0, padRight: 0, textColor: '#FF9A2E', textAlpha: 1, textAlign: 'left', fontStyle: 'normal', fontWeight: 700, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '/', t1: '{DATE_SLASH}', t2: '{MAKER} {BODY}' },
    x_monitor: { bgColor: '#0B0B0C', padInside: true, padTop: 6, padBottom: 0, padLeft: 6, padRight: 6, barPct: 0.055, textColor: '#DCDCDC', textAlpha: 0.95, textAlign: 'left', fontStyle: 'normal', fontWeight: 600, fontSize: 0.95, fontFamily: 'sans', topLabel: '', divider: '·', t1: '{MAKER} {BODY}', t2: '{DATE}' },
    x_lightroom: { bgColor: '#FFFFFF', padInside: true, padTop: 10, padBottom: 88, padLeft: 10, padRight: 10, textColor: '#1A1A1A', textAlpha: 1, textAlign: 'left', fontStyle: 'normal', fontWeight: 800, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: '{MAKER} {BODY}', t2: '{LENS} {DIVIDER} {MM} {DIVIDER} {F} {DIVIDER} {SEC} {DIVIDER} ISO {ISO}' },
    x_custom1: { bgColor: '#FFFFFF', padInside: true, padTop: 10, padBottom: 64, padLeft: 10, padRight: 10, textColor: '#111111', textAlpha: 1, textAlign: 'center', fontStyle: 'normal', fontWeight: 600, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: '{MAKER} {BODY} {DIVIDER} {LENS}', t2: '' },
    x_custom2: { bgColor: '#FFFFFF', padInside: true, padTop: 10, padBottom: 84, padLeft: 10, padRight: 10, textColor: '#111111', textAlpha: 1, textAlign: 'center', fontStyle: 'normal', fontWeight: 700, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: '{MAKER} {BODY}', t2: '{LENS} {DIVIDER} {MM} {DIVIDER} {F} {DIVIDER} {SEC} {DIVIDER} ISO {ISO}' },
    x_poster: { bgColor: '#000000', padInside: true, padTop: 0, padBottom: 0, padLeft: 0, padRight: 0, textColor: '#FFFFFF', textAlpha: 0.94, textAlign: 'left', fontStyle: 'normal', fontWeight: 800, fontSize: 1, fontFamily: 'sans', topLabel: '여수 밤바다', divider: '·', t1: '{DATE_SLASH}', t2: '{GPS}' },
    x_tip: { bgColor: '#FFFFFF', padInside: true, padTop: 10, padBottom: 64, padLeft: 10, padRight: 10, textColor: '#111111', textAlpha: 1, textAlign: 'center', fontStyle: 'normal', fontWeight: 600, fontSize: 1, fontFamily: 'sans', topLabel: 'TIP', divider: '·', t1: '{TOP_LABEL} {DIVIDER} {MAKER} {BODY}', t2: '' },
    x_cinema: { bgColor: '#000000', padInside: true, padTop: 0, padBottom: 0, padLeft: 0, padRight: 0, textColor: '#FFFFFF', textAlpha: 0.9, textAlign: 'center', fontStyle: 'normal', fontWeight: 500, fontSize: 0.85, fontFamily: 'sans', topLabel: '', divider: '·', t1: '', t2: '', ratio: 2.39 },
    /* v13 신규 6종 */
    x_polaroid: { bgColor: '#F7F5EF', padInside: true, padTop: 46, padBottom: 220, padLeft: 46, padRight: 46, textColor: '#24324A', textAlpha: 1, textAlign: 'center', fontStyle: 'italic', fontWeight: 600, fontSize: 1.15, fontFamily: 'serif', topLabel: '', divider: '·', t1: '{CAPTION}', t2: '{DATE_SLASH}' },
    x_sprocket: { bgColor: '#0C0C0D', padInside: true, padTop: 86, padBottom: 86, padLeft: 0, padRight: 0, textColor: '#E9E7E2', textAlpha: 1, textAlign: 'left', fontStyle: 'normal', fontWeight: 600, fontSize: 0.82, fontFamily: 'sans', topLabel: '12A', divider: '·', t1: '{LENS}', t2: '{CAMERA}' },
    x_gallerymat: { bgColor: '#F6F5F1', padInside: true, padTop: 86, padBottom: 196, padLeft: 86, padRight: 86, textColor: '#1A1A1A', textAlpha: 1, textAlign: 'center', fontStyle: 'italic', fontWeight: 600, fontSize: 1.05, fontFamily: 'serif', topLabel: '', divider: '·', t1: '{TITLE}', t2: '{CAMERA} {DIVIDER} {LENS}' },
    x_magazine: { bgColor: '#FFFFFF', padInside: true, padTop: 78, padBottom: 128, padLeft: 64, padRight: 64, textColor: '#111111', textAlpha: 1, textAlign: 'left', fontStyle: 'normal', fontWeight: 800, fontSize: 1, fontFamily: 'serif', topLabel: 'PHOTOGRAPHY', divider: '·', t1: '{CAMERA}', t2: '{LENS} {DIVIDER} {MM} {DIVIDER} {F} {DIVIDER} {SEC} {DIVIDER} ISO {ISO}' },
    x_splitdual: { bgColor: '#FFFFFF', padInside: true, padTop: 30, padBottom: 24, padLeft: 28, padRight: 28, gap: 14, textColor: '#111111', textAlpha: 1, textAlign: 'center', fontStyle: 'normal', fontWeight: 800, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: '{MAKER} {BODY}', t2: '{LENS} {DIVIDER} {MM} {DIVIDER} {F} {DIVIDER} {SEC}' },
    x_minimalblur: { bgColor: '#101012', padInside: true, padTop: 0, padBottom: 0, padLeft: 0, padRight: 0, textColor: '#FFFFFF', textAlpha: 0.94, textAlign: 'center', fontStyle: 'normal', fontWeight: 600, fontSize: 0.86, fontFamily: 'sans', topLabel: '', divider: '·', t1: '{MAKER} {BODY}', t2: '{LENS} {DIVIDER} {MM} {DIVIDER} {F} {DIVIDER} {SEC}' }
  };
  var TEXT_FIELDS = ['bgColor', 'padInside', 'padTop', 'padBottom', 'padLeft', 'padRight', 'textColor', 'textAlpha', 'textAlign', 'fontStyle', 'fontWeight', 'fontSize', 'fontFamily', 'topLabel', 'divider', 't1', 't2', 'barPct'];
  var FREE_TEXT_FIELDS = ['topLabel', 't1', 't2', 'divider'];   // 빈 문자열로 지우는 것을 허용하는 필드

  var RATIOS = { orig: 0, '4:5': 4 / 5, '1:1': 1, '16:9': 16 / 9, '3:4': 3 / 4 };
  var FONT_FAMILIES = {
    sans: '"Inter", "Noto Sans KR", "Pretendard", system-ui, sans-serif',
    serif: 'Georgia, "Times New Roman", "Noto Serif KR", serif',
    tabular: '"Inter", "Noto Sans KR", system-ui, sans-serif'
  };
  var FONT_LABELS = { 300: '얇게', 400: '보통', 500: '중간', 600: '약간 굵게', 700: '굵게', 800: '아주 굵게' };
  /* 커스터마이즈 안내에 노출하는 토큰 목록 */
  var TOKENS = ['MAKER', 'BODY', 'CAMERA', 'LENS', 'ISO', 'MM', 'F', 'SEC', 'DATE', 'DATE_SLASH', 'DIVIDER', 'TOP_LABEL', 'TITLE', 'CAPTION', 'GPS'];

  var logos = {};        // file key → { img, state: 'loading'|'file'|'error' }
  var logoListeners = [];
  var lastRender = { template: '', w: 0, h: 0, lines: [] };
  var curLines = [];

  function has(id) { return !!TEMPLATE_IDS[id]; }
  function templateName(id) {
    for (var i = 0; i < TEMPLATES.length; i++) if (TEMPLATES[i].id === id) return TEMPLATES[i].name;
    return '';
  }
  function defaultsFor(id) {
    var d = DEFAULTS[id] || DEFAULTS.x_just;
    var o = {};
    TEXT_FIELDS.forEach(function (k) { if (d[k] !== undefined) o[k] = d[k]; });
    return o;
  }

  /* ---------- 로고 프리로드 (실패 시 인라인 텍스트 폴백) ---------- */

  function preloadLogos() {
    Object.keys(BRANDS).forEach(function (key) {
      var b = BRANDS[key];
      if (!b.file || logos[b.file]) return;
      var entry = { img: new Image(), state: 'loading' };
      logos[b.file] = entry;
      entry.img.onload = function () { entry.state = 'file'; notifyLogos(); };
      entry.img.onerror = function () { entry.state = 'error'; notifyLogos(); };
      entry.img.src = LOGO_DIR + b.file + '.svg';
    });
  }
  function notifyLogos() { logoListeners.forEach(function (fn) { try { fn(); } catch (e) {} }); }
  function onLogosReady(fn) { logoListeners.push(fn); }

  function fileLogoInfo(brandKey) {
    var b = BRANDS[brandKey] || BRANDS.generic;
    var entry = b.file ? logos[b.file] : null;
    if (entry && entry.state === 'file' && entry.img && entry.img.naturalWidth) {
      return { entry: entry, aspect: entry.img.naturalWidth / (entry.img.naturalHeight || 1), tint: b.tint, color: b.color };
    }
    return null;
  }

  /* 로고를 h 높이에 맞춰 (x,y) 기준으로 그린다. align: left|center|right. 반환: 실제 그린 폭 */
  function drawLogo(ctx, brandKey, x, y, h, align, maxW) {
    var b = BRANDS[brandKey] || BRANDS.generic;
    var info = fileLogoInfo(brandKey);
    if (info) {
      var dw = h * info.aspect, dh = h;
      if (maxW && dw > maxW) { dw = maxW; dh = dw / info.aspect; }
      var dx = align === 'center' ? x - dw / 2 : (align === 'right' ? x - dw : x);
      var dy = y + (h - dh) / 2;
      if (info.tint) {
        // 단색 SVG(Simple Icons)는 오프스크린에 그린 뒤 브랜드 색으로 채운다
        var oc = document.createElement('canvas');
        oc.width = Math.max(2, Math.ceil(dw)); oc.height = Math.max(2, Math.ceil(dh));
        var octx = oc.getContext('2d');
        octx.drawImage(info.entry.img, 0, 0, oc.width, oc.height);
        octx.globalCompositeOperation = 'source-in';
        octx.fillStyle = info.color;
        octx.fillRect(0, 0, oc.width, oc.height);
        ctx.drawImage(oc, dx, dy);
      } else {
        ctx.drawImage(info.entry.img, dx, dy, dw, dh);
      }
      return dw;
    }
    return drawInlineBrand(ctx, brandKey, x, y, h, align);
  }

  /* 파일 로고 폭 미리 계산 (가운데/오른쪽 정렬 블록 배치용) */
  function logoWidth(brandKey, h, maxW) {
    var b = BRANDS[brandKey] || BRANDS.generic;
    var info = fileLogoInfo(brandKey);
    if (info) {
      var dw = h * info.aspect;
      if (maxW && dw > maxW) dw = maxW;
      return dw;
    }
    return h * 0.6 * Math.max(1, (b.name || 'CAMERA').length);
  }

  /* 파일 로고를 못 쓸 때의 인라인 벡터 워드마크 폴백 — 브랜드명을 굵은 글자로 그리고 포인트 색을 입힌다 */
  function drawInlineBrand(ctx, brandKey, x, y, h, align) {
    var b = BRANDS[brandKey] || BRANDS.generic;
    var name = b.name || 'CAMERA';
    ctx.save();
    ctx.font = '800 ' + Math.round(h * 0.92) + 'px ' + FONT_FAMILIES.sans;
    ctx.textBaseline = 'middle'; ctx.textAlign = align === 'right' ? 'right' : (align === 'center' ? 'center' : 'left');
    ctx.fillStyle = b.color;
    if (brandKey === 'leica') {
      ctx.beginPath(); ctx.arc(x + h * 0.5, y + h * 0.5, h * 0.36, 0, Math.PI * 2); ctx.fillStyle = '#E20613'; ctx.fill();
      ctx.fillStyle = '#111111'; ctx.fillText('Leica', x + h * 1.15, y + h * 0.5);
      ctx.restore(); return h * 2.9;
    }
    ctx.fillText(name, x, y + h / 2);
    var w = ctx.measureText(name).width;
    ctx.restore();
    return w;
  }

  /* ---------- 토큰 치환 ---------- */

  function brandKeyOf(model) {
    var k = String((model && model.brand) || 'generic').toLowerCase();
    if (k === 'panasonic') k = 'lumix';
    if (k === 'om') k = 'olympus';
    return BRANDS[k] ? k : 'generic';
  }

  function cleanNum(s) { return String(s == null ? '' : s).trim(); }

  /* 모델(카메라·렌즈·세팅 문자열)에서 토큰 데이터를 만든다.
   * {MAKER}{BODY}{LENS}{ISO}{MM}{F}{SEC}{DATE}{DATE_SLASH}{CAMERA}{DIVIDER}{TOP_LABEL}{TITLE}{CAPTION}{GPS} */
  function tokenData(model, cfg) {
    var brandKey = brandKeyOf(model);
    var b = BRANDS[brandKey];
    var camera = cleanNum(model && model.camera);
    var maker = b.name || cleanNum(model && model.make) || '';
    // 카메라명이 브랜드로 시작하면 {BODY} 에서 브랜드 부분을 뗀다 (예: "Canon EOS 80D" → "EOS 80D")
    var body = camera;
    if (maker && body.toLowerCase().indexOf(maker.toLowerCase() + ' ') === 0) body = body.slice(maker.length + 1);
    var lens = cleanNum(model && model.lens);
    var settings = cleanNum(model && model.settings);
    var iso = /ISO\s*([0-9]+)/i.exec(settings); iso = iso ? iso[1] : '';
    var mm = /([0-9]+(?:\s*[-–]\s*[0-9]+)?)\s*mm/i.exec(settings); mm = mm ? mm[1].replace(/\s+/g, '') + 'mm' : '';
    var ff = /f\s*\/\s*([0-9.]+)/i.exec(settings); ff = ff ? 'f/' + ff[1] : '';
    var sec = /(\d+\/\d+(?:\.\d+)?s|\d+(?:\.\d+)?s)/i.exec(settings); sec = sec ? sec[1] : '';
    var date = cleanNum(model && model.date);
    var dateSlash = date.replace(/[.\-]/g, '/').replace(/\s+\d{1,2}:\d{2}.*$/, '').replace(/\/\//g, '/').replace(/\/$/, '');
    var v12 = (cfg && cfg.v12) || {};
    var divider = v12.divider != null ? v12.divider : '·';   // 빈 문자열이면 구분선 없음
    var topLabel = v12.topLabel != null ? v12.topLabel : '';
    return {
      MAKER: maker, BODY: body, CAMERA: (maker ? maker + ' ' : '') + body, LENS: lens,
      ISO: iso, MM: mm, F: ff, SEC: sec, DATE: date, DATE_SLASH: dateSlash || date,
      DIVIDER: divider, TOP_LABEL: topLabel, TITLE: topLabel || cleanNum(model && model.caption),
      CAPTION: cleanNum(model && model.caption), GPS: cleanNum(model && model.gps),
      brandKey: brandKey, brandColor: b.color
    };
  }

  /* "{MAKER} {BODY}" 같은 서식의 토큰을 값으로 치환한다. 모르는 토큰은 빈 문자열. */
  function tokenize(tpl, data) {
    if (!tpl) return '';
    return String(tpl).replace(/\{([A-Z0-9_]+)\}/g, function (m, key) {
      if (key === 'MAKER_U') return String(data.MAKER || '').toUpperCase();
      if (key === 'BODY_U') return String(data.BODY || '').toUpperCase();
      if (key === 'LENS_U') return String(data.LENS || '').toUpperCase();
      return data[key] != null ? String(data[key]) : '';
    }).replace(/\s{2,}/g, ' ').replace(/^[\s·\/|]+|[\s·\/|]+$/g, '').trim();
  }

  /* ---------- 공통 그리기 도우미 ---------- */

  function fontString(o, px, weight) {
    var fam = FONT_FAMILIES[o.fontFamily] || FONT_FAMILIES.sans;
    return (o.fontStyle === 'italic' ? 'italic ' : '') + Math.round(weight || o.fontWeight || 600) + ' ' + Math.max(4, Math.round(px * 100) / 100) + 'px ' + fam;
  }

  /* 글자 줄 하나를 그리고 마지막 줄 기록에 남긴다 (QA: 잘림·겹침 점검용) */
  function setText(ctx, text, x, y, o, px, weight, align, color, alpha, baseline) {
    ctx.save();
    ctx.font = fontString(o, px, weight);
    ctx.textAlign = align || o.textAlign || 'left';
    ctx.textBaseline = baseline || 'middle';
    var a = (alpha != null ? alpha : (o.textAlpha != null ? o.textAlpha : 1));
    var al = clamp01(a);
    ctx.globalAlpha = al;
    ctx.fillStyle = color || o.textColor || '#111111';
    var str = String(text == null ? '' : text);
    ctx.fillText(str, x, y);
    var w = ctx.measureText(str).width;
    ctx.restore();
    curLines.push({ text: str, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, px: Math.round(px * 10) / 10, weight: weight || 0, align: align || o.textAlign || 'left', w: Math.round(w * 10) / 10, alpha: Math.round(al * 100) / 100, avail: null });
    return w;
  }

  function measureText(ctx, text, o, px, weight) {
    ctx.save();
    ctx.font = fontString(o, px, weight);
    var w = ctx.measureText(String(text == null ? '' : text)).width;
    ctx.restore();
    return w;
  }

  /* 가용 폭(maxW)을 넘으면 글자 크기를 비례 축소해 잘림을 막는다. 반환: 실제 그린 폭 */
  function setTextFit(ctx, text, x, y, o, px, weight, align, color, alpha, maxW, baseline) {
    var str = String(text == null ? '' : text);
    if (!str) return 0;
    var w = measureText(ctx, str, o, px, weight);
    var usePx = px;
    if (maxW && w > maxW && w > 0) usePx = Math.max(4, px * maxW / w);
    var drawn = setText(ctx, str, x, y, o, usePx, weight, align, color, alpha, baseline);
    if (curLines.length) curLines[curLines.length - 1].avail = Math.round(maxW * 10) / 10;
    return drawn;
  }

  function fitWidth(ctx, text, o, px, weight, maxW) {
    if (!text) return 0;
    var w = measureText(ctx, text, o, px, weight);
    if (maxW && w > maxW && w > 0) w = maxW;
    return w;
  }

  function clamp01(v) { v = Number(v); if (!isFinite(v)) return 1; return v < 0 ? 0 : (v > 1 ? 1 : v); }
  function alphaOf(o, k) {
    var a = (o.textAlpha != null && isFinite(Number(o.textAlpha))) ? Number(o.textAlpha) : 1;
    return clamp01(a * (k == null ? 1 : k));
  }
  /* 보조 줄 굵기: 기본 굵기에서 파생해 '글자 굵기' 옵션이 모든 줄에 반영되게 한다 */
  function wSec(weight) {
    var w = Number(weight) || 600;
    return Math.max(300, Math.min(500, Math.round(w * 0.7 / 100) * 100));
  }
  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{6}$)/i.exec(String(hex || '').trim());
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  /* 배경색을 흰 바탕/검은 바탕 중 어디에 가까운지 */
  function isDark(hex) {
    var c = hexToRgb(hex) || [255, 255, 255];
    return (0.299 * c[0] + 0.587 * c[1] + 0.114 * c[2]) < 120;
  }
  /* 둥근 사각형 경로 (ctx.roundRect 미지원 WebView 대비) */
  function rrect(ctx, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  /* 상자(w×h)를 꽉 채우도록 사진을 중앙 크롭해 그린다 (zoom>1 이면 더 확대) */
  function drawCover(ctx, src, x, y, w, h, zoom) {
    var z = zoom || 1;
    var sw = src.width / z, sh = src.height / z;
    var sx = (src.width - sw) / 2, sy = (src.height - sh) / 2;
    var sc = Math.max(w / sw, h / sh);
    var cw = w / sc, ch = h / sc;
    sx += (sw - cw) / 2; sy += (sh - ch) / 2;
    ctx.drawImage(src, sx, sy, cw, ch, x, y, w, h);
  }

  function solveRatio(W, H, ratioId, bg) {
    var r = RATIOS[ratioId] || 0;
    if (!r) return { W: W, H: H, addX: 0, addY: 0 };
    var cur = W / H;
    var nW = W, nH = H;
    if (cur > r) nH = Math.round(W / r);       // 가로가 더 길면 위아래 여백
    else if (cur < r) nW = Math.round(H * r);  // 세로가 더 길면 좌우 여백
    return { W: nW, H: nH, addX: Math.round((nW - W) / 2), addY: Math.round((nH - H) / 2) };
  }

  /* 비율(4:5·1:1·16:9·3:4)을 맞추기 위해 배경색 여백을 더해 최종 캔버스를 만든다 */
  function finishRatio(canvas, ratioId, bg) {
    var r = RATIOS[ratioId] || 0;
    if (!r) return canvas;
    var sol = solveRatio(canvas.width, canvas.height, ratioId, bg);
    if (sol.W === canvas.width && sol.H === canvas.height) return canvas;
    var out = document.createElement('canvas');
    out.width = sol.W; out.height = sol.H;
    var ctx = out.getContext('2d');
    ctx.fillStyle = bg || '#FFFFFF'; ctx.fillRect(0, 0, sol.W, sol.H);
    ctx.drawImage(canvas, sol.addX, sol.addY);
    return out;
  }

  function finish(id, canvas, ratioId, bg) {
    var out = finishRatio(canvas, ratioId, bg);
    lastRender = { template: id, w: out.width, h: out.height, lines: curLines.slice() };
    return out;
  }

  /* ---------- 테마 렌더러 ---------- */

  /* renderFrame: 사진 캔버스 src + model(문자열/브랜드) + cfg → 테마 캔버스
   * cfg.template = x_* , cfg.v12 = 커스터마이즈 값(없으면 테마 기본), cfg.ratio = 원본/4:5/1:1/16:9/3:4 */
  function renderFrame(src, model, cfg, PW) {
    PW = Math.max(64, Math.round(PW || 1000));
    var PH = Math.max(16, Math.round(PW * src.height / src.width));
    var id = cfg.template;
    var d = DEFAULTS[id] || DEFAULTS.x_just;
    var user = (cfg && cfg.v12) || {};
    var o = {};
    TEXT_FIELDS.forEach(function (k) {
      var uv = user[k];
      if (uv === undefined || uv === null) o[k] = d[k];
      else if (uv === '' && FREE_TEXT_FIELDS.indexOf(k) === -1) o[k] = d[k];
      else o[k] = uv;
    });
    if (typeof o.padInside !== 'boolean') o.padInside = d.padInside !== false;
    if (o.fontSize === '' || o.fontSize == null || !isFinite(Number(o.fontSize))) o.fontSize = d.fontSize || 1;
    if (o.textAlpha === '' || o.textAlpha == null || !isFinite(Number(o.textAlpha))) o.textAlpha = 1;
    if (o.fontWeight === '' || o.fontWeight == null || !isFinite(Number(o.fontWeight))) o.fontWeight = d.fontWeight || 600;
    ['padTop', 'padBottom', 'padLeft', 'padRight'].forEach(function (k) { if (o[k] === '' || o[k] == null || !isFinite(Number(o[k]))) o[k] = d[k] || 0; });
    if (o.barPct === '' || o.barPct == null || !isFinite(Number(o.barPct))) o.barPct = d.barPct;
    if (!o.bgColor) o.bgColor = d.bgColor || '#FFFFFF';
    if (!o.textColor) o.textColor = d.textColor || '#111111';
    if (!o.textAlign) o.textAlign = d.textAlign || 'center';
    if (!o.fontStyle) o.fontStyle = d.fontStyle || 'normal';
    if (!o.fontFamily) o.fontFamily = d.fontFamily || 'sans';
    if (o.divider === undefined || o.divider === null) o.divider = d.divider != null ? d.divider : '·';

    var scale = PW / REF_W;
    var fs = PW * 0.0165 * Number(o.fontSize);      // 기준 글자 크기 (1000px 폭에서 ~16.5px)
    var padT = Math.max(0, Number(o.padTop) || 0) * scale;
    var padB = Math.max(0, Number(o.padBottom) || 0) * scale;
    var padL = Math.max(0, Number(o.padLeft) || 0) * scale;
    var padR = Math.max(0, Number(o.padRight) || 0) * scale;
    if (!o.padInside) { padT = padB = padL = padR = 0; }
    var tk = tokenData(model, { v12: o });
    var brandKey = tk.brandKey, brandColor = tk.brandColor;
    var darkBg = isDark(o.bgColor);
    var title = tk.TOP_LABEL || tk.TITLE || (model && model.caption) || '';
    var align = (o.textAlign === 'left' || o.textAlign === 'right') ? o.textAlign : 'center';
    var fw = Number(o.fontWeight) || 600;
    var barH = 0;
    if (d.barPct && o.barPct) barH = Math.round(PH * (Number(o.barPct) || d.barPct));
    var canvas = document.createElement('canvas');
    var ctx;
    curLines = [];

    /* ---- No frame: 사진 위 아무것도 없음 (여백을 주면 배경색 프레임이 생긴다) ---- */
    if (id === 'x_none') {
      canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
      ctx.fillStyle = o.bgColor; ctx.fillRect(0, 0, PW, PH);
      ctx.drawImage(src, padL, padT, PW - padL - padR, PH - padT - padB);
      return finish(id, canvas, cfg.ratio, o.bgColor);
    }

    /* ---- Cinema Scope: 2.39:1 레터박스 (바 색 = 배경색) ---- */
    if (id === 'x_cinema') {
      canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
      var iXc = padL, iYc = padT, iWc = PW - padL - padR, iHc = PH - padT - padB;
      ctx.fillStyle = o.bgColor; ctx.fillRect(0, 0, PW, PH);
      ctx.drawImage(src, iXc, iYc, iWc, iHc);
      var scopeH = Math.round(iWc / 2.39);
      var bar = 0;
      if (iHc >= scopeH) {
        bar = (iHc - scopeH) / 2;
        if (bar > iHc * 0.22) bar = iHc * 0.22;                 // 레터박스가 과하게 두꺼우면 완만하게
        if (!o.padInside) bar = 0;
      }
      if (bar > 0) {
        ctx.fillStyle = o.bgColor;
        ctx.fillRect(iXc, iYc, iWc, bar);
        ctx.fillRect(iXc, iYc + iHc - bar, iWc, bar);
        var cTop = tokenize(o.t2, tk), cBot = tokenize(o.t1, tk);
        if (cTop) setTextFit(ctx, cTop, PW / 2, iYc + bar / 2, o, fs * 0.8, fw, 'center', o.textColor, alphaOf(o, 0.85), iWc - fs * 2);
        if (cBot) setTextFit(ctx, cBot, PW / 2, iYc + iHc - bar / 2, o, fs * 0.8, fw, 'center', o.textColor, alphaOf(o, 0.85), iWc - fs * 2);
      }
      return finish(id, canvas, cfg.ratio, o.bgColor);
    }

    /* ---- Film: 사진 위 좌하단 앰버 스탬프 (여백 주면 배경색 프레임 안쪽으로) ---- */
    if (id === 'x_film') {
      canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
      ctx.fillStyle = o.bgColor; ctx.fillRect(0, 0, PW, PH);
      var fx0 = padL, fy0 = padT, fw0 = PW - padL - padR, fh0 = PH - padT - padB;
      ctx.drawImage(src, fx0, fy0, fw0, fh0);
      var fx = fx0 + Math.round(fw0 * 0.036);
      var fy = fy0 + fh0 - Math.round(fh0 * 0.045);
      var lineH = fs * 1.22;
      var fDate = tokenize(o.t1, tk);
      var fBody = (tokenize(o.t2, tk) || '').toUpperCase();
      var fLens = (tokenize(user.lensLine || '{LENS} {DIVIDER} {MM} {DIVIDER} {F}', tk) || '').toUpperCase();
      var maxWf = fw0 - (fx - fx0) * 2;
      var fAx = align === 'left' ? fx : (align === 'right' ? fx0 + fw0 - (fx - fx0) : fx0 + fw0 / 2);
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = Math.max(2, fs * 0.25); ctx.shadowOffsetY = Math.max(1, fs * 0.08);
      setTextFit(ctx, fDate, fAx, fy - lineH * 2, o, fs * 1.05, fw, align, o.textColor, null, maxWf);
      setTextFit(ctx, fBody, fAx, fy - lineH, o, fs * 1.0, fw, align, o.textColor, null, maxWf);
      setTextFit(ctx, fLens, fAx, fy, o, fs * 0.82, wSec(fw), align, o.textColor, alphaOf(o, 0.82), maxWf);
      ctx.restore();
      return finish(id, canvas, cfg.ratio, o.bgColor);
    }

    /* ---- Poster: 상단 날짜·제목 + 하단 장비·장소 (스크림) ---- */
    if (id === 'x_poster') {
      canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
      ctx.fillStyle = o.bgColor; ctx.fillRect(0, 0, PW, PH);
      var px0 = padL, py0 = padT, pw0 = PW - padL - padR, ph0 = PH - padT - padB;
      ctx.drawImage(src, px0, py0, pw0, ph0);
      // 가독성을 위한 상·하단 스크림
      var gTop = ctx.createLinearGradient(0, py0, 0, py0 + ph0 * 0.28);
      gTop.addColorStop(0, 'rgba(0,0,0,.55)'); gTop.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gTop; ctx.fillRect(px0, py0, pw0, ph0 * 0.28);
      var gBot = ctx.createLinearGradient(0, py0 + ph0 * 0.78, 0, py0 + ph0);
      gBot.addColorStop(0, 'rgba(0,0,0,0)'); gBot.addColorStop(1, 'rgba(0,0,0,.55)');
      ctx.fillStyle = gBot; ctx.fillRect(px0, py0 + ph0 * 0.78, pw0, ph0 * 0.22);
      var insetP = Math.round(pw0 * 0.055);
      var pAx = align === 'left' ? px0 + insetP : (align === 'right' ? px0 + pw0 - insetP : px0 + pw0 / 2);
      var pMaxW = pw0 - insetP * 2;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = Math.max(2, fs * 0.3);
      var pTopLine = tokenize(o.t1, tk);
      if (pTopLine) setTextFit(ctx, pTopLine, pAx, py0 + ph0 * 0.075, o, fs * 0.86, wSec(fw), align, o.textColor, alphaOf(o, 0.88), pMaxW);
      setTextFit(ctx, title || 'TITLE', pAx, py0 + ph0 * 0.125, o, fs * 1.75, fw, align, o.textColor, null, pMaxW);
      setTextFit(ctx, tk.CAMERA || 'CAMERA', pAx, py0 + ph0 - fs * 1.35, o, fs * 0.95, fw, align, o.textColor, null, pMaxW);
      var tagline = tokenize(o.t2, tk);
      if (tagline) setTextFit(ctx, tagline, pAx, py0 + ph0 - fs * 0.5, o, fs * 0.78, wSec(fw), align, o.textColor, alphaOf(o, 0.82), pMaxW);
      ctx.restore();
      return finish(id, canvas, cfg.ratio, o.bgColor);
    }

    /* ---- Polaroid: 하단 두꺼운 여백 + 필기 캡션 ---- */
    if (id === 'x_polaroid') {
      canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
      ctx.fillStyle = o.bgColor; ctx.fillRect(0, 0, PW, PH);
      var iwP = PW - padL - padR, ihP = PH - padT - padB;
      ctx.drawImage(src, padL, padT, iwP, ihP);
      var noPadB = padB === 0;
      var midP = noPadB ? PH - fs * 1.7 : padT + ihP + padB * 0.40;
      var axP = align === 'left' ? padL + Math.round(fs * 0.6) : (align === 'right' ? PW - padR - Math.round(fs * 0.6) : PW / 2);
      var maxP = Math.max(20, iwP - (align === 'center' ? 0 : Math.round(fs * 0.6) * 2));
      if (noPadB) { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = Math.max(2, fs * 0.3); }
      var capTxt = tokenize(o.t1, tk);
      var dateP = tokenize(o.t2, tk);
      if (capTxt) setTextFit(ctx, capTxt, axP, midP, o, fs * 1.28, fw, align, o.textColor, null, maxP);
      if (dateP) setTextFit(ctx, dateP, axP, midP + fs * 1.55, o, fs * 0.78, wSec(fw), align, o.textColor, alphaOf(o, 0.62), maxP);
      if (noPadB) ctx.restore();
      return finish(id, canvas, cfg.ratio, o.bgColor);
    }

    /* ---- Gallery Mat: 미술관 두꺼운 매트 + 하단 중앙 작품명 ---- */
    if (id === 'x_gallerymat') {
      canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
      ctx.fillStyle = o.bgColor; ctx.fillRect(0, 0, PW, PH);
      var iwG = PW - padL - padR, ihG = PH - padT - padB;
      ctx.drawImage(src, padL, padT, iwG, ihG);
      ctx.save(); ctx.strokeStyle = o.textColor; ctx.globalAlpha = alphaOf(o, 0.16); ctx.lineWidth = Math.max(1, PW / 1000);
      ctx.strokeRect(padL - 0.5, padT - 0.5, iwG + 1, ihG + 1); ctx.restore();
      var noPadBg = padB === 0;
      var midG = noPadBg ? PH - fs * 1.9 : padT + ihG + padB * 0.34;
      var axG = align === 'left' ? padL + Math.round(fs * 0.8) : (align === 'right' ? PW - padR - Math.round(fs * 0.8) : PW / 2);
      if (noPadBg) { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = Math.max(2, fs * 0.3); }
      var g1 = tokenize(o.t1, tk) || title;
      var g2 = tokenize(o.t2, tk);
      if (g1) setTextFit(ctx, g1, axG, midG, o, fs * 1.25, fw, align, o.textColor, null, iwG);
      if (g2) setTextFit(ctx, g2, axG, midG + fs * 1.55, o, fs * 0.78, wSec(fw), align, o.textColor, alphaOf(o, 0.62), iwG);
      if (noPadBg) ctx.restore();
      return finish(id, canvas, cfg.ratio, o.bgColor);
    }

    /* ---- Magazine: 화이트 에디토리얼 프레임 + 상단/하단 메타 ---- */
    if (id === 'x_magazine') {
      canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
      ctx.fillStyle = o.bgColor; ctx.fillRect(0, 0, PW, PH);
      var iwM = PW - padL - padR, ihM = PH - padT - padB;
      ctx.drawImage(src, padL, padT, iwM, ihM);
      if (padT >= fs * 1.6) {
        var hY = padT * 0.48;
        var dTxt = tokenize('{DATE_SLASH}', tk);
        if (dTxt) setTextFit(ctx, dTxt, padL, hY, o, fs * 0.78, wSec(fw), 'left', o.textColor, alphaOf(o, 0.70), iwM * 0.42);
        var kick = (tokenize(o.topLabel, tk) || 'PHOTOGRAPHY').toUpperCase();
        if (kick) setTextFit(ctx, kick, PW - padR, hY, o, fs * 0.78, fw, 'right', o.textColor, alphaOf(o, 0.9), iwM * 0.5);
        ctx.save(); ctx.strokeStyle = o.textColor; ctx.globalAlpha = alphaOf(o, 0.28); ctx.lineWidth = Math.max(1, PW / 1000);
        ctx.beginPath(); ctx.moveTo(padL, padT * 0.80); ctx.lineTo(PW - padR, padT * 0.80); ctx.stroke(); ctx.restore();
      }
      if (padB >= fs * 1.2) {
        var fY1 = padT + ihM + padB * 0.32, fY2 = padT + ihM + padB * 0.72;
        var m1t = tokenize(o.t1, tk);
        var m2t = tokenize(o.t2, tk);
        var axM = align === 'left' ? padL : (align === 'right' ? PW - padR : PW / 2);
        var metaR = tokenize('{MM} {DIVIDER} {F} {DIVIDER} ISO {ISO}', tk);
        if (align === 'left' && metaR) {
          if (m1t) setTextFit(ctx, m1t, padL, fY1, o, fs * 1.55, fw, 'left', o.textColor, null, iwM * 0.68);
          if (m2t) setTextFit(ctx, m2t, padL, fY2, o, fs * 0.80, wSec(fw), 'left', o.textColor, alphaOf(o, 0.62), iwM * 0.68);
          setTextFit(ctx, metaR.toUpperCase(), PW - padR, fY2, o, fs * 0.78, wSec(fw), 'right', o.textColor, alphaOf(o, 0.70), iwM * 0.30);
        } else {
          if (m1t) setTextFit(ctx, m1t, axM, fY1, o, fs * 1.55, fw, align, o.textColor, null, iwM);
          if (m2t) setTextFit(ctx, m2t, axM, fY2, o, fs * 0.80, wSec(fw), align, o.textColor, alphaOf(o, 0.62), iwM);
        }
      }
      return finish(id, canvas, cfg.ratio, o.bgColor);
    }

    /* ---- 35mm Sprocket: 필름 천공 + 프레임 번호/에지 코드 ---- */
    if (id === 'x_sprocket') {
      canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
      ctx.fillStyle = o.bgColor; ctx.fillRect(0, 0, PW, PH);
      var iwS = PW - padL - padR, ihS = PH - padT - padB;
      ctx.drawImage(src, padL, padT, iwS, ihS);
      var holeColor = darkBg ? 'rgba(246,244,238,.92)' : 'rgba(18,18,20,.86)';
      function sprocketRow(bandY, bandH, outerTop) {
        if (bandH < fs * 1.2) return;
        var holeH = Math.max(4, Math.min(bandH * 0.30, fs * 1.1));
        var holeW = holeH * 0.76;
        var margin = Math.round(PW * 0.018);
        var pitch = holeW * 2.15;
        var n = Math.max(2, Math.floor((PW - margin * 2) / pitch));
        var total = (n - 1) * pitch;
        var x0 = (PW - total) / 2 - holeW / 2;
        var cy = outerTop ? bandY + bandH * 0.30 : bandY + bandH * 0.70;
        var yH = cy - holeH / 2;
        ctx.fillStyle = holeColor;
        for (var hi = 0; hi < n; hi++) { rrect(ctx, x0 + hi * pitch, yH, holeW, holeH, holeH * 0.26); ctx.fill(); }
      }
      sprocketRow(0, padT, true);
      sprocketRow(PH - padB, padB, false);
      var edgePad = Math.round(PW * 0.022);
      if (padT >= fs * 1.2) {
        var eY = padT * 0.80;
        var frameNo = o.topLabel || '12A';
        setTextFit(ctx, '▸ ' + frameNo, padL + edgePad, eY, o, fs * 0.78, fw, 'left', o.textColor, alphaOf(o, 0.86), iwS * 0.32);
        setTextFit(ctx, tokenize('{MM} {DIVIDER} {F}', tk), PW - padR - edgePad, eY, o, fs * 0.78, wSec(fw), 'right', o.textColor, alphaOf(o, 0.7), iwS * 0.32);
      }
      if (padB >= fs * 1.2) {
        var bY = PH - padB + padB * 0.21;
        var code1 = (tokenize(o.t1, tk) || '').toUpperCase();
        var code2 = (tokenize(o.t2, tk) || '').toUpperCase();
        if (code1) setTextFit(ctx, code1, padL + edgePad, bY, o, fs * 0.8, fw, 'left', o.textColor, alphaOf(o, 0.9), iwS * 0.55);
        if (code2) setTextFit(ctx, code2, PW - padR - edgePad, bY, o, fs * 0.78, wSec(fw), 'right', o.textColor, alphaOf(o, 0.7), iwS * 0.4);
      }
      return finish(id, canvas, cfg.ratio, o.bgColor);
    }

    /* ---- Split Dual: 좌(원본)/우(1.4× 디테일) 2컷 비교 프레임 ---- */
    if (id === 'x_splitdual') {
      var gapS = Math.round((d.gap || 14) * scale);
      var innerW = PW - padL - padR;
      var panelW = Math.max(8, (innerW - gapS) / 2);
      var panelH = Math.max(8, Math.round(panelW * src.height / src.width));
      var capH = Math.round(fs * 3.2);
      canvas.width = PW; canvas.height = Math.round(padT + panelH + capH + padB);
      ctx = canvas.getContext('2d');
      var CHs = canvas.height;
      ctx.fillStyle = o.bgColor; ctx.fillRect(0, 0, PW, CHs);
      var pyS = padT;
      drawCover(ctx, src, padL, pyS, panelW, panelH, 1);
      drawCover(ctx, src, padL + panelW + gapS, pyS, panelW, panelH, 1.4);
      ctx.save(); ctx.strokeStyle = o.textColor; ctx.globalAlpha = alphaOf(o, 0.22); ctx.lineWidth = Math.max(1, PW / 1000);
      ctx.strokeRect(padL - 0.5, pyS - 0.5, panelW + 1, panelH + 1);
      ctx.strokeRect(padL + panelW + gapS - 0.5, pyS - 0.5, panelW + 1, panelH + 1);
      ctx.restore();
      var tagPx = fs * 0.72, tagOff = Math.round(8 * scale);
      var tagW = tagPx * 1.9, tagH2 = tagPx * 1.7;
      ctx.save(); ctx.fillStyle = 'rgba(0,0,0,.55)';
      rrect(ctx, padL + tagOff, pyS + tagOff, tagW, tagH2, 3 * scale); ctx.fill();
      rrect(ctx, padL + panelW + gapS + tagOff, pyS + tagOff, tagW, tagH2, 3 * scale); ctx.fill();
      ctx.restore();
      setText(ctx, 'A', padL + tagOff + tagW / 2, pyS + tagOff + tagH2 / 2, o, tagPx, fw, 'center', '#FFFFFF', 1, 'middle');
      setText(ctx, 'B', padL + panelW + gapS + tagOff + tagW / 2, pyS + tagOff + tagH2 / 2, o, tagPx, fw, 'center', '#FFFFFF', 1, 'middle');
      var sAx = align === 'left' ? padL : (align === 'right' ? PW - padR : PW / 2);
      var s1 = tokenize(o.t1, tk), s2 = tokenize(o.t2, tk);
      if (s1) setTextFit(ctx, s1, sAx, pyS + panelH + capH * 0.36, o, fs * 1.0, fw, align, o.textColor, null, innerW);
      if (s2) setTextFit(ctx, s2, sAx, pyS + panelH + capH * 0.72, o, fs * 0.78, wSec(fw), align, o.textColor, alphaOf(o, 0.62), innerW);
      return finish(id, canvas, cfg.ratio, o.bgColor);
    }

    /* ---- Minimal Blur: 배경 블러 + 라운드 사진 + 얇은 메타 ---- */
    if (id === 'x_minimalblur') {
      canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
      ctx.fillStyle = o.bgColor; ctx.fillRect(0, 0, PW, PH);
      ctx.save();
      try { ctx.filter = 'blur(' + Math.max(8, Math.round(PW * 0.024)) + 'px) brightness(0.70) saturate(1.08)'; } catch (eF) {}
      drawCover(ctx, src, -PW * 0.06, -PH * 0.06, PW * 1.12, PH * 1.12, 1);
      ctx.restore();
      try { ctx.filter = 'none'; } catch (eF2) {}
      var mM = Math.round(PW * 0.07);
      var metaH = Math.round(fs * 3.1);
      var boxW = PW - mM * 2, boxH = Math.max(8, PH - mM * 2 - metaH);
      var rad = Math.round(PW * 0.022);
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = Math.max(6, PW * 0.03); ctx.shadowOffsetY = Math.max(2, PW * 0.008);
      ctx.fillStyle = '#000000'; rrect(ctx, mM, mM, boxW, boxH, rad); ctx.fill();
      ctx.restore();
      ctx.save(); rrect(ctx, mM, mM, boxW, boxH, rad); ctx.clip(); drawCover(ctx, src, mM, mM, boxW, boxH, 1); ctx.restore();
      var bAx = align === 'left' ? mM + Math.round(fs * 0.6) : (align === 'right' ? PW - mM - Math.round(fs * 0.6) : PW / 2);
      var b1 = tokenize(o.t1, tk), b2 = tokenize(o.t2, tk);
      if (b1) setTextFit(ctx, b1, bAx, mM + boxH + metaH * 0.36, o, fs * 0.86, fw, align, o.textColor, null, boxW);
      if (b2) setTextFit(ctx, b2, bAx, mM + boxH + metaH * 0.72, o, fs * 0.70, wSec(fw), align, o.textColor, alphaOf(o, 0.62), boxW);
      return finish(id, canvas, cfg.ratio, o.bgColor);
    }

    /* ---- 바(bar)형 테마: 풀블리드 사진 + 하단 바 (Strap · Shot on two line · Monitor) ---- */
    var isBarTheme = (id === 'x_strap' || id === 'x_shottwo' || id === 'x_monitor');
    if (isBarTheme) {
      var bH = (d.barPct && o.padInside) ? barH : 0;
      canvas.width = PW; canvas.height = PH + bH; ctx = canvas.getContext('2d');
      ctx.fillStyle = o.bgColor; ctx.fillRect(0, 0, PW, PH + bH);
      ctx.drawImage(src, padL, padT, PW - padL - padR, PH - padT - padB);
      var sidePad = Math.round(PW * 0.026);
      var overlay = bH === 0;                       // 바가 없으면 사진 위에 글자(그림자로 가독성 확보)
      var cy = overlay ? PH - fs * 1.25 : PH + bH / 2;
      if (overlay) { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = Math.max(2, fs * 0.3); }
      var maxBarW = PW - sidePad * 2;
      var divHalf = Math.max(bH, fs * 2.2) * 0.26;

      if (id === 'x_strap') {
        // 좌: 날짜 + 브랜드 워드마크 로고 + 수직 구분선 / 우: 2줄 (볼드 장비명 + 보조 렌즈)
        var dateTxt = tokenize('{DATE_SLASH}', tk);
        var l1 = tokenize(o.t1, tk) || tk.CAMERA;
        var l2 = tokenize(o.t2, tk);
        var logoH = Math.min(Math.max(bH, fs * 2.4) * 0.46, fs * 1.5);
        var l1Px = fs * 0.98, l2Px = fs * 0.78, datePx = fs * 0.84;
        if (align === 'left') {
          var leftX = sidePad;
          var dateW = setTextFit(ctx, dateTxt, leftX, cy, o, datePx, wSec(fw), 'left', o.textColor, alphaOf(o, 0.62), PW * 0.2);
          var logoX = leftX + dateW + Math.round(fs * 0.85);
          var logoW = drawLogo(ctx, brandKey, logoX, cy - logoH / 2, logoH, 'left', fs * 3.6);
          var right1 = Math.round(PW * 0.022);
          var availR = Math.max(fs * 4, PW - right1 - (logoX + logoW + Math.round(fs * 0.45)) - Math.round(fs * 1.1));
          var w1 = fitWidth(ctx, l1, o, l1Px, fw, availR), w2 = fitWidth(ctx, l2, o, l2Px, wSec(fw), availR);
          var rightW = Math.max(w1, w2);
          var divX = PW - right1 - rightW - Math.round(fs * 1.1);
          if (divX < logoX + logoW + fs * 0.3) divX = logoX + logoW + fs * 0.3;
          ctx.save(); ctx.strokeStyle = o.textColor; ctx.globalAlpha = alphaOf(o, 0.35); ctx.lineWidth = Math.max(1, PW / 1000);
          ctx.beginPath(); ctx.moveTo(divX, cy - divHalf); ctx.lineTo(divX, cy + divHalf); ctx.stroke(); ctx.restore();
          if (l1) setTextFit(ctx, l1, PW - right1, cy - fs * 0.5, o, l1Px, fw, 'right', o.textColor, null, availR);
          if (l2) setTextFit(ctx, l2, PW - right1, cy + fs * 0.52, o, l2Px, wSec(fw), 'right', o.textColor, alphaOf(o, 0.62), availR);
        } else {
          // 가운데/오른쪽 정렬: 날짜 + 로고 + 구분선 + 2줄을 하나의 블록으로 배치
          var gapS2 = Math.round(fs * 0.8);
          var dateWc = measureText(ctx, dateTxt, o, datePx, wSec(fw));
          var logoWc = logoWidth(brandKey, logoH, fs * 3.6);
          var w1c = fitWidth(ctx, l1, o, l1Px, fw, maxBarW * 0.5), w2c = fitWidth(ctx, l2, o, l2Px, wSec(fw), maxBarW * 0.5);
          var blockW = dateWc + (dateTxt ? gapS2 : 0) + logoWc + gapS2 + Math.max(w1c, w2c);
          var sc0 = Math.min(1, maxBarW / Math.max(1, blockW));
          var bx = align === 'center' ? (PW - blockW * sc0) / 2 : PW - sidePad - blockW * sc0;
          var tx = bx;
          if (dateTxt) tx += setTextFit(ctx, dateTxt, tx, cy, o, datePx * sc0, wSec(fw), 'left', o.textColor, alphaOf(o, 0.62), maxBarW * 0.3) + gapS2 * sc0;
          drawLogo(ctx, brandKey, tx, cy - logoH / 2, logoH, 'left', fs * 3.6);
          tx += logoWc + gapS2 * sc0;
          ctx.save(); ctx.strokeStyle = o.textColor; ctx.globalAlpha = alphaOf(o, 0.35); ctx.lineWidth = Math.max(1, PW / 1000);
          ctx.beginPath(); ctx.moveTo(tx, cy - divHalf); ctx.lineTo(tx, cy + divHalf); ctx.stroke(); ctx.restore();
          tx += gapS2 * 0.6;
          if (l1) setTextFit(ctx, l1, tx, cy - fs * 0.5, o, l1Px * sc0, fw, 'left', o.textColor, null, maxBarW * 0.5);
          if (l2) setTextFit(ctx, l2, tx, cy + fs * 0.52, o, l2Px * sc0, wSec(fw), 'left', o.textColor, alphaOf(o, 0.62), maxBarW * 0.5);
        }
      } else if (id === 'x_shottwo') {
        var s1 = tokenize(o.t1, tk);
        var s2 = tokenize(o.t2, tk);
        // "Shot on" 은 가는 글씨, 뒤의 장비명은 볼드로 같은 줄에 이어 그린다
        var prefix = /^shot on\s/i.test(s1) ? s1.slice(0, 7) : '';
        var rest = prefix ? s1.slice(7) : s1;
        var pPx = fs * 0.86, rPx = fs * 0.95, s2Px = fs * 0.78;
        if (align === 'left') {
          var xCur = sidePad;
          if (prefix) xCur += setTextFit(ctx, prefix, xCur, cy - fs * 0.5, o, pPx, wSec(fw), 'left', o.textColor, alphaOf(o, 0.62), maxBarW * 0.4) + fs * 0.25;
          if (rest) setTextFit(ctx, rest, xCur, cy - fs * 0.5, o, rPx, fw, 'left', o.textColor, null, Math.max(fs * 4, PW - sidePad - xCur));
          if (s2) setTextFit(ctx, s2, sidePad, cy + fs * 0.5, o, s2Px, wSec(fw), 'left', o.textColor, alphaOf(o, 0.62), maxBarW);
        } else {
          var pw2 = prefix ? measureText(ctx, prefix, o, pPx, wSec(fw)) : 0;
          var rw2 = measureText(ctx, rest, o, rPx, fw);
          var tot2 = pw2 + (prefix ? fs * 0.25 : 0) + rw2;
          var sc2 = Math.min(1, maxBarW / Math.max(1, tot2));
          var startX = align === 'center' ? (PW - tot2 * sc2) / 2 : PW - sidePad - tot2 * sc2;
          var xc = startX;
          if (prefix) xc += setTextFit(ctx, prefix, xc, cy - fs * 0.5, o, pPx * sc2, wSec(fw), 'left', o.textColor, alphaOf(o, 0.62), maxBarW) + fs * 0.25 * sc2;
          if (rest) setTextFit(ctx, rest, xc, cy - fs * 0.5, o, rPx * sc2, fw, 'left', o.textColor, null, maxBarW);
          if (s2) setTextFit(ctx, s2, align === 'center' ? PW / 2 : PW - sidePad, cy + fs * 0.5, o, s2Px, wSec(fw), align, o.textColor, alphaOf(o, 0.62), maxBarW);
        }
      } else if (id === 'x_monitor') {
        var m1 = tokenize(o.t1, tk);
        var m2 = tokenize(o.t2, tk);
        if (align === 'left') {
          if (m1) setTextFit(ctx, m1, sidePad, cy, o, fs * 0.84, fw, 'left', o.textColor, null, m2 ? maxBarW * 0.62 : maxBarW);
          if (m2) setTextFit(ctx, m2, PW - sidePad, cy, o, fs * 0.78, wSec(fw), 'right', o.textColor, alphaOf(o, 0.62), maxBarW * 0.38);
        } else {
          var mm = [m1, m2].filter(Boolean).join('  ·  ');
          setTextFit(ctx, mm, align === 'center' ? PW / 2 : PW - sidePad, cy, o, fs * 0.84, fw, align, o.textColor, null, maxBarW);
        }
      }
      if (overlay) ctx.restore();
      return finish(id, canvas, cfg.ratio, o.bgColor);
    }

    /* ---- 테두리형 테마: 사방 여백/테두리 + 하단 텍스트 영역 ---- */
    // 테두리색 = 배경색. 사진은 (padL, padT) 에서 (PW-padL-padR) × (PH - padT - padB) 로 들어간다.
    canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
    var imgW = PW - padL - padR;
    var imgH = PH - padT - padB;
    ctx.fillStyle = o.bgColor; ctx.fillRect(0, 0, PW, PH);
    ctx.drawImage(src, padL, padT, imgW, imgH);
    var cx = padL + imgW / 2, rightX = PW - padR;
    var overlayT = padB === 0;                       // 하단 여백이 없으면 사진 아래쪽 위에 글자 + 그림자
    var midY = overlayT ? PH - fs * 1.15 : padT + imgH + padB / 2;
    if (overlayT) { ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = Math.max(2, fs * 0.3); ctx.shadowOffsetY = Math.max(1, fs * 0.06); }
    var inset = Math.round(fs * 1.1);
    var ax = align === 'left' ? padL + inset : (align === 'right' ? PW - padR - inset : cx);
    var availW = Math.max(20, imgW - inset * 2);

    if (id === 'x_just') {
      /* 텍스트 없음 */
    } else if (id === 'x_simple') {
      var a1 = tokenize(o.t1, tk);
      var a2 = tokenize(o.t2, tk);
      if (a1) {
        // 볼드 브랜드 + 일반 모델명
        var parts = a1.split(' ');
        var makerTxt = (tk.MAKER && a1.indexOf(tk.MAKER) === 0) ? tk.MAKER : parts[0];
        var restTxt = a1.indexOf(makerTxt) === 0 ? a1.slice(makerTxt.length).trim() : '';
        var p1px = fs * 1.12;
        var wm = measureText(ctx, makerTxt, o, p1px, fw), wr = restTxt ? measureText(ctx, ' ' + restTxt, o, p1px, wSec(fw)) : 0;
        var tot1 = wm + wr;
        var sc1 = Math.min(1, availW / Math.max(1, tot1));
        var y1 = midY - (a2 ? fs * 0.42 : 0);
        var x0 = align === 'center' ? (ax - tot1 * sc1 / 2) : (align === 'right' ? ax - tot1 * sc1 : ax);
        setText(ctx, makerTxt, x0, y1, o, p1px * sc1, fw, 'left', o.textColor, null, 'middle');
        if (curLines.length) curLines[curLines.length - 1].avail = availW;
        if (restTxt) setText(ctx, ' ' + restTxt, x0 + wm * sc1, y1, o, p1px * sc1, wSec(fw), 'left', o.textColor, null, 'middle');
        if (curLines.length) curLines[curLines.length - 1].avail = availW;
      }
      if (a2) setTextFit(ctx, a2, ax, midY + fs * 0.62, o, fs * 0.76, wSec(fw), align, o.textColor, alphaOf(o, 0.62), availW);
    } else if (id === 'x_oneline' || id === 'x_shotone' || id === 'x_custom1' || id === 'x_tip') {
      var sLine = tokenize(o.t1, tk);
      if (sLine) setTextFit(ctx, sLine, ax, midY, o, fs * 0.95, fw, align, o.textColor, null, availW);
    } else if (id === 'x_twoline' || id === 'x_custom2') {
      var b1 = tokenize(o.t1, tk);
      var b2 = tokenize(o.t2, tk);
      if (b1) setTextFit(ctx, b1, ax, midY - fs * 0.46, o, fs * 1.02, fw, align, o.textColor, null, availW);
      if (b2) setTextFit(ctx, b2, ax, midY + fs * 0.56, o, fs * 0.78, wSec(fw), align, o.textColor, alphaOf(o, 0.62), availW);
    } else if (id === 'x_lightroom') {
      var lr1 = tokenize(o.t1, tk);
      var lr2 = tokenize(o.t2, tk);
      var lrAx = overlayT ? ax : (align === 'left' ? padL + Math.round(fs * 1.2) : (align === 'right' ? rightX - Math.round(fs * 1.2) : cx));
      var lmax = overlayT ? availW : Math.max(20, imgW - Math.round(fs * 1.2) * 2);
      // 우측 날짜가 자리를 차지하므로 왼쪽 2줄은 날짜 폭만큼 비워 두어 겹침을 막는다
      var dateReserve = (!overlayT && tk.DATE) ? Math.min(lmax * 0.4, measureText(ctx, tk.DATE, o, fs * 0.78, wSec(fw)) + Math.round(fs * 0.8)) : 0;
      var lmaxFit = Math.max(20, lmax - dateReserve);
      if (lr1) setTextFit(ctx, lr1, lrAx, midY - fs * 0.44, o, fs * 1.0, fw, align, o.textColor, null, lmaxFit);
      if (lr2) setTextFit(ctx, lr2, lrAx, midY + fs * 0.56, o, fs * 0.76, wSec(fw), align, o.textColor, alphaOf(o, 0.62), lmaxFit);
      if (!overlayT && tk.DATE) {
        if (align === 'right') setTextFit(ctx, tk.DATE, padL + Math.round(fs * 1.2), midY, o, fs * 0.78, wSec(fw), 'left', o.textColor, alphaOf(o, 0.62), lmax * 0.4);
        else setTextFit(ctx, tk.DATE, rightX - Math.round(fs * 1.2), midY, o, fs * 0.78, wSec(fw), 'right', o.textColor, alphaOf(o, 0.62), lmax * 0.4);
      }
    }
    if (overlayT) ctx.restore();
    return finish(id, canvas, cfg.ratio, o.bgColor);
  }

  /* 템플릿 기본값이 쓰는 값 목록 (UI 라벨은 studio/i18n 이 한국어로 표시) */
  var FONT_OPTIONS = [
    { id: 'sans', name: '고딕 (Inter)' },
    { id: 'serif', name: '명조 (Serif)' },
    { id: 'tabular', name: '숫자 고정폭 (Inter)' }
  ];
  var ALIGN_OPTIONS = [{ id: 'left', name: '왼쪽' }, { id: 'center', name: '가운데' }, { id: 'right', name: '오른쪽' }];
  var STYLE_OPTIONS = [{ id: 'normal', name: '보통' }, { id: 'italic', name: '기울임' }];
  var WEIGHT_OPTIONS = [300, 400, 500, 600, 700, 800].map(function (w) { return { id: w, name: FONT_LABELS[w] }; });

  /* 로고 파일 상태(실측 보고용): file = SVG 파일 로드, fallback = 인라인 폴백 */
  function logoStatus() {
    var out = {};
    Object.keys(BRANDS).forEach(function (k) {
      var b = BRANDS[k];
      if (!b.file) { out[k] = 'fallback(파일 없음)'; return; }
      var e = logos[b.file];
      out[k] = (!e || e.state === 'loading') ? 'loading' : (e.state === 'file' ? 'file' : 'fallback(로드 실패)');
    });
    return out;
  }

  /* 마지막 렌더의 줄 배치 기록 (QA: 잘림·겹침·캔버스 이탈 점검) */
  function getLastRender() { return lastRender; }
  function lastRenderLines() { return lastRender.lines || []; }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', preloadLogos);
  else preloadLogos();

  root.PSExifFrame = {
    TEMPLATES: TEMPLATES,
    DEFAULTS: DEFAULTS,
    BRANDS: BRANDS,
    TOKENS: TOKENS,
    FONT_OPTIONS: FONT_OPTIONS,
    ALIGN_OPTIONS: ALIGN_OPTIONS,
    STYLE_OPTIONS: STYLE_OPTIONS,
    WEIGHT_OPTIONS: WEIGHT_OPTIONS,
    has: has,
    templateName: templateName,
    defaultsFor: defaultsFor,
    tokenize: tokenize,
    tokenData: tokenData,
    renderFrame: renderFrame,
    solveRatio: solveRatio,
    onLogosReady: onLogosReady,
    logoStatus: logoStatus,
    getLastRender: getLastRender,
    lastRenderLines: lastRenderLines
  };
})(window);
