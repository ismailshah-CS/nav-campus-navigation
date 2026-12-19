// IIT Bombay Web Mercator Slippy Tile + Custom Map + Accurate Route Tail + Offline PNG Snippet Engine
(function (root) {
  const customImageCache = new Map();
  const tileCache = new Map(); // "z/x/y" -> { img, loaded, failed }

  function getCachedImage(src, onReady) {
    if (!src) return null;
    const entry = customImageCache.get(src);
    if (entry) return entry.loaded ? entry.img : null;
    const img = new Image();
    const record = { img, loaded: false };
    customImageCache.set(src, record);
    img.onload = () => {
      record.loaded = true;
      if (typeof onReady === 'function') onReady();
    };
    img.src = src;
    return null;
  }

  function getTileImage(z, tx, ty, onReady) {
    const key = `${z}/${tx}/${ty}`;
    const existing = tileCache.get(key);
    if (existing) return existing.loaded ? existing.img : null;

    const img = new Image();
    img.crossOrigin = 'anonymous';
    const record = { img, loaded: false, failed: false };
    tileCache.set(key, record);

    img.onload = () => {
      record.loaded = true;
      if (typeof onReady === 'function') onReady();
    };
    img.onerror = () => {
      if (!record.failed) {
        record.failed = true;
        // Fallback tile mirror (Esri World Topo Map)
        img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Topo_Map/MapServer/tile/${z}/${ty}/${tx}`;
      }
    };
    img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/${z}/${ty}/${tx}`;
    return null;
  }

  function worldPx(lat, lng, zoom) {
    const scale = 256 * Math.pow(2, zoom);
    const x = ((lng + 180) / 360) * scale;
    const sinLat = Math.sin((lat * Math.PI) / 180);
    const clamped = Math.min(Math.max(sinLat, -0.9999), 0.9999);
    const y = (0.5 - Math.log((1 + clamped) / (1 - clamped)) / (4 * Math.PI)) * scale;
    return { x, y };
  }

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function drawRouteChevrons(ctx, points, spacing = 34) {
    if (!points || points.length < 2) return;
    ctx.save();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 2.2;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    for (let i = 1; i < points.length; i++) {
      const ax = points[i - 1].x;
      const ay = points[i - 1].y;
      const bx = points[i].x;
      const by = points[i].y;
      const segLen = Math.hypot(bx - ax, by - ay);
      if (segLen < 16) continue;
      const angle = Math.atan2(by - ay, bx - ax);
      const steps = Math.floor(segLen / spacing);
      for (let s = 1; s <= steps; s++) {
        const t = s / (steps + 1);
        const cx = ax + (bx - ax) * t;
        const cy = ay + (by - ay) * t;
        ctx.save();
        ctx.translate(cx, cy);
        ctx.rotate(angle);
        ctx.beginPath();
        ctx.moveTo(-4, -3.5);
        ctx.lineTo(2, 0);
        ctx.lineTo(-4, 3.5);
        ctx.stroke();
        ctx.restore();
      }
    }
    ctx.restore();
  }

  function drawVectorOfflineFallback(ctx, config) {
    const W = config.mapWidth || 1000;
    const H = config.mapHeight || 700;
    ctx.fillStyle = '#eef2f6';
    ctx.fillRect(0, 0, W, H);

    ctx.strokeStyle = 'rgba(148, 163, 184, 0.25)';
    ctx.lineWidth = 1;
    for (let gx = 0; gx <= W; gx += 125) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, H);
      ctx.stroke();
    }
    for (let gy = 0; gy <= H; gy += 125) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(W, gy);
      ctx.stroke();
    }
  }

  function drawMercatorTiles(ctx, config, onReady) {
    const z = config.tileZoom ?? 16;
    const W = config.mapWidth || 1000;
    const H = config.mapHeight || 700;
    const centerWorld = worldPx(config.originLat ?? 19.1315, config.originLng ?? 72.9146, z);

    const topLeftWorldX = centerWorld.x - W / 2;
    const topLeftWorldY = centerWorld.y - H / 2;

    const minTileX = Math.floor(topLeftWorldX / 256);
    const maxTileX = Math.floor((topLeftWorldX + W) / 256);
    const minTileY = Math.floor(topLeftWorldY / 256);
    const maxTileY = Math.floor((topLeftWorldY + H) / 256);
    const maxIndex = Math.pow(2, z);

    for (let tx = minTileX; tx <= maxTileX; tx++) {
      for (let ty = minTileY; ty <= maxTileY; ty++) {
        if (ty < 0 || ty >= maxIndex) continue;
        const wrappedX = ((tx % maxIndex) + maxIndex) % maxIndex;
        const img = getTileImage(z, wrappedX, ty, onReady);
        if (img) {
          const dx = Math.round(tx * 256 - topLeftWorldX);
          const dy = Math.round(ty * 256 - topLeftWorldY);
          ctx.drawImage(img, dx, dy, 256, 256);
        }
      }
    }
  }

  function drawCampusScene(ctx, state, options = {}) {
    const campusMap = state.campusMap || {};
    const config = campusMap.config || { mapWidth: 1000, mapHeight: 700, originLat: 19.1315, originLng: 72.9146, tileZoom: 16, boundaryPolygon: [], deadZones: [] };
    const buildings = campusMap.buildings || [];
    const graphNodes = campusMap.graphNodes || {};
    const graphEdges = campusMap.graphEdges || [];

    const {
      visitorX,
      visitorY,
      visitorTrail = [],
      targetBuildingId,
      routePoints,
      workRangeRadius = 105,
      workTitle = '',
      showWorkMask = true,
      otherVisitors = null,
      selectedBuildingId = null,
      edgeStartNode = null,
    } = state;

    const W = config.mapWidth || 1000;
    const H = config.mapHeight || 700;
    const targetBuilding = buildings.find((b) => b.id === targetBuildingId);

    // 1. Base Layer: Custom uploaded map OR real Web Mercator IIT Bombay tiles (+ offline vector base underneath)
    const customImg = config.customMapImage
      ? getCachedImage(config.customMapImage, options.onAsyncImageReady)
      : null;

    drawVectorOfflineFallback(ctx, config);
    if (customImg) {
      ctx.drawImage(customImg, 0, 0, W, H);
    } else if (!options.skipRemoteTiles) {
      drawMercatorTiles(ctx, config, options.onAsyncImageReady);
    }

    // 2. Campus Boundary Polygon
    const poly = config.boundaryPolygon || [];
    if (poly.length >= 3) {
      ctx.save();
      ctx.beginPath();
      poly.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.lineWidth = 2.5;
      ctx.setLineDash([8, 5]);
      ctx.strokeStyle = 'rgba(30, 58, 138, 0.78)';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 3. Dead-Zone indicators
    for (const dz of config.deadZones || []) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(dz.x, dz.y, dz.radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.14)';
      ctx.fill();
      ctx.setLineDash([4, 4]);
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.75)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // 4. Campus Road / Walkway Graph (subtle overlay when OSM tiles are present, crisp in editor/offline)
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = options.showNodes ? 'rgba(255,255,255,0.92)' : 'rgba(255,255,255,0.55)';
    ctx.lineWidth = options.showNodes ? 7 : 4.5;
    for (const [a, b] of graphEdges) {
      const pa = graphNodes[a];
      const pb = graphNodes[b];
      if (!pa || !pb) continue;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
    ctx.restore();

    if (options.showNodes) {
      for (const [nid, pt] of Object.entries(graphNodes)) {
        ctx.save();
        ctx.beginPath();
        ctx.arc(pt.x, pt.y, edgeStartNode === nid ? 8 : 5, 0, Math.PI * 2);
        ctx.fillStyle = edgeStartNode === nid ? '#dc2626' : '#1a73e8';
        ctx.fill();
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.restore();
      }
    }

    // 5. Work-Range Ring around Target Building
    if (showWorkMask && targetBuilding) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(targetBuilding.x, targetBuilding.y, workRangeRadius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(30, 58, 138, 0.08)';
      ctx.fill();
      ctx.strokeStyle = '#1e3a8a';
      ctx.lineWidth = 2.2;
      ctx.setLineDash([6, 4]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 6. Building Markers / Labels
    for (const b of buildings) {
      const isTarget = b.id === targetBuildingId;
      const isSelected = b.id === selectedBuildingId;

      ctx.save();
      const bx = b.x - b.width / 2;
      const by = b.y - b.height / 2;

      ctx.fillStyle = isTarget ? b.color : 'rgba(255, 255, 255, 0.92)';
      drawRoundedRect(ctx, bx, by, b.width, b.height, 8);
      ctx.fill();

      ctx.lineWidth = isSelected ? 3 : isTarget ? 2.5 : 1.4;
      ctx.strokeStyle = isSelected ? '#dc2626' : isTarget ? '#0c1b33' : b.color || '#1e3a8a';
      ctx.stroke();

      ctx.fillStyle = isTarget ? '#ffffff' : '#1f2937';
      ctx.font = isTarget ? '700 11.5px Inter, Segoe UI, sans-serif' : '600 10.5px Inter, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.shortLabel, b.x, b.y);
      ctx.restore();
    }

    // 7. Walked Breadcrumb Tail behind visitor
    if (Array.isArray(visitorTrail) && visitorTrail.length >= 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(26, 115, 232, 0.65)';
      ctx.lineWidth = 4;
      ctx.setLineDash([2, 8]);
      ctx.lineCap = 'round';
      ctx.beginPath();
      visitorTrail.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 8. Accurate Google-Maps-Style Active Route Tail (#1a73e8 + border + directional chevrons)
    if (routePoints && routePoints.length >= 2) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      ctx.strokeStyle = 'rgba(26, 115, 232, 0.25)';
      ctx.lineWidth = 14;
      ctx.beginPath();
      routePoints.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();

      ctx.strokeStyle = '#174ea6';
      ctx.lineWidth = 9.5;
      ctx.beginPath();
      routePoints.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();

      ctx.strokeStyle = '#1a73e8';
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      routePoints.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();

      drawRouteChevrons(ctx, routePoints, 32);
      ctx.restore();
    }

    // 9. Destination Pin
    if (targetBuilding) {
      ctx.save();
      const px = targetBuilding.x;
      const py = targetBuilding.y - targetBuilding.height / 2 - 6;
      ctx.fillStyle = '#ea4335';
      ctx.beginPath();
      ctx.arc(px, py - 11, 10.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(px - 8, py - 5);
      ctx.lineTo(px + 8, py - 5);
      ctx.lineTo(px, py + 7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#9b1c1c';
      ctx.beginPath();
      ctx.arc(px, py - 11, 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 10. Admin Radar Active Visitors
    if (Array.isArray(otherVisitors)) {
      for (const v of otherVisitors) {
        if (v.status === 'exited' || v.status === 'expired' || typeof v.last_map_x !== 'number') continue;
        ctx.save();
        ctx.beginPath();
        ctx.arc(v.last_map_x, v.last_map_y, 7.5, 0, Math.PI * 2);
        ctx.fillStyle = v.status === 'offline_zone' ? '#f59e0b' : '#1e3a8a';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.font = '700 10.5px Inter, Segoe UI, sans-serif';
        ctx.fillStyle = '#111827';
        ctx.textAlign = 'center';
        ctx.fillText(v.name.split(' ')[0], v.last_map_x, v.last_map_y - 12);
        ctx.restore();
      }
    }

    // 11. Live Visitor Blue Dot + Non-Overlapping "YOU" Pill
    if (typeof visitorX === 'number' && typeof visitorY === 'number') {
      ctx.save();
      ctx.beginPath();
      ctx.arc(visitorX, visitorY, 17, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(26, 115, 232, 0.24)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(visitorX, visitorY, 8, 0, Math.PI * 2);
      ctx.fillStyle = '#1a73e8';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      const pillX = visitorX + 14;
      const pillY = visitorY - 10;
      ctx.fillStyle = '#0c1b33';
      drawRoundedRect(ctx, pillX, pillY, 36, 20, 6);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 10px Inter, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('YOU', pillX + 18, pillY + 10);
      ctx.restore();
    }

    // 12. Top Badges
    if (!options.hideOverlayChrome) {
      ctx.save();
      ctx.font = '600 11.5px Inter, Segoe UI, sans-serif';
      const labelText = options.chromeLabel || `${config.shortName || 'IIT Bombay'} • LIVE MAP`;
      const labelW = Math.ceil(ctx.measureText(labelText).width + 22);
      ctx.fillStyle = 'rgba(12, 27, 51, 0.9)';
      drawRoundedRect(ctx, 14, 14, labelW, 28, 7);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, 25, 28);

      if (workTitle) {
        const badgeText = `${workTitle.slice(0, 36)}${workTitle.length > 36 ? '…' : ''}`;
        const tw = Math.min(340, ctx.measureText(badgeText).width + 22);
        ctx.fillStyle = 'rgba(26, 115, 232, 0.92)';
        drawRoundedRect(ctx, W - tw - 14, 14, tw, 28, 7);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillText(badgeText, W - tw - 3, 28);
      }
      ctx.restore();
    }
  }

  function generateWorkSnippetImage(state) {
    const campusMap = state.campusMap || {};
    const config = campusMap.config || { mapWidth: 1000, mapHeight: 700 };
    const buildings = campusMap.buildings || [];
    const W = config.mapWidth || 1000;
    const H = config.mapHeight || 700;

    const renderCrop = (skipRemoteTiles) => {
      const fullCanvas = document.createElement('canvas');
      fullCanvas.width = W;
      fullCanvas.height = H;
      const fctx = fullCanvas.getContext('2d');
      drawCampusScene(
        fctx,
        { ...state, showWorkMask: true },
        { hideOverlayChrome: true, skipRemoteTiles }
      );

      const targetBuilding = buildings.find((b) => b.id === state.targetBuildingId);
      const pad = (state.workRangeRadius || 105) + 45;
      let minX = state.visitorX;
      let maxX = state.visitorX;
      let minY = state.visitorY;
      let maxY = state.visitorY;

      const pts = [...(state.routePoints || [])];
      if (targetBuilding) pts.push({ x: targetBuilding.x, y: targetBuilding.y });
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }

      const sx = Math.max(0, Math.floor(minX - pad));
      const sy = Math.max(0, Math.floor(minY - pad));
      const ex = Math.min(W, Math.ceil(maxX + pad));
      const ey = Math.min(H, Math.ceil(maxY + pad));
      const sw = Math.max(300, ex - sx);
      const sh = Math.max(240, ey - sy);

      const outW = 760;
      const headerH = 72;
      const footerH = 46;
      const cropH = Math.round((sh / sw) * outW);
      const outCanvas = document.createElement('canvas');
      outCanvas.width = outW;
      outCanvas.height = headerH + cropH + footerH;
      const octx = outCanvas.getContext('2d');

      octx.fillStyle = '#0c1b33';
      octx.fillRect(0, 0, outW, headerH);
      octx.fillStyle = '#bfdbfe';
      octx.font = '700 12.5px Inter, Segoe UI, sans-serif';
      octx.fillText(`OFFLINE ROUTE & WORK-RANGE MAP • ${config.shortName || 'IIT BOMBAY'}`, 20, 24);
      octx.fillStyle = '#ffffff';
      octx.font = '700 16.5px Inter, Segoe UI, sans-serif';
      octx.fillText(
        `${state.workTitle || 'Assigned Work'} -> ${targetBuilding ? targetBuilding.shortLabel : ''}`,
        20,
        50
      );

      octx.drawImage(fullCanvas, sx, sy, sw, sh, 0, headerH, outW, cropH);

      octx.fillStyle = '#fef3c7';
      octx.fillRect(0, headerH + cropH, outW, footerH);
      octx.fillStyle = '#78350f';
      octx.font = '600 12.5px Inter, Segoe UI, sans-serif';
      octx.fillText(
        `Visitor: ${state.visitorName || 'Guest'}  •  ${state.distanceMeters ?? '--'} m (${state.walkMinutes ?? '--'} min walk)  •  Saved Offline`,
        20,
        headerH + cropH + 28
      );

      return outCanvas.toDataURL('image/png');
    };

    try {
      return renderCrop(false);
    } catch {
      // Fallback if any cross-origin tile taints canvas
      return renderCrop(true);
    }
  }

  class InteractiveCampusMap {
    constructor(canvas, onMapClick, options = {}) {
      this.canvas = canvas;
      this.ctx = canvas.getContext('2d');
      this.onMapClick = onMapClick;
      this.options = options;
      this.zoom = 1;
      this.panX = 0;
      this.panY = 0;
      this.state = null;
      this.isDragging = false;
      this.dragMoved = false;
      this.lastPointer = null;
      this._rafPending = false;
      this._bindEvents();
    }

    _bindEvents() {
      this.canvas.addEventListener('pointerdown', (e) => {
        this.isDragging = true;
        this.dragMoved = false;
        this.lastPointer = { x: e.clientX, y: e.clientY };
        this.canvas.setPointerCapture(e.pointerId);
      });

      this.canvas.addEventListener('pointermove', (e) => {
        if (!this.isDragging || !this.lastPointer) return;
        const dx = e.clientX - this.lastPointer.x;
        const dy = e.clientY - this.lastPointer.y;
        if (Math.hypot(dx, dy) > 4) this.dragMoved = true;
        if (this.dragMoved && this.zoom > 1) {
          this.panX += dx;
          this.panY += dy;
          this.lastPointer = { x: e.clientX, y: e.clientY };
          this.render();
        }
      });

      this.canvas.addEventListener('pointerup', (e) => {
        if (!this.isDragging) return;
        this.isDragging = false;
        if (!this.dragMoved && this.onMapClick) {
          const rect = this.canvas.getBoundingClientRect();
          const scaleX = this.canvas.width / rect.width;
          const scaleY = this.canvas.height / rect.height;
          const cx = (e.clientX - rect.left) * scaleX;
          const cy = (e.clientY - rect.top) * scaleY;
          const mapX = (cx - this.panX) / this.zoom;
          const mapY = (cy - this.panY) / this.zoom;
          this.onMapClick(mapX, mapY);
        }
      });

      this.canvas.addEventListener(
        'wheel',
        (e) => {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.12 : 0.89;
          this.zoom = Math.min(2.4, Math.max(1, this.zoom * factor));
          if (this.zoom === 1) {
            this.panX = 0;
            this.panY = 0;
          }
          this.render();
        },
        { passive: false }
      );
    }

    focusRoute(routePoints) {
      if (!routePoints || routePoints.length === 0) {
        this.resetView();
        return;
      }
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const p of routePoints) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const boxW = Math.max(320, maxX - minX + 260);
      const boxH = Math.max(240, maxY - minY + 220);
      const zoom = Math.min(1.65, Math.max(1, Math.min(1000 / boxW, 700 / boxH)));
      const cx = (minX + maxX) / 2;
      const cy = (minY + maxY) / 2;
      this.zoom = zoom;
      this.panX = 500 - cx * zoom;
      this.panY = 350 - cy * zoom;
      this.render();
    }

    resetView() {
      this.zoom = 1;
      this.panX = 0;
      this.panY = 0;
      this.render();
    }

    setState(state, options) {
      this.state = state;
      if (options) this.options = { ...this.options, ...options };
      this.render();
    }

    render() {
      if (!this.state || this._rafPending) return;
      this._rafPending = true;
      requestAnimationFrame(() => {
        this._rafPending = false;
        if (!this.state) return;
        const ctx = this.ctx;
        ctx.save();
        ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
        ctx.translate(this.panX, this.panY);
        ctx.scale(this.zoom, this.zoom);
        drawCampusScene(ctx, this.state, {
          ...this.options,
          onAsyncImageReady: () => this.render(),
        });
        ctx.restore();
      });
    }
  }

  root.NAV_MAP_ENGINE = {
    InteractiveCampusMap,
    generateWorkSnippetImage,
    drawCampusScene,
  };
})(window);
