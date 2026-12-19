// Shared dynamic GIS geometry, geofence, Dijkstra shortest-path routing, and work resolver.
// Supports multi-college institution-owned campus maps in both Node.js and browser ESM/global.

(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.NAV_CAMPUS = factory();
  }
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const DEFAULT_CONFIG = {
    slug: 'horizon',
    name: 'Horizon Institute of Technology',
    shortName: 'Horizon Campus',
    mapWidth: 1000,
    mapHeight: 700,
    metersPerUnit: 0.6,
    originLat: 12.9716,
    originLng: 77.5946,
    boundaryPolygon: [
      { x: 95, y: 55 },
      { x: 905, y: 55 },
      { x: 940, y: 200 },
      { x: 940, y: 615 },
      { x: 640, y: 655 },
      { x: 500, y: 668 },
      { x: 360, y: 655 },
      { x: 70, y: 615 },
      { x: 70, y: 200 },
    ],
    deadZones: [
      { id: 'dz-library', name: 'Library Lower Arcade (Low Signal Zone)', x: 260, y: 390, radius: 78 },
      { id: 'dz-eng-basement', name: 'Engineering Lab Basement (Dead Zone)', x: 760, y: 220, radius: 75 },
    ],
  };

  function gpsToMap(lat, lng, config = DEFAULT_CONFIG) {
    const originLat = config.originLat ?? DEFAULT_CONFIG.originLat;
    const originLng = config.originLng ?? DEFAULT_CONFIG.originLng;
    const mapWidth = config.mapWidth ?? 1000;
    const mapHeight = config.mapHeight ?? 700;
    const metersPerUnit = config.metersPerUnit ?? 0.6;
    const metersPerDegLat = 111320;
    const metersPerDegLng = 111320 * Math.cos((originLat * Math.PI) / 180);
    const dxMeters = (lng - originLng) * metersPerDegLng;
    const dyMeters = (originLat - lat) * metersPerDegLat;
    return {
      x: mapWidth / 2 + dxMeters / metersPerUnit,
      y: mapHeight / 2 + dyMeters / metersPerUnit,
    };
  }

  function mapToGps(x, y, config = DEFAULT_CONFIG) {
    const originLat = config.originLat ?? DEFAULT_CONFIG.originLat;
    const originLng = config.originLng ?? DEFAULT_CONFIG.originLng;
    const mapWidth = config.mapWidth ?? 1000;
    const mapHeight = config.mapHeight ?? 700;
    const metersPerUnit = config.metersPerUnit ?? 0.6;
    const metersPerDegLat = 111320;
    const metersPerDegLng = 111320 * Math.cos((originLat * Math.PI) / 180);
    const dxMeters = (x - mapWidth / 2) * metersPerUnit;
    const dyMeters = (y - mapHeight / 2) * metersPerUnit;
    return {
      lat: Number((originLat - dyMeters / metersPerDegLat).toFixed(6)),
      lng: Number((originLng + dxMeters / metersPerDegLng).toFixed(6)),
    };
  }

  function isInsideCampus(x, y, config = DEFAULT_CONFIG) {
    const poly = config.boundaryPolygon || DEFAULT_CONFIG.boundaryPolygon;
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const xi = poly[i].x;
      const yi = poly[i].y;
      const xj = poly[j].x;
      const yj = poly[j].y;
      const intersect =
        yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function getDeadZoneAt(x, y, config = DEFAULT_CONFIG) {
    const zones = config.deadZones || [];
    for (const dz of zones) {
      const dist = Math.hypot(x - dz.x, y - dz.y);
      if (dist <= dz.radius) return dz;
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

    let totalUnits = 0;
    for (let i = 1; i < points.length; i++) {
      totalUnits += Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    }
    const distanceMeters = Math.round(totalUnits * (config.metersPerUnit ?? 0.6));
    const walkMinutes = Math.max(1, Math.round(distanceMeters / 72));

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
        'work', 'office', 'room', 'block', 'cell', 'center',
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
          room: `${bestMatch.room} (Suggested for your work)`,
          workRangeRadius: bestMatch.workRangeRadius || 125,
          isCustom: true,
        };
      }
    }

    const fallbackBldg =
      buildings.find((b) => b.id === 'admin_block') ||
      buildings.find((b) => b.id !== 'main_gate') ||
      buildings[0];

    return {
      id: `custom-${Date.now()}`,
      title: (workText || 'General Campus Visit').trim(),
      buildingId: fallbackBldg ? fallbackBldg.id : 'main_gate',
      category: 'Custom Work',
      room: fallbackBldg ? `${fallbackBldg.shortLabel} — Visitor Help Desk` : 'Visitor Desk',
      workRangeRadius: 125,
      isCustom: true,
    };
  }

  return {
    DEFAULT_CONFIG,
    gpsToMap,
    mapToGps,
    isInsideCampus,
    getDeadZoneAt,
    computeRoute,
    resolveWorkSelection,
  };
});
