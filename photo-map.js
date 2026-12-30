/* PhotoMap (v13) — ⑦ 여수 출사 지도 · GPS 히트맵 (100% 오프라인)
 * - 외부 타일 서버 없이 SVG 로 그리는 여수 해안선/권역 벡터 미니맵 (기준점 여수 34.7604°N, 127.6622°E).
 * - 돌산 · 오동도 · 만성리 · 소호 · 이순신광장 · 웅천 등 주요 기준점 라벨 표시.
 * - EXIF GPS 사진을 거리 기반 클러스터링(기본 0.8km) → 장소별 장수 · 평균 점수 · 베스트 컷 + Google/Naver 지도 링크.
 * - 좌표 투영: 경도 → x, 위도 → y (등장방형 근사, 위도 34.76° 의 cos 를 반영한 캔버스 비율). */
(function (root) {
  'use strict';

  var S = root.PSSafe;
  var esc = S.escHtml;

  /* 지도 범위(여수 시내 + 돌산 + 만성리 + 웅천/소호) */
  var BOUNDS = { latMax: 34.845, latMin: 34.670, lonMin: 127.585, lonMax: 127.835 };
  var MAP_W = 360, MAP_H = 308;   // 0.25° 경도 × cos(34.76°)=0.205 ↔ 0.175° 위도 비율
  var CLUSTER_KM = 0.8;

  /* 주요 기준점 (검색 근거: 여수시 관광 안내 좌표 근사) */
  var LANDMARKS = [
    { id: 'cityhall', name: '여수시청', lat: 34.7604, lon: 127.6622, major: true },
    { id: 'odosan', name: '오동도', lat: 34.7449, lon: 127.7653, major: true },
    { id: 'dolsan', name: '돌산', lat: 34.7100, lon: 127.7700, major: true },
    { id: 'dolsanbridge', name: '돌산대교', lat: 34.7307, lon: 127.7346, major: true },
    { id: 'manseongri', name: '만성리', lat: 34.7772, lon: 127.7448, major: true },
    { id: 'soho', name: '소호', lat: 34.7388, lon: 127.6509, major: true },
    { id: 'leesunsin', name: '이순신광장', lat: 34.7396, lon: 127.7360, major: true },
    { id: 'ungcheon', name: '웅천', lat: 34.7461, lon: 127.6694, major: true },
    { id: 'chungmu', name: '여수충무고', lat: 34.7708, lon: 127.7115, major: false },
    { id: 'yeoseo', name: '여서로타리', lat: 34.7460, lon: 127.6638, major: false },
    { id: 'haeyang', name: '해양공원', lat: 34.7428, lon: 127.7490, major: false }
  ];

  /* 해안선 근사 폴리곤 (경도, 위도) — 오프라인 스타일라이즈드 지도 */
  var LAND = [
    /* 여수 본토(북쪽 내륙 ~ 남쪽 해안) */
    [[127.585, 34.845], [127.805, 34.845], [127.778, 34.812], [127.754, 34.784], [127.746, 34.765], [127.744, 34.751],
     [127.739, 34.742], [127.746, 34.740], [127.737, 34.733], [127.700, 34.727], [127.672, 34.730], [127.655, 34.727],
     [127.639, 34.720], [127.612, 34.712], [127.585, 34.710]],
    /* 돌산도 */
    [[127.736, 34.731], [127.749, 34.740], [127.775, 34.741], [127.800, 34.728], [127.821, 34.705], [127.826, 34.680],
     [127.800, 34.671], [127.769, 34.679], [127.745, 34.699], [127.729, 34.719]],
    /* 오동도 (작은 섬) */
    [[127.758, 34.747], [127.765, 34.750], [127.772, 34.747], [127.772, 34.742], [127.764, 34.740], [127.757, 34.743]]
  ];

  var state = { inited: false, clusters: [], selected: null, gpsCount: 0, total: 0 };

  function $(id) { return document.getElementById(id); }
  function toast(msg) { try { if (root.PSApp && root.PSApp.toast) root.PSApp.toast(msg); } catch (e) {} }

  /* 위경도 → SVG 좌표 */
  function project(lat, lon) {
    var x = (lon - BOUNDS.lonMin) / (BOUNDS.lonMax - BOUNDS.lonMin) * MAP_W;
    var y = (BOUNDS.latMax - lat) / (BOUNDS.latMax - BOUNDS.latMin) * MAP_H;
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 };
  }

  /* 두 좌표 사이 거리(km) — 하버사인 */
  function distKm(lat1, lon1, lat2, lon2) {
    var R = 6371, rad = Math.PI / 180;
    var dLat = (lat2 - lat1) * rad, dLon = (lon2 - lon1) * rad;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(lat1 * rad) * Math.cos(lat2 * rad) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
    return 2 * R * Math.asin(Math.min(1, Math.sqrt(a)));
  }

  function exifOf(p) {
    if (!p) return null;
    if (p.exif && p.exif.found) return p.exif;
    if (p.raw && p.raw.exif && p.raw.exif.found) return p.raw.exif;
    return null;
  }
  function gpsOf(p) {
    var ex = exifOf(p);
    if (ex && ex.gps && isFinite(ex.gps.lat) && isFinite(ex.gps.lon)) return ex.gps;
    return null;
  }
  function scoreOf(p) {
    return (p && p.scores && p.scores.total != null) ? p.scores.total : ((p && p.total) || 0);
  }

  /* 지도 안의 사진 포인트 수집 */
  function collect(photos) {
    photos = Array.isArray(photos) ? photos : [];
    var pts = [];
    photos.forEach(function (p) {
      var g = gpsOf(p);
      if (!g) return;
      pts.push({ lat: Number(g.lat), lon: Number(g.lon), place: g.place || '', id: p.id, name: p.name || '', total: scoreOf(p), thumb: p.thumb || '' });
    });
    return pts;
  }

  /* 거리 기반 그리디 클러스터링 — 0.8km 안이면 같은 장소 묶음 */
  function cluster(pts, thresholdKm) {
    var thr = thresholdKm || CLUSTER_KM;
    var groups = [];
    pts.forEach(function (pt) {
      var hit = null;
      for (var i = 0; i < groups.length; i++) {
        if (distKm(groups[i].lat, groups[i].lon, pt.lat, pt.lon) <= thr) { hit = groups[i]; break; }
      }
      if (!hit) { hit = { lat: pt.lat, lon: pt.lon, members: [] }; groups.push(hit); }
      hit.members.push(pt);
      var n = hit.members.length;
      hit.lat = hit.lat + (pt.lat - hit.lat) / n;
      hit.lon = hit.lon + (pt.lon - hit.lon) / n;
    });
    groups.forEach(function (g) {
      var count = g.members.length, sum = 0, best = null, placeVotes = {};
      g.members.forEach(function (m) {
        sum += m.total;
        if (!best || m.total > best.total) best = m;
        if (m.place) placeVotes[m.place] = (placeVotes[m.place] || 0) + 1;
      });
      // 장소 이름: 사진에 적힌 장소(place) 우선 → 가장 가까운 기준점(2.5km) → 좌표
      var voted = Object.keys(placeVotes).sort(function (a, b) { return placeVotes[b] - placeVotes[a]; })[0];
      var nearest = null, nd = 2.5;
      LANDMARKS.forEach(function (lm) { var d = distKm(g.lat, g.lon, lm.lat, lm.lon); if (d < nd) { nd = d; nearest = lm; } });
      var name = voted || (nearest ? nearest.name + ' 부근' : g.lat.toFixed(3) + '°N, ' + g.lon.toFixed(3) + '°E');
      g.count = count;
      g.avg = Math.round(sum / count * 10) / 10;
      g.best = best;
      g.bestName = best ? best.name : '';
      g.bestTotal = best ? best.total : 0;
      g.placeName = name;
      g.distToLandmark = nearest ? Math.round(nd * 100) / 100 : null;
      g.googleUrl = 'https://www.google.com/maps?q=' + g.lat.toFixed(6) + ',' + g.lon.toFixed(6);
      g.naverUrl = 'https://map.naver.com/p?c=' + g.lon.toFixed(6) + ',' + g.lat.toFixed(6) + ',16';
      g.ids = g.members.map(function (m) { return m.id; });
    });
    groups.sort(function (a, b) { return b.count - a.count || b.avg - a.avg; });
    return groups;
  }

  function clusterColor(avg) {
    if (avg >= 80) return '#378EF0';
    if (avg >= 65) return '#31A8FF';
    if (avg >= 50) return '#F5A623';
    return '#E06C75';
  }

  /* ---------- SVG 지도 ---------- */
  function mapSvg(clusters, selectedIdx) {
    var h = '<svg viewBox="0 0 ' + MAP_W + ' ' + MAP_H + '" class="map-svg" role="img" aria-label="여수 출사 지도 — 기준점 여수 34.7604N 127.6622E">';
    h += '<defs><radialGradient id="mapHeat" cx="50%" cy="50%" r="50%"><stop offset="0%" stop-color="#FFFFFF" stop-opacity=".55"/><stop offset="100%" stop-color="#FFFFFF" stop-opacity="0"/></radialGradient></defs>';
    h += '<rect x="0" y="0" width="' + MAP_W + '" height="' + MAP_H + '" fill="#0C1B29" rx="4"/>';
    // 경위선 격자 (0.05° 간격)
    var gx, gy, i;
    for (i = 0; i <= 5; i++) {
      gx = Math.round(i / 5 * MAP_W);
      h += '<line x1="' + gx + '" y1="0" x2="' + gx + '" y2="' + MAP_H + '" stroke="#FFFFFF" stroke-opacity=".05" stroke-width="1"/>';
    }
    for (i = 0; i <= 4; i++) {
      gy = Math.round(i / 4 * MAP_H);
      h += '<line x1="0" y1="' + gy + '" x2="' + MAP_W + '" y2="' + gy + '" stroke="#FFFFFF" stroke-opacity=".05" stroke-width="1"/>';
    }
    // 육지 폴리곤
    LAND.forEach(function (poly) {
      var d = poly.map(function (pt, k) { var p = project(pt[1], pt[0]); return (k ? 'L' : 'M') + p.x + ' ' + p.y; }).join(' ') + ' Z';
      h += '<path d="' + d + '" fill="#243442" stroke="#3D5668" stroke-width="1" stroke-linejoin="round"/>';
    });
    // 사진 클러스터(히트맵) 원 — 원 안에 장수, 선택된 곳만 이름표
    var pos = clusters.map(function (g) {
      var p = project(g.lat, g.lon);
      return { x: p.x, y: p.y, r: Math.min(22, 7 + Math.sqrt(g.count) * 4.2) };
    });
    function clusterNear(lat, lon) {
      for (var k = 0; k < clusters.length; k++) if (distKm(clusters[k].lat, clusters[k].lon, lat, lon) < 0.45) return k;
      return -1;
    }
    clusters.forEach(function (g, gi) {
      var p = pos[gi];
      if (p.x < -10 || p.x > MAP_W + 10 || p.y < -10 || p.y > MAP_H + 10) return;
      var col = clusterColor(g.avg);
      var sel = gi === selectedIdx;
      h += '<g class="map-cluster' + (sel ? ' is-sel' : '') + '" data-cluster="' + gi + '" transform="translate(' + p.x + ',' + p.y + ')" role="button" tabindex="0" aria-label="' + esc(g.placeName + ' ' + g.count + '장 평균 ' + g.avg + '점') + '">';
      h += '<circle r="' + (p.r + 5) + '" fill="url(#mapHeat)"/>';
      if (sel) h += '<circle r="' + (p.r + 4) + '" fill="none" stroke="#FFFFFF" stroke-width="1.4" stroke-dasharray="3 2"/>';
      h += '<circle r="' + p.r + '" fill="' + col + '" fill-opacity=".92" stroke="#0C1B29" stroke-width="1.4"/>';
      h += '<text y="3.6" text-anchor="middle" font-size="10.5" font-weight="800" fill="#FFFFFF" font-family="Inter, monospace">' + g.count + '</text>';
      h += '</g>';
    });
    // 기준점 라벨 — 클러스터와 겹치는 기준점은 점을 생략하고 원 위쪽에 이름을 올린다 (겹침 방지)
    LANDMARKS.forEach(function (lm) {
      var p = project(lm.lat, lm.lon);
      var ci = clusterNear(lm.lat, lm.lon);
      var anchor = p.x > MAP_W - 40 ? 'end' : (p.x < 30 ? 'start' : 'middle');
      var lx = anchor === 'end' ? p.x - 4 : (anchor === 'start' ? p.x + 4 : p.x);
      var ly;
      if (ci >= 0) {
        // 원 위쪽에 이름을 올리되, 다른 기준점 이름과 겹치면 원 아래쪽으로 내린다
        var above = p.y - (pos[ci].r + 8);
        var blocked = LANDMARKS.some(function (o) {
          if (o === lm) return false;
          var op = project(o.lat, o.lon);
          return Math.abs(op.x - p.x) < 34 && Math.abs((op.y + (o.major ? -6 : 12)) - above) < 12;
        });
        ly = blocked ? (p.y + pos[ci].r + 13) : above;
      } else {
        ly = p.y + (lm.major ? -6 : 12);
      }
      if (ci < 0) h += '<circle cx="' + p.x + '" cy="' + p.y + '" r="' + (lm.major ? 2.4 : 1.8) + '" fill="' + (lm.major ? '#B9C7D3' : '#7E93A4') + '"/>';
      h += '<text x="' + lx + '" y="' + ly + '" text-anchor="' + anchor + '" font-size="' + (lm.major ? 10 : 8.5) + '" font-weight="' + (lm.major ? 700 : 500) + '" fill="' + (lm.major ? '#E8EEF4' : '#9FB0BF') + '" font-family="Inter, Noto Sans KR, sans-serif" stroke="#0C1B29" stroke-width="2.4" paint-order="stroke">' + esc(lm.name) + '</text>';
    });
    // 선택된 클러스터의 장소 이름 (원 옆이 아니라 위쪽에, 기준점 라벨과 겹치면 지도 아래 카드로 안내)
    if (selectedIdx != null && clusters[selectedIdx]) {
      var sg = clusters[selectedIdx], sp = pos[selectedIdx];
      var near = LANDMARKS.some(function (lm) { return clusterNear(lm.lat, lm.lon) === selectedIdx && distKm(lm.lat, lm.lon, sg.lat, sg.lon) < 0.25; });
      if (!near) {
        var sanch = sp.x > MAP_W - 55 ? 'end' : (sp.x < 55 ? 'start' : 'middle');
        h += '<text x="' + sp.x + '" y="' + Math.max(12, sp.y - (sp.r + 7)) + '" text-anchor="' + sanch + '" font-size="10" font-weight="800" fill="#FFFFFF" font-family="Inter, Noto Sans KR, sans-serif" stroke="#0C1B29" stroke-width="2.6" paint-order="stroke">' + esc(sg.placeName.slice(0, 16)) + '</text>';
      }
    }
    // 나침반 · 스케일 표시
    h += '<text x="' + (MAP_W - 8) + '" y="14" text-anchor="end" font-size="9" fill="#7E93A4" font-family="Inter, sans-serif">N ↑ · 여수 34.7604°N 127.6622°E</text>';
    h += '<text x="8" y="' + (MAP_H - 7) + '" font-size="8.5" fill="#6E8294" font-family="Inter, sans-serif">오프라인 벡터 미니맵 · 타일 서버 미사용</text>';
    h += '</svg>';
    return h;
  }

  function placeCardsHtml(clusters, selectedIdx) {
    if (!clusters.length) return '<p class="map-empty">GPS 좌표가 있는 사진이 아직 없어요. EXIF GPS 가 있는 사진을 불러오거나, 상세에서 촬영 장소(GPS)를 기록하면 여기에 히트맵이 그려집니다.</p>';
    var h = '';
    clusters.forEach(function (g, gi) {
      var sel = gi === selectedIdx;
      h += '<article class="map-place' + (sel ? ' is-sel' : '') + '" data-place="' + gi + '">';
      h += '<div class="mp-head"><span class="mp-dot" style="background:' + clusterColor(g.avg) + '"></span><b class="mp-name">' + esc(g.placeName) + '</b><span class="mp-count mono">' + g.count + '장</span><span class="mp-avg mono">평균 ' + g.avg + '점</span></div>';
      h += '<p class="mp-meta mono">' + g.lat.toFixed(4) + '°N, ' + g.lon.toFixed(4) + '°E' + (g.distToLandmark != null ? ' · 기준점 ' + g.distToLandmark + 'km' : '') + '</p>';
      h += '<p class="mp-best">베스트 컷: <b>' + esc(String(g.bestName || '—').slice(0, 28)) + '</b> <span class="mono">' + Math.round(g.bestTotal) + '점</span></p>';
      h += '<div class="mp-links"><a class="mp-link" href="' + esc(g.googleUrl) + '" target="_blank" rel="noopener noreferrer">Google 지도 열기 ↗</a><a class="mp-link" href="' + esc(g.naverUrl) + '" target="_blank" rel="noopener noreferrer">Naver 지도 열기 ↗</a></div>';
      h += '</article>';
    });
    return h;
  }

  function render() {
    if (!state.inited) return;
    var photos = (root.PSApp && root.PSApp.getAllPhotos) ? root.PSApp.getAllPhotos() : [];
    var pts = collect(photos);
    var clusters = cluster(pts);
    state.total = photos.length;
    state.gpsCount = pts.length;
    state.clusters = clusters;
    if (state.selected != null && state.selected >= clusters.length) state.selected = null;
    var box = $('mapSvgBox');
    if (box) box.innerHTML = mapSvg(clusters, state.selected);
    var places = $('mapPlaces');
    if (places) places.innerHTML = placeCardsHtml(clusters, state.selected);
    var info = $('mapInfo');
    if (info) info.textContent = '사진 ' + photos.length + '장 중 GPS 좌표 ' + pts.length + '장 · 장소 ' + clusters.length + '곳 (반경 ' + CLUSTER_KM + 'km 클러스터링) · 여수 기준 34.7604°N, 127.6622°E';
  }

  function selectCluster(idx) {
    if (idx == null || idx < 0 || idx >= state.clusters.length) state.selected = null;
    else state.selected = (state.selected === idx) ? null : idx;
    render();
    var sel = state.selected != null ? state.clusters[state.selected] : null;
    if (sel) {
      var card = document.querySelector('#mapPlaces [data-place="' + state.selected + '"]');
      if (card && card.scrollIntoView) { try { card.scrollIntoView({ block: 'nearest' }); } catch (e) {} }
    }
  }

  function bind() {
    if (state.inited) return;
    state.inited = true;
    var btn = $('mapRefresh');
    if (btn) btn.addEventListener('click', function () { render(); toast('여수 출사 지도를 새로고침했어요'); });
    var box = $('mapSvgBox');
    if (box) box.addEventListener('click', function (ev) {
      var g = ev.target.closest ? ev.target.closest('[data-cluster]') : null;
      if (g) selectCluster(Number(g.getAttribute('data-cluster')));
    });
    var places = $('mapPlaces');
    if (places) places.addEventListener('click', function (ev) {
      if (ev.target.closest && ev.target.closest('a')) return;
      var card = ev.target.closest ? ev.target.closest('[data-place]') : null;
      if (card) selectCluster(Number(card.getAttribute('data-place')));
    });
    root.addEventListener('ps-tool-shown', function (ev) { if (ev && ev.detail && ev.detail.tool === 'map') render(); });
    root.addEventListener('ps-restored', function () { if (state.clusters.length) render(); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bind);
  else bind();

  root.PSPhotoMap = {
    BOUNDS: BOUNDS,
    LANDMARKS: LANDMARKS,
    LAND: LAND,
    CLUSTER_KM: CLUSTER_KM,
    MAP_W: MAP_W, MAP_H: MAP_H,
    project: project,
    distKm: distKm,
    collect: collect,
    cluster: cluster,
    render: render,
    selectCluster: selectCluster,
    state: state
  };
})(window);
