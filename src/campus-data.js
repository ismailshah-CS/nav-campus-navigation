// Shared Web Mercator GIS geometry, IIT Bombay geofence, Dijkstra shortest-path routing,
// office-hours time limitation, and work resolver.
// Identical in Node.js and browser.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NAV_CAMPUS = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const DEFAULT_CONFIG = {
    slug: 'iitb',
    name: 'Indian Institute of Technology Bombay',
    shortName: 'IIT Bombay',
    welcomeTitle: 'Welcome to IIT Bombay',
    welcomeSubtitle: 'Namaste! Please allow your location and camera to take a quick selfie and get accurate campus directions.',
    contactInfo: 'IIT Bombay Main Gate Security & Visitor Help Desk • Powai, Mumbai 400076',
    officeStart: '09:00',
    officeEnd: '18:00',
    timezone: 'Asia/Kolkata',
    mapWidth: 1000,
    mapHeight: 700,
    // Exact Web Mercator center & zoom matching OpenStreetMap / Google Maps tiles
    originLat: 19.1315,
    originLng: 72.9146,
    tileZoom: 16,
    boundaryPolygon: [],
    deadZones: [],
  };

  function worldPx(lat, lng, zoom) {
    const scale = 256 * Math.pow(2, zoom);
    const x = ((lng + 180) / 360) * scale;
    const sinLat = Math.sin((lat * Math.PI) / 180);
    const clamped = Math.min(Math.max(sinLat, -0.9999), 0.9999);
    const y = (0.5 - Math.log((1 + clamped) / (1 - clamped)) / (4 * Math.PI)) * scale;
    return { x, y };
  }

  function worldPxToLatLng(wx, wy, zoom) {
    const scale = 256 * Math.pow(2, zoom);
    const lng = (wx / scale) * 360 - 180;
    const n = Math.PI - (2 * Math.PI * wy) / scale;
    const lat = (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
    return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
  }

  function gpsToMap(lat, lng, config = DEFAULT_CONFIG) {
    const z = config.tileZoom ?? 16;
    const W = config.mapWidth ?? 1000;
    const H = config.mapHeight ?? 700;
    const center = worldPx(config.originLat ?? DEFAULT_CONFIG.originLat, config.originLng ?? DEFAULT_CONFIG.originLng, z);
    const pt = worldPx(lat, lng, z);
    return {
      x: W / 2 + (pt.x - center.x),
      y: H / 2 + (pt.y - center.y),
    };
  }

  function mapToGps(x, y, config = DEFAULT_CONFIG) {
    const z = config.tileZoom ?? 16;
    const W = config.mapWidth ?? 1000;
    const H = config.mapHeight ?? 700;
    const center = worldPx(config.originLat ?? DEFAULT_CONFIG.originLat, config.originLng ?? DEFAULT_CONFIG.originLng, z);
    return worldPxToLatLng(center.x + (x - W / 2), center.y + (y - H / 2), z);
  }

  function metersPerPixel(lat, zoom) {
    return (156543.03392 * Math.cos((lat * Math.PI) / 180)) / Math.pow(2, zoom);
  }

  function isInsideCampus(x, y, config = DEFAULT_CONFIG) {
    const poly = config.boundaryPolygon || [];
    if (poly.length < 3) return x >= 40 && x <= 960 && y >= 30 && y <= 670;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x;
      const yi = poly[i].y;
      const xj = poly[j].x;
      const yj = poly[j].y;
      const intersect = yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function getDeadZoneAt(x, y, config = DEFAULT_CONFIG) {
    for (const dz of config.deadZones || []) {
      if (Math.hypot(x - dz.x, y - dz.y) <= dz.radius) return dz;
    }
    return null;
  }

  function getNearestGraphNode(x, y, graphNodes) {
    let bestId = Object.keys(graphNodes)[0] || 'main_gate';
    let bestDist = Infinity;
    for (const [id, pt] of Object.entries(graphNodes)) {
      const d = Math.hypot(x - pt.x, y - pt.y);
      if (d < bestDist) {
        bestDist = d;
        bestId = id;
      }
    }
    return bestId;
  }

  function computeRoute(startX, startY, targetBuildingId, campusData) {
    const graphNodes = (campusData && campusData.graphNodes) || {};
    const graphEdges = (campusData && campusData.graphEdges) || [];
    const buildings = (campusData && campusData.buildings) || [];
    const config = (campusData && campusData.config) || DEFAULT_CONFIG;

    const targetBldg = buildings.find((b) => b.id === targetBuildingId);
    let targetNodeId = graphNodes[targetBuildingId] ? targetBuildingId : null;
    if (!targetNodeId && targetBldg) {
      targetNodeId = getNearestGraphNode(targetBldg.x, targetBldg.y, graphNodes);
    }
    if (!targetNodeId) {
      targetNodeId = Object.keys(graphNodes)[0] || 'main_gate';
    }

    const startNodeId = getNearestGraphNode(startX, startY, graphNodes);
    const adj = {};
    for (const id of Object.keys(graphNodes)) adj[id] = [];
    for (const [a, b] of graphEdges) {
      if (!graphNodes[a] || !graphNodes[b]) continue;
      const w = Math.hypot(graphNodes[a].x - graphNodes[b].x, graphNodes[a].y - graphNodes[b].y);
      adj[a].push({ id: b, w });
      adj[b].push({ id: a, w });
    }

    const dist = {};
    const prev = {};
    const visited = new Set();
    for (const id of Object.keys(graphNodes)) dist[id] = Infinity;
    dist[startNodeId] = 0;

    while (true) {
      let u = null;
      let best = Infinity;
      for (const id of Object.keys(graphNodes)) {
        if (!visited.has(id) && dist[id] < best) {
          best = dist[id];
          u = id;
        }
      }
      if (!u || u === targetNodeId) break;
      visited.add(u);
      for (const edge of adj[u] || []) {
        const alt = dist[u] + edge.w;
        if (alt < dist[edge.id]) {
          dist[edge.id] = alt;
          prev[edge.id] = u;
        }
      }
    }

    const nodePath = [];
    let curr = targetNodeId;
    while (curr) {
      nodePath.unshift(curr);
      curr = prev[curr];
    }

    const points = [{ x: startX, y: startY }];
    for (const nid of nodePath) {
      const pt = graphNodes[nid];
      if (!pt) continue;
      const last = points[points.length - 1];
      if (Math.hypot(pt.x - last.x, pt.y - last.y) > 4) {
        points.push({ x: pt.x, y: pt.y, nodeId: nid });
      }
    }
    if (targetBldg) {
      const last = points[points.length - 1];
      if (Math.hypot(targetBldg.x - last.x, targetBldg.y - last.y) > 6 && !graphNodes[targetBldg.id]) {
        points.push({ x: targetBldg.x, y: targetBldg.y, nodeId: targetBldg.id });
      }
    }

    let totalPx = 0;
    for (let i = 1; i < points.length; i++) {
      totalPx += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    const mpp = metersPerPixel(config.originLat ?? DEFAULT_CONFIG.originLat, config.tileZoom ?? 16);
    const distanceMeters = Math.round(totalPx * mpp);
    const walkMinutes = Math.max(1, Math.round(distanceMeters / 75));

    return { startNodeId, targetNodeId, points, distanceMeters, walkMinutes };
  }

  function resolveWorkSelection(workText, workId, campusData) {
    const workOptions = (campusData && campusData.workOptions) || [];
    const buildings = (campusData && campusData.buildings) || [];

    if (workId) {
      const found = workOptions.find((w) => w.id === workId);
      if (found) return { ...found, isCustom: false };
    }
    const query = (workText || '').trim().toLowerCase();
    if (query) {
      const exact = workOptions.find((w) => w.title.toLowerCase() === query);
      if (exact) return { ...exact, isCustom: false };

      const stopWords = new Set([
        'the', 'and', 'for', 'with', 'about', 'from', 'meet', 'visit',
        'work', 'office', 'room', 'block', 'cell', 'center', 'dept', 'department',
      ]);
      let bestMatch = null;
      let bestScore = 0;
      const words = query.split(/[^a-z0-9]+/).filter((t) => t.length > 2 && !stopWords.has(t));

      for (const opt of workOptions) {
        let score = 0;
        const bldg = buildings.find((b) => b.id === opt.buildingId);
        const bldgHay = `${bldg ? bldg.shortLabel : ''} ${bldg ? bldg.name : ''}`.toLowerCase();
        const titleHay = `${opt.title} ${opt.category}`.toLowerCase();
        const kwHay = `${opt.keywords || ''}`.toLowerCase();
        for (const w of words) {
          if (bldgHay.includes(w)) score += 5;
          else if (titleHay.includes(w)) score += 3;
          else if (kwHay.includes(w)) score += 2;
        }
        if (score > bestScore) {
          bestScore = score;
          bestMatch = opt;
        }
      }

      if (bestMatch && bestScore > 0) {
        return {
          id: `custom-${Date.now()}`,
          title: workText.trim(),
          buildingId: bestMatch.buildingId,
          category: 'Custom Work',
          room: `${bestMatch.room} (Suggested)`,
          workRangeRadius: bestMatch.workRangeRadius || 105,
          isCustom: true,
        };
      }
    }

    const fallbackBldg =
      buildings.find((b) => b.id === 'main_building') ||
      buildings.find((b) => b.id !== 'main_gate') ||
      buildings[0];

    return {
      id: `custom-${Date.now()}`,
      title: (workText || 'General Campus Visit').trim(),
      buildingId: fallbackBldg ? fallbackBldg.id : 'main_gate',
      category: 'Custom Work',
      room: fallbackBldg ? `${fallbackBldg.shortLabel} — Help Desk` : 'Visitor Desk',
      workRangeRadius: 105,
      isCustom: true,
    };
  }

  // Office Hours time-limitation check (e.g., 09:00 to 18:00 in campus timezone)
  function getTimePartsInZone(date, timeZone) {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timeZone || 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(date);
    const map = {};
    for (const p of parts) map[p.type] = p.value;
    const hh = map.hour === '24' ? '00' : map.hour;
    return {
      dateStr: `${map.year}-${map.month}-${map.day}`,
      minutes: Number(hh) * 60 + Number(map.minute),
      timeStr: `${hh}:${map.minute}`,
    };
  }

  function parseHhMm(str, fallbackMins) {
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(str || '').trim());
    if (!m) return fallbackMins;
    return Number(m[1]) * 60 + Number(m[2]);
  }

  function isSessionExpiredByOfficeHours(entryIso, config = DEFAULT_CONFIG, nowDate = new Date()) {
    const tz = config.timezone || 'Asia/Kolkata';
    const startMins = parseHhMm(config.officeStart || '09:00', 540);
    const endMins = parseHhMm(config.officeEnd || '18:00', 1080);

    const entryParts = getTimePartsInZone(new Date(entryIso), tz);
    const nowParts = getTimePartsInZone(nowDate, tz);

    // Different day -> expired, must re-fill form
    if (entryParts.dateStr !== nowParts.dateStr) return true;
    // Past office closing hours -> expired, must re-fill form
    if (nowParts.minutes >= endMins) return true;
    // Entered before office hours opened and now in a different window? Still enforce endMins
    if (nowParts.minutes < startMins && entryParts.minutes >= startMins) return true;
    return false;
  }

  function isWithinOfficeHours(config = DEFAULT_CONFIG, nowDate = new Date()) {
    const tz = config.timezone || 'Asia/Kolkata';
    const startMins = parseHhMm(config.officeStart || '09:00', 540);
    const endMins = parseHhMm(config.officeEnd || '18:00', 1080);
    const nowParts = getTimePartsInZone(nowDate, tz);
    return {
      within: nowParts.minutes >= startMins && nowParts.minutes < endMins,
      currentTime: nowParts.timeStr,
      officeStart: config.officeStart || '09:00',
      officeEnd: config.officeEnd || '18:00',
    };
  }

  return {
    DEFAULT_CONFIG,
    worldPx,
    gpsToMap,
    mapToGps,
    metersPerPixel,
    isInsideCampus,
    getDeadZoneAt,
    computeRoute,
    resolveWorkSelection,
    isSessionExpiredByOfficeHours,
    isWithinOfficeHours,
  };
});
