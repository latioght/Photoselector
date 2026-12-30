/* PhotoExifFrame v1 (v12.1) — Exif Frame 실제 앱 스타일 16종 테마 · 커스터마이즈 · 토큰 치환 엔진
 * 스튜디오 EXIF 프레임이 이 모듈을 먼저 찾고, 테마 id 가 x_* 이면 이 모듈이 렌더링한다.
 * 테마(16): No frame · Just frame · Simple · Strap(기본) · One line · Two line · Shot on one line ·
 *   Shot on two line · Film · Monitor · Lightroom · Custom One Line · Custom Two Line · Poster · Tip · Cinema Scope
 * 커스터마이즈: 배경색 · 내부 여백 · 상단/하단/좌측/우측 여백 · 글자색/투명도/정렬 · 글꼴 스타일/굵기/크기/종류 ·
 *   상단 라벨 · 구분선 · TEMPLATE1/2({MAKER}{BODY}{LENS} / {ISO}{MM}{F}{SEC} 등 토큰 치환)
 * 로고: logos/*.svg (Wikimedia Commons PD / Simple Icons CC0) 를 미리 불러 쓰고, 실패하면 인라인 벡터 텍스트로 폴백. */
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
    hasselblad: { name: 'HASSELBLAD', color: '#1A1A1A', file: null, tint: false },
    apple: { name: 'Apple', color: '#1A1A1A', file: 'apple', tint: true },
    samsung: { name: 'SAMSUNG', color: '#1428A0', file: 'samsung', tint: true },
    xiaomi: { name: 'Xiaomi', color: '#FF6900', file: 'xiaomi', tint: true },
    generic: { name: '', color: '#1A1A1A', file: null, tint: false }
  };

  /* 테마 목록(표시 순서) — Exif Frame 앱의 16종 */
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
    { id: 'x_cinema', name: 'Cinema Scope', sub: '2.39:1 레터박스' }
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
    x_film: { bgColor: '#000000', padInside: false, padTop: 0, padBottom: 0, padLeft: 0, padRight: 0, textColor: '#FF9A2E', textAlpha: 1, textAlign: 'left', fontStyle: 'normal', fontWeight: 700, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '/', t1: '{DATE_SLASH}', t2: '{MAKER} {BODY}' },
    x_monitor: { bgColor: '#0B0B0C', padInside: true, padTop: 6, padBottom: 0, padLeft: 6, padRight: 6, barPct: 0.055, textColor: '#DCDCDC', textAlpha: 0.95, textAlign: 'left', fontStyle: 'normal', fontWeight: 600, fontSize: 0.95, fontFamily: 'sans', topLabel: '', divider: '·', t1: '{MAKER} {BODY}', t2: '{DATE}' },
    x_lightroom: { bgColor: '#FFFFFF', padInside: true, padTop: 10, padBottom: 88, padLeft: 10, padRight: 10, textColor: '#1A1A1A', textAlpha: 1, textAlign: 'left', fontStyle: 'normal', fontWeight: 800, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: '{MAKER} {BODY}', t2: '{LENS} {DIVIDER} {MM} {DIVIDER} {F} {DIVIDER} {SEC} {DIVIDER} ISO {ISO}' },
    x_custom1: { bgColor: '#FFFFFF', padInside: true, padTop: 10, padBottom: 64, padLeft: 10, padRight: 10, textColor: '#111111', textAlpha: 1, textAlign: 'center', fontStyle: 'normal', fontWeight: 600, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: '{MAKER} {BODY} {DIVIDER} {LENS}', t2: '' },
    x_custom2: { bgColor: '#FFFFFF', padInside: true, padTop: 10, padBottom: 84, padLeft: 10, padRight: 10, textColor: '#111111', textAlpha: 1, textAlign: 'center', fontStyle: 'normal', fontWeight: 700, fontSize: 1, fontFamily: 'sans', topLabel: '', divider: '·', t1: '{MAKER} {BODY}', t2: '{LENS} {DIVIDER} {MM} {DIVIDER} {F} {DIVIDER} {SEC} {DIVIDER} ISO {ISO}' },
    x_poster: { bgColor: '#000000', padInside: false, padTop: 0, padBottom: 0, padLeft: 0, padRight: 0, textColor: '#FFFFFF', textAlpha: 0.94, textAlign: 'left', fontStyle: 'normal', fontWeight: 800, fontSize: 1, fontFamily: 'sans', topLabel: '여수 밤바다', divider: '·', t1: '{DATE_SLASH} {DIVIDER} {TOP_LABEL}', t2: '{GPS}' },
    x_tip: { bgColor: '#FFFFFF', padInside: true, padTop: 10, padBottom: 64, padLeft: 10, padRight: 10, textColor: '#111111', textAlpha: 1, textAlign: 'center', fontStyle: 'normal', fontWeight: 600, fontSize: 1, fontFamily: 'sans', topLabel: 'TIP', divider: '·', t1: '{TOP_LABEL} {DIVIDER} {MAKER} {BODY}', t2: '' },
    x_cinema: { bgColor: '#000000', padInside: true, padTop: 0, padBottom: 0, padLeft: 0, padRight: 0, textColor: '#FFFFFF', textAlpha: 0.9, textAlign: 'center', fontStyle: 'normal', fontWeight: 500, fontSize: 0.85, fontFamily: 'sans', topLabel: '', divider: '·', t1: '', t2: '', ratio: 2.39 }
  };
  var TEXT_FIELDS = ['bgColor', 'padInside', 'padTop', 'padBottom', 'padLeft', 'padRight', 'textColor', 'textAlpha', 'textAlign', 'fontStyle', 'fontWeight', 'fontSize', 'fontFamily', 'topLabel', 'divider', 't1', 't2', 'barPct'];

  var RATIOS = { orig: 0, '4:5': 4 / 5, '1:1': 1, '16:9': 16 / 9, '3:4': 3 / 4 };
  var FONT_FAMILIES = {
    sans: '"Inter", "Noto Sans KR", "Pretendard", system-ui, sans-serif',
    serif: 'serif',
    tabular: '"Inter", "Noto Sans KR", system-ui, sans-serif'
  };
  var FONT_LABELS = { 300: '얇게', 400: '보통', 500: '중간', 600: '약간 굵게', 700: '굵게', 800: '아주 굵게' };

  var logos = {};        // file key → { img, state: 'loading'|'file'|'error' }
  var logoListeners = [];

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

  /* 로고를 h 높이에 맞춰 (x,y) 기준으로 그린다. align: left|center|right. 반환: 실제 그린 폭 */
  function drawLogo(ctx, brandKey, x, y, h, align, maxW) {
    var b = BRANDS[brandKey] || BRANDS.generic;
    var entry = b.file ? logos[b.file] : null;
    if (entry && entry.state === 'file' && entry.img && entry.img.naturalWidth) {
      var iw = entry.img.naturalWidth, ih = entry.img.naturalHeight || 1;
      var aspect = iw / ih;
      var dw = h * aspect, dh = h;
      if (maxW && dw > maxW) { dw = maxW; dh = dw / aspect; }
      var dx = align === 'center' ? x - dw / 2 : (align === 'right' ? x - dw : x);
      var dy = y + (h - dh) / 2;
      if (b.tint) {
        // 단색 SVG(Simple Icons)는 오프스크린에 그린 뒤 브랜드 색으로 채운다
        var oc = document.createElement('canvas');
        oc.width = Math.max(2, Math.ceil(dw)); oc.height = Math.max(2, Math.ceil(dh));
        var octx = oc.getContext('2d');
        octx.drawImage(entry.img, 0, 0, oc.width, oc.height);
        octx.globalCompositeOperation = 'source-in';
        octx.fillStyle = b.color;
        octx.fillRect(0, 0, oc.width, oc.height);
        ctx.drawImage(oc, dx, dy);
      } else {
        ctx.drawImage(entry.img, dx, dy, dw, dh);
      }
      return dw;
    }
    return drawInlineBrand(ctx, brandKey, x, y, h, align);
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
    var divider = v12.divider != null && v12.divider !== '' ? v12.divider : '·';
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
    }).replace(/\s{2,}/g, ' ').trim();
  }

  /* ---------- 공통 그리기 도우미 ---------- */

  function fontString(o, px, weight) {
    var fam = FONT_FAMILIES[o.fontFamily] || FONT_FAMILIES.sans;
    return (o.fontStyle === 'italic' ? 'italic ' : '') + Math.round(weight || o.fontWeight || 600) + ' ' + Math.max(4, Math.round(px * 100) / 100) + 'px ' + fam;
  }

  function setText(ctx, text, x, y, o, px, weight, align, color, alpha, baseline) {
    ctx.save();
    ctx.font = fontString(o, px, weight);
    ctx.textAlign = align || o.textAlign || 'left';
    ctx.textBaseline = baseline || 'middle';
    var a = (alpha != null ? alpha : (o.textAlpha != null ? o.textAlpha : 1));
    ctx.globalAlpha = Math.max(0, Math.min(1, a));
    ctx.fillStyle = color || o.textColor || '#111111';
    ctx.fillText(String(text == null ? '' : text), x, y);
    var w = ctx.measureText(String(text == null ? '' : text)).width;
    ctx.restore();
    return w;
  }

  function measureText(ctx, text, o, px, weight) {
    ctx.save();
    ctx.font = fontString(o, px, weight);
    var w = ctx.measureText(String(text == null ? '' : text)).width;
    ctx.restore();
    return w;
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

  function solveRatio(W, H, ratioId, bg) {
    var r = RATIOS[ratioId] || 0;
    if (!r) return { W: W, H: H, addX: 0, addY: 0 };
    var cur = W / H;
    var nW = W, nH = H;
    if (cur > r) nH = Math.round(W / r);       // 가로가 더 길면 위아래 여백
    else if (cur < r) nW = Math.round(H * r);  // 세로가 더 길면 좌우 여백
    return { W: nW, H: nH, addX: Math.round((nW - W) / 2), addY: Math.round((nH - H) / 2) };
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
    TEXT_FIELDS.forEach(function (k) { o[k] = (user[k] !== undefined && user[k] !== null && user[k] !== '') ? user[k] : d[k]; });
    if (typeof o.padInside !== 'boolean') o.padInside = d.padInside !== false;
    if (o.fontSize == null || !isFinite(Number(o.fontSize))) o.fontSize = d.fontSize || 1;
    if (o.textAlpha == null || !isFinite(Number(o.textAlpha))) o.textAlpha = 1;
    if (o.fontWeight == null || !isFinite(Number(o.fontWeight))) o.fontWeight = d.fontWeight || 600;

    var scale = PW / REF_W;
    var fs = PW * 0.0165 * Number(o.fontSize);      // 기준 글자 크기 (1000px 폭에서 ~16.5px)
    var padT = Math.max(0, Number(o.padTop) || 0) * scale;
    var padB = Math.max(0, Number(o.padBottom) || 0) * scale;
    var padL = Math.max(0, Number(o.padLeft) || 0) * scale;
    var padR = Math.max(0, Number(o.padRight) || 0) * scale;
    if (!o.padInside) { padT = padB = padL = padR = 0; }
    var model2 = {};
    Object.keys(model || {}).forEach(function (k) { model2[k] = model[k]; });
    var tk = tokenData(model, { v12: o });
    var brandKey = tk.brandKey, brandColor = tk.brandColor;
    var darkBg = isDark(o.bgColor);
    var title = tk.TOP_LABEL || tk.TITLE || (model && model.caption) || '';

    var barH = 0;
    if (d.barPct && o.padInside) barH = Math.round(PH * (Number(o.barPct) || d.barPct));
    var canvas = document.createElement('canvas');
    var ctx;

    /* ---- 오버레이형 테마: 여백 없이 사진 위에 글자 ---- */
    if (id === 'x_none') {
      canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
      ctx.drawImage(src, 0, 0, PW, PH);
      return finishRatio(canvas, cfg.ratio, o.bgColor);
    }
    if (id === 'x_cinema') {
      // 2.39:1 시네마 스코프 — 가로 사진은 상하 블랙 레터박스, 세로 사진은 2.39:1 중앙 크롭
      var scopeH = Math.round(PW / 2.39);
      if (PH >= scopeH) {
        var bar = (PH - scopeH) / 2;
        if (bar > PH * 0.22) bar = PH * 0.22;                 // 레터박스가 과하게 두꺼우면 완만하게
        if (!o.padInside) bar = 0;
        canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
        ctx.drawImage(src, 0, 0, PW, PH);
        if (bar > 0) {
          ctx.fillStyle = '#000000';
          ctx.fillRect(0, 0, PW, bar);
          ctx.fillRect(0, PH - bar, PW, bar);
        }
      } else {
        // 이미 2.39:1 보다 넓은 사진 — 그대로
        canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
        ctx.drawImage(src, 0, 0, PW, PH);
      }
      return finishRatio(canvas, cfg.ratio, o.bgColor);
    }
    if (id === 'x_film') {
      canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
      ctx.drawImage(src, 0, 0, PW, PH);
      var fx = padL > 0 ? padL : Math.round(PW * 0.036);
      var fy = PH - (padB > 0 ? padB : Math.round(PH * 0.045));
      var lineH = fs * 1.22;
      var fDate = tokenize(o.t1 || '{DATE_SLASH}', tk);
      var fBody = (tokenize(o.t2 || '{MAKER} {BODY}', tk) || '').toUpperCase();
      var fLens = (tokenize(user.lensLine || '{LENS} {DIVIDER} {MM} {DIVIDER} {F}', tk) || '').toUpperCase();
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = Math.max(2, fs * 0.25); ctx.shadowOffsetY = Math.max(1, fs * 0.08);
      setText(ctx, fDate, fx, fy - lineH * 2, o, fs * 1.05, 700, 'left', o.textColor);
      setText(ctx, fBody, fx, fy - lineH, o, fs * 1.0, 800, 'left', o.textColor);
      setText(ctx, fLens, fx, fy, o, fs * 0.82, 600, 'left', o.textColor);
      ctx.restore();
      return finishRatio(canvas, cfg.ratio, o.bgColor);
    }
    if (id === 'x_poster') {
      canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
      ctx.drawImage(src, 0, 0, PW, PH);
      // 가독성을 위한 상·하단 스크림
      var gTop = ctx.createLinearGradient(0, 0, 0, PH * 0.28);
      gTop.addColorStop(0, 'rgba(0,0,0,.55)'); gTop.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gTop; ctx.fillRect(0, 0, PW, PH * 0.28);
      var gBot = ctx.createLinearGradient(0, PH * 0.78, 0, PH);
      gBot.addColorStop(0, 'rgba(0,0,0,0)'); gBot.addColorStop(1, 'rgba(0,0,0,.55)');
      ctx.fillStyle = gBot; ctx.fillRect(0, PH * 0.78, PW, PH * 0.22);
      var px0 = Math.round(PW * 0.055), mx = PW - px0;
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,.5)'; ctx.shadowBlur = Math.max(2, fs * 0.3);
      setText(ctx, tokenize('{DATE_SLASH}', tk), px0, PH * 0.075, o, fs * 0.86, 600, 'left', o.textColor, (o.textAlpha || 1) * 0.85);
      setText(ctx, title || 'TITLE', px0, PH * 0.125, o, fs * 1.75, 800, 'left', o.textColor);
      var loc = model && model.gps ? model.gps : '';
      var tagline = tokenize(o.t2 || '{GPS}', tk) || loc;
      setText(ctx, tk.CAMERA || 'CAMERA', px0, PH - fs * 1.35, o, fs * 0.95, 700, 'left', o.textColor);
      if (tagline) setText(ctx, tagline, px0, PH - fs * 0.5, o, fs * 0.78, 500, 'left', o.textColor, (o.textAlpha || 1) * 0.82);
      ctx.restore();
      return finishRatio(canvas, cfg.ratio, o.bgColor);
    }

    /* ---- 바(bar)형 테마: 풀블리드 사진 + 하단 바 ---- */
    var isBarTheme = (id === 'x_strap' || id === 'x_shottwo' || id === 'x_monitor');
    if (isBarTheme) {
      var bH = barH;
      if (!o.padInside) bH = 0;
      canvas.width = PW; canvas.height = PH + bH; ctx = canvas.getContext('2d');
      ctx.fillStyle = o.bgColor; ctx.fillRect(0, 0, PW, PH + bH);
      ctx.drawImage(src, padL, padT, PW - padL - padR, PH - padT - (padB > 0 ? padB : 0), padL, padT, PW - padL - padR, PH - padT - (padB > 0 ? padB : 0));
      var cy = PH + bH / 2;
      var sidePad = Math.round(PW * 0.026);
      if (bH === 0) { cy = PH - fs * 1.2; ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = fs * 0.3; }
      var txtDark = darkBg ? o.textColor : o.textColor;
      if (id === 'x_strap') {
        // 좌: 날짜 + 브랜드 워드마크 로고 + 수직 1px 구분선 / 우: 우측 정렬 2줄 (볼드 장비명 + 그레이 렌즈)
        var dateTxt = tokenize('{DATE_SLASH}', tk) || tk.DATE_SLASH;
        var leftX = sidePad;
        var dateW = setText(ctx, dateTxt, leftX, cy, o, fs * 0.84, 500, 'left', '#7A7A7A');
        var logoH = Math.min(bH * 0.46, fs * 1.5);
        var logoX = leftX + dateW + Math.round(fs * 0.85);
        var logoW = drawLogo(ctx, brandKey, logoX, cy - logoH / 2, logoH, 'left', fs * 3.6);
        var l1 = tokenize(o.t1 || '{MAKER} {BODY}', tk) || tk.CAMERA;
        var l2 = tokenize(o.t2 || '{LENS}', tk);
        var right1 = Math.round(PW * 0.022);
        var l1Px = fs * 0.98, l2Px = fs * 0.78;
        var w1 = measureText(ctx, l1, o, l1Px, 800), w2 = measureText(ctx, l2, o, l2Px, 500);
        var rightW = Math.max(w1, w2);
        var divX = PW - right1 - rightW - Math.round(fs * 1.1);
        if (logoW > 0 && divX < logoX + logoW + fs * 0.6) divX = logoX + logoW + fs * 0.6;   // 겹치면 로고 뒤로 밀기
        ctx.save();
        ctx.strokeStyle = '#C8C8C8'; ctx.lineWidth = Math.max(1, PW / 1000);
        ctx.beginPath(); ctx.moveTo(divX, cy - bH * 0.26); ctx.lineTo(divX, cy + bH * 0.26); ctx.stroke();
        ctx.restore();
        if (l1) setText(ctx, l1, PW - right1, cy - fs * 0.5, o, l1Px, 800, 'right', o.textColor);
        if (l2) setText(ctx, l2, PW - right1, cy + fs * 0.52, o, l2Px, 500, 'right', '#8A8A8A');
      } else if (id === 'x_shottwo') {
        var s1 = tokenize(o.t1 || 'Shot on {MAKER} {BODY}', tk);
        var s2 = tokenize(o.t2 || '{LENS}', tk);
        var padL2 = sidePad;
        // "Shot on" 은 가는 글씨, 뒤의 장비명은 볼드로 같은 줄에 이어 그린다
        var prefix = /^shot on\s/i.test(s1) ? s1.slice(0, 7) : '';
        var rest = prefix ? s1.slice(7) : s1;
        var xCur = padL2;
        if (prefix) xCur += setText(ctx, prefix, xCur, cy - fs * 0.5, o, fs * 0.86, 400, 'left', '#7A7A7A') + fs * 0.25;
        if (rest) setText(ctx, rest, xCur, cy - fs * 0.5, o, fs * 0.95, 800, 'left', o.textColor);
        if (s2) setText(ctx, s2, padL2, cy + fs * 0.5, o, fs * 0.78, 500, 'left', '#8A8A8A');
      } else if (id === 'x_monitor') {
        var m1 = tokenize(o.t1 || '{MAKER} {BODY}', tk);
        var m2 = tokenize(o.t2 || '{DATE}', tk);
        if (m1) setText(ctx, m1, sidePad, cy, o, fs * 0.84, 600, 'left', o.textColor);
        if (m2) setText(ctx, m2, PW - sidePad, cy, o, fs * 0.78, 500, 'right', '#9A9A9A');
      }
      if (bH === 0) ctx.restore();
      return finishRatio(canvas, cfg.ratio, o.bgColor);
    }

    /* ---- 테두리형 테마: 얇은 사방 테두리 + 하단 텍스트 영역 ---- */
    // 테두리색 = 배경색. 사진은 (padL, padT) 에서 (PW-padL-padR) × (PH - padT - padB) 로 들어간다.
    var imgW = PW - padL - padR;
    var imgH = PH - padT - padB;
    canvas.width = PW; canvas.height = PH; ctx = canvas.getContext('2d');
    ctx.fillStyle = o.bgColor; ctx.fillRect(0, 0, PW, PH);
    ctx.drawImage(src, padL, padT, imgW, imgH);
    var cx = padL + imgW / 2, rightX = PW - padR;
    var midY = padT + imgH + padB / 2;

    function twoLinesCenter(t1s, t2s, y1, y2, w1, w2) {
      if (t1s) setText(ctx, t1s, cx, y1, o, fs * 1.02, o.fontWeight || 700, o.textAlign === 'center' ? 'center' : o.textAlign, o.textColor);
      if (t2s) setText(ctx, t2s, cx, y2, o, fs * 0.78, 500, 'center', '#8A8A8A');
    }

    if (id === 'x_just') {
      /* 텍스트 없음 */
    } else if (id === 'x_simple') {
      var a1 = tokenize(o.t1 || '{MAKER} {BODY}', tk);
      var a2 = tokenize(o.t2 || '{LENS} {DIVIDER} {DATE}', tk);
      if (a1) {
        // 볼드 브랜드 + 일반 모델명
        var parts = a1.split(' ');
        var makerTxt = (tk.MAKER && a1.indexOf(tk.MAKER) === 0) ? tk.MAKER : parts[0];
        var restTxt = a1.indexOf(makerTxt) === 0 ? a1.slice(makerTxt.length).trim() : '';
        var wm = measureText(ctx, makerTxt, o, fs * 1.12, 800), wr = restTxt ? measureText(ctx, ' ' + restTxt, o, fs * 1.12, 500) : 0;
        var x0 = cx - (wm + wr) / 2;
        var y1 = midY - fs * 0.42;
        setText(ctx, makerTxt, x0, y1, o, fs * 1.12, 800, 'left', o.textColor);
        if (restTxt) setText(ctx, restTxt, x0 + wm, y1, o, fs * 1.12, 500, 'left', o.textColor);
      }
      if (a2) setText(ctx, a2, cx, midY + fs * 0.62, o, fs * 0.76, 500, 'center', '#8C8C8C');
    } else if (id === 'x_oneline' || id === 'x_shotone' || id === 'x_custom1' || id === 'x_tip') {
      var sLine = tokenize(o.t1 || '{MAKER} {DIVIDER} {BODY} {DIVIDER} {LENS}', tk);
      if (sLine) setText(ctx, sLine, cx, midY, o, fs * 0.95, o.fontWeight || 600, 'center', o.textColor);
    } else if (id === 'x_twoline' || id === 'x_custom2') {
      var b1 = tokenize(o.t1 || '{MAKER} {BODY}', tk);
      var b2 = tokenize(o.t2 || '{LENS} {DIVIDER} {MM} {DIVIDER} {F} {DIVIDER} {SEC} {DIVIDER} ISO {ISO}', tk);
      twoLinesCenter(b1, b2, midY - fs * 0.46, midY + fs * 0.56, 1.02, 0.78);
    } else if (id === 'x_lightroom') {
      var lr1 = tokenize(o.t1 || '{MAKER} {BODY}', tk);
      var lr2 = tokenize(o.t2 || '{LENS} {DIVIDER} {MM} {DIVIDER} {F} {DIVIDER} {SEC} {DIVIDER} ISO {ISO}', tk);
      if (lr1) setText(ctx, lr1, padL + Math.round(fs * 1.2), midY - fs * 0.44, o, fs * 1.0, 800, 'left', o.textColor);
      if (lr2) setText(ctx, lr2, padL + Math.round(fs * 1.2), midY + fs * 0.56, o, fs * 0.76, 500, 'left', '#7A7A7A');
      if (tk.DATE) setText(ctx, tk.DATE, rightX - Math.round(fs * 1.2), midY, o, fs * 0.78, 500, 'right', '#8A8A8A');
    }
    return finishRatio(canvas, cfg.ratio, o.bgColor);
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

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', preloadLogos);
  else preloadLogos();

  root.PSExifFrame = {
    TEMPLATES: TEMPLATES,
    DEFAULTS: DEFAULTS,
    BRANDS: BRANDS,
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
    logoStatus: logoStatus
  };
})(window);
