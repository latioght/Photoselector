/* PhotoXmp v1 (v12) — Adobe Lightroom .xmp 사이드카 생성·내보내기
 * 픽/제외 플래그(crs:PickStatus · xmp:Label) · 별점(xmp:Rating 1~5) · 컬러 라벨 · 제목 · 설명 · 키워드를
 * Lightroom 이 읽는 표준 XMP Packet(XML)으로 만든다. 단일 .xmp 또는 전체 .zip 으로 내보낸다.
 * 모든 사용자 입력은 escXml() 로 이스케이프해 XML 인젝션을 막는다. */
(function (root) {
  'use strict';

  var S = root.PSSafe;
  var esc = S.escHtml;
  var LS_XMP = 'ps:xmp:v1';

  var LABELS = [
    { id: '', name: '라벨 없음', lr: '' },
    { id: 'red', name: '빨강 (Red)', lr: 'Red' },
    { id: 'yellow', name: '노랑 (Yellow)', lr: 'Yellow' },
    { id: 'green', name: '초록 (Green)', lr: 'Green' },
    { id: 'blue', name: '파랑 (Blue)', lr: 'Blue' },
    { id: 'purple', name: '보라 (Purple)', lr: 'Purple' }
  ];

  var state = { inited: false, meta: {}, items: [], selectedId: null };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }
  function stamp() {
    var d = new Date();
    return '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '_' + pad2(d.getHours()) + pad2(d.getMinutes());
  }
  function isoLocal(date) {
    var d = date || new Date();
    var off = -d.getTimezoneOffset();
    var sign = off >= 0 ? '+' : '-';
    var ao = Math.abs(off);
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()) + 'T' + pad2(d.getHours()) + ':' +
      pad2(d.getMinutes()) + ':' + pad2(d.getSeconds()) + sign + pad2(Math.floor(ao / 60)) + ':' + pad2(ao % 60);
  }

  /* XML 1.0 텍스트·속성 이스케이프: 제어문자 제거, & < > " ' → 엔티티 */
  function escXml(v) {
    return String(v == null ? '' : v)
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
  }

  function labelLr(id) {
    for (var i = 0; i < LABELS.length; i++) if (LABELS[i].id === id) return LABELS[i].lr;
    return '';
  }

  /* 키워드 정규화: 배열 또는 쉼표 문자열 → 중복 제거된 문자열 배열 */
  function parseKeywords(input) {
    var arr = Array.isArray(input) ? input : String(input || '').split(',');
    var out = [], seen = {};
    arr.forEach(function (k) {
      var s = String(k == null ? '' : k).trim().slice(0, 60);
      if (s && !seen[s]) { seen[s] = 1; out.push(s); }
    });
    return out.slice(0, 50);
  }

  /* XMP 사이드카 문자열 생성.
   * input: { fileName, rating(0~5), label(id), pickStatus(-1|0|1), title, description, keywords[], creator, dateCreated }
   * 반환: xpacket 이 감싼 유효한 RDF/XML 문자열 */
  function buildXmp(input) {
    input = input || {};
    var rating = Math.max(0, Math.min(5, Math.round(Number(input.rating) || 0)));
    var label = labelLr(input.label);
    var pick = Number(input.pickStatus) === 1 ? 1 : (Number(input.pickStatus) === -1 ? -1 : 0);
    var title = String(input.title || '').trim();
    var desc = String(input.description || '').trim();
    var keywords = parseKeywords(input.keywords);
    var creator = String(input.creator || '').trim();
    var created = String(input.dateCreated || isoLocal(new Date()));
    var file = S.sanitizeName(input.fileName || 'photo', 'photo');

    var attrs = [
      'rdf:about=""',
      'xmlns:xmp="http://ns.adobe.com/xap/1.0/"',
      'xmlns:dc="http://purl.org/dc/elements/1.1/"',
      'xmlns:xmpMM="http://ns.adobe.com/xap/1.0/mm/"',
      'xmlns:crs="http://ns.adobe.com/camera-raw-settings/1.0/"',
      'xmp:Rating="' + rating + '"',
      'xmp:MetadataDate="' + escXml(isoLocal(new Date())) + '"',
      'xmp:CreateDate="' + escXml(created) + '"',
      'xmp:CreatorTool="Photo Selector 12.0"',
      'crs:PickStatus="' + pick + '"',
      'crs:RawFileName="' + escXml(file) + '"'
    ];
    if (label) attrs.push('xmp:Label="' + label + '"');

    var body = [];
    if (title) body.push('   <dc:title><rdf:Alt><rdf:li xml:lang="x-default">' + escXml(title) + '</rdf:li></rdf:Alt></dc:title>');
    if (desc) body.push('   <dc:description><rdf:Alt><rdf:li xml:lang="x-default">' + escXml(desc) + '</rdf:li></rdf:Alt></dc:description>');
    if (keywords.length) {
      body.push('   <dc:subject><rdf:Bag>' + keywords.map(function (k) { return '<rdf:li>' + escXml(k) + '</rdf:li>'; }).join('') + '</rdf:Bag></dc:subject>');
    }
    if (creator) body.push('   <dc:creator><rdf:Seq><rdf:li>' + escXml(creator) + '</rdf:li></rdf:Seq></dc:creator>');

    var lines = [];
    lines.push('<?xpacket begin="\uFEFF" id="W5M0MpCehiHzreSzNTczkc9d"?>');
    lines.push('<x:xmpmeta xmlns:x="adobe:ns:meta/" x:xmptk="Photo Selector 12.0">');
    lines.push(' <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">');
    lines.push('  <rdf:Description ' + attrs.join('\n    ') + '>');
    if (body.length) lines.push(body.join('\n'));
    lines.push('  </rdf:Description>');
    lines.push(' </rdf:RDF>');
    lines.push('</x:xmpmeta>');
    lines.push('<?xpacket end="w"?>');
    return lines.join('\n') + '\n';
  }

  /* 사진 파일명 → 사이드카 파일명: 확장자만 .xmp 로 교체 */
  function xmpName(photoName, idx) {
    var base = String(photoName || 'photo').replace(/\.[^.]+$/, '');
    var safe = S.sanitizeName(base, 'photo');
    return (idx != null ? pad2(idx + 1) + '_' : '') + safe + '.xmp';
  }

  /* ---------- 저장/불러오기 ---------- */

  function loadMeta() {
    state.meta = S.safeJsonParse(root.localStorage.getItem(LS_XMP), {}, S.isPlainObject) || {};
  }
  function saveMeta() {
    try { root.localStorage.setItem(LS_XMP, JSON.stringify(state.meta)); } catch (e) {}
  }
  function metaFor(id) {
    if (!state.meta[id] || !S.isPlainObject(state.meta[id])) {
      state.meta[id] = { rating: 0, label: '', title: '', description: '', keywords: '' };
    }
    return state.meta[id];
  }

  /* 현재 사진 목록 + 저장된 XMP 메타 + 사진의 픽/제외 플래그를 합쳐 항목 배열 생성 */
  function collectItems() {
    var photos = (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : [];
    var out = [];
    photos.forEach(function (p, i) {
      var m = metaFor(p.id);
      var override = p.override || null;
      var pickStatus = override === 'pick' ? 1 : (override === 'exclude' ? -1 : 0);
      var label = m.label || (pickStatus === 1 ? 'green' : (pickStatus === -1 ? 'red' : ''));
      out.push({
        id: p.id, index: i, name: p.name || 'photo', override: override, pickStatus: pickStatus,
        rating: Number(m.rating) || 0, label: label, title: m.title || '',
        description: m.description || (p.note && !m.description ? p.note : '') || '',
        keywords: m.keywords || '',
        keywordsArr: parseKeywords(m.keywords || ''),
        dateCreated: isoLocal(new Date(p.takenMs || Date.now()))
      });
    });
    state.items = out;
    return out;
  }

  function itemForExport(it) {
    return buildXmp({
      fileName: it.name, rating: it.rating, label: it.label, pickStatus: it.pickStatus,
      title: it.title, description: it.description, keywords: it.keywordsArr, creator: 'latioght',
      dateCreated: it.dateCreated
    });
  }

  /* ---------- UI ---------- */

  function labelOptions(selected) {
    return LABELS.map(function (l) {
      return '<option value="' + esc(l.id) + '"' + (l.id === selected ? ' selected' : '') + '>' + esc(l.name) + '</option>';
    }).join('');
  }

  function render() {
    var box = $('xmpList');
    if (!box) return;
    var items = collectItems();
    if (!items.length) {
      box.innerHTML = '<p class="frame-empty">셀렉 탭에서 사진을 불러오면 여기에 사진별 XMP 메타 편집 줄이 생겨요. 픽/제외 플래그는 사진 카드의 픽·제외 버튼과 항상 연동됩니다.</p>';
      if ($('xmpPreview')) $('xmpPreview').textContent = buildXmp({ fileName: 'sample.CR2', rating: 4, label: 'green', pickStatus: 1, title: '여수 밤바다', description: '별궤적 테스트', keywords: ['여수', '별궤적', 'astro'], creator: 'latioght' });
      if ($('xmpInfo')) $('xmpInfo').textContent = '사진 0장 · 샘플 미리보기';
      updateButtons();
      return;
    }
    if (!state.selectedId || !items.some(function (x) { return x.id === state.selectedId; })) state.selectedId = items[0].id;
    box.innerHTML = items.map(function (it) {
      var on = it.id === state.selectedId;
      var stars = '';
      var starSvg = '<svg class="xmp-star-ic" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l2.7 5.7 6.3.8-4.6 4.3 1.2 6.2L12 17.1 6.4 20l1.2-6.2L3 9.5l6.3-.8z" fill="currentColor"/></svg>';
      for (var s = 1; s <= 5; s++) stars += '<button type="button" class="xmp-star' + (s <= it.rating ? ' is-on' : '') + '" data-xstar="' + s + '" aria-label="별점 ' + s + '">' + starSvg + '</button>';
      return '<article class="xmp-row' + (on ? ' is-on' : '') + '" data-xmp-id="' + esc(it.id) + '">' +
        '<div class="xmp-row-head">' +
        '<b class="xmp-name">' + esc(it.name) + '</b>' +
        '<span class="xmp-flag xmp-flag-' + (it.pickStatus === 1 ? 'pick' : (it.pickStatus === -1 ? 'exc' : 'none')) + '">' +
        (it.pickStatus === 1 ? '픽' : (it.pickStatus === -1 ? '제외' : '플래그 없음')) + '</span>' +
        '</div>' +
        '<div class="xmp-line"><span class="xmp-lbl">별점</span><span class="xmp-stars" data-xfield="rating">' + stars + '</span>' +
        '<button type="button" class="btn btn-sm btn-quiet" data-xstar="0">지움</button></div>' +
        '<div class="xmp-line"><span class="xmp-lbl">컬러 라벨</span><select class="select xmp-sel" data-xfield="label">' + labelOptions(it.label) + '</select></div>' +
        '<div class="xmp-line"><span class="xmp-lbl">제목</span><input class="txt-input xmp-in" type="text" data-xfield="title" value="' + esc(it.title) + '" placeholder="dc:title"></div>' +
        '<div class="xmp-line"><span class="xmp-lbl">설명</span><input class="txt-input xmp-in" type="text" data-xfield="description" value="' + esc(it.description) + '" placeholder="dc:description"></div>' +
        '<div class="xmp-line"><span class="xmp-lbl">키워드</span><input class="txt-input xmp-in" type="text" data-xfield="keywords" value="' + esc(it.keywords) + '" placeholder="쉼표로 구분: 여수, 별궤적, astro"></div>' +
        '</article>';
    }).join('');
    updatePreview();
    updateButtons();
  }

  function updatePreview() {
    var pre = $('xmpPreview');
    if (!pre) return;
    var it = state.items.filter(function (x) { return x.id === state.selectedId; })[0] || state.items[0];
    if (!it) return;
    pre.textContent = itemForExport(it);
    if ($('xmpInfo')) {
      $('xmpInfo').textContent = '사진 ' + state.items.length + '장 · 선택: ' + it.name + ' → ' + xmpName(it.name) +
        ' · 픽 ' + state.items.filter(function (x) { return x.pickStatus === 1; }).length +
        ' · 제외 ' + state.items.filter(function (x) { return x.pickStatus === -1; }).length;
    }
  }

  function updateButtons() {
    var one = $('xmpExportOne'), zip = $('xmpExportZip');
    if (one) one.disabled = !state.items.length;
    if (zip) zip.disabled = !state.items.length;
  }

  function downloadFile(filename, blob) {
    if (root.PSApp && root.PSApp.downloadBlob) { root.PSApp.downloadBlob(filename, blob); return; }
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url; a.download = filename; a.style.display = 'none';
    document.body.appendChild(a); a.click();
    setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} a.remove(); }, 6000);
  }

  function exportOne() {
    collectItems();
    var it = state.items.filter(function (x) { return x.id === state.selectedId; })[0] || state.items[0];
    if (!it) { toast('내보낼 사진이 없어요'); return; }
    var xml = itemForExport(it);
    var fname = xmpName(it.name);
    downloadFile(fname, new Blob([xml], { type: 'application/rdf+xml' }));
    toast(fname + ' 사이드카를 내보냈어요 — 사진과 같은 폴더에 두고 Lightroom에서 메타데이터를 읽어 오세요');
    return { filename: fname, xml: xml };
  }

  async function exportZip() {
    collectItems();
    if (!state.items.length) { toast('내보낼 사진이 없어요'); return null; }
    if (!root.ZipWriter) { toast('ZIP 기능을 불러오지 못했어요'); return null; }
    var entries = [], used = {};
    state.items.forEach(function (it, i) {
      var name = 'XMP/' + xmpName(it.name, i);
      var xml = itemForExport(it);
      entries.push({ name: name, blob: new Blob([xml], { type: 'application/rdf+xml' }) });
      used[name] = true;
    });
    try {
      var zip = await root.ZipWriter.create(entries);
      var fname = 'PhotoSelector_XMP_' + stamp() + '.zip';
      downloadFile(fname, zip.blob);
      toast(state.items.length + '장의 .xmp 사이드카를 ' + fname + ' 로 내보냈어요');
      return { filename: fname, count: entries.length, bytes: zip.size };
    } catch (e) {
      toast((e && e.message) || 'XMP ZIP을 만들지 못했어요');
      return null;
    }
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    loadMeta();

    var list = $('xmpList');
    if (list) {
      list.addEventListener('click', function (ev) {
        var row = ev.target.closest ? ev.target.closest('[data-xmp-id]') : null;
        if (!row) return;
        var id = row.getAttribute('data-xmp-id');
        var starBtn = ev.target.closest ? ev.target.closest('[data-xstar]') : null;
        state.selectedId = id;
        if (starBtn) {
          var val = Number(starBtn.getAttribute('data-xstar')) || 0;
          var m = metaFor(id);
          m.rating = (val > 0 && m.rating === val) ? 0 : val;
          saveMeta();
          render();
          return;
        }
        // 선택 강조만 갱신
        Array.prototype.forEach.call(list.querySelectorAll('[data-xmp-id]'), function (r) {
          var on = r.getAttribute('data-xmp-id') === state.selectedId;
          r.classList.toggle('is-on', on);
        });
        collectItems(); updatePreview();
      });
      var onChange = function (ev) {
        var t = ev.target;
        var row = t.closest ? t.closest('[data-xmp-id]') : null;
        if (!row || !t.getAttribute) return;
        var field = t.getAttribute('data-xfield');
        if (!field || field === 'rating') return;
        var id = row.getAttribute('data-xmp-id');
        var m = metaFor(id);
        m[field] = t.value;
        state.selectedId = id;
        saveMeta();
        collectItems();
        updatePreview();
      };
      list.addEventListener('change', onChange);
      list.addEventListener('input', function (ev) {
        if (ev.target && ev.target.tagName === 'INPUT') onChange(ev);
      });
    }
    var bOne = $('xmpExportOne'); if (bOne) bOne.addEventListener('click', exportOne);
    var bZip = $('xmpExportZip'); if (bZip) bZip.addEventListener('click', exportZip);
    var bRef = $('xmpRefresh'); if (bRef) bRef.addEventListener('click', function () { render(); toast('사진 목록을 새로 읽었어요'); });

    root.addEventListener('ps-tool-shown', function (ev) {
      if (ev && ev.detail && ev.detail.tool === 'xmp') render();
    });
    root.addEventListener('ps-restored', function () {
      if ($('stPanelXmp') && !$('stPanelXmp').hidden) render();
    });
    render();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSXmp = {
    LABELS: LABELS,
    buildXmp: buildXmp,
    escXml: escXml,
    parseKeywords: parseKeywords,
    xmpName: xmpName,
    collectItems: collectItems,
    exportOne: exportOne,
    exportZip: exportZip,
    render: render,
    state: state
  };
})(window);
