// Custom Canvas Campus Map Engine — Google-Maps-style Tiles + Custom Map Upload + Route Tail + Offline PNG Snippet
(function (root) {
  const customImageCache = new Map();

  function getCachedImage(src, onReady) {
    if (!src) return null;
    const entry = customImageCache.get(src);
    if (entry) {
      if (entry.loaded) return entry.img;
      return null;
    }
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

  function drawRoundedRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  }

  function pointToSegmentDist(px, py, ax, ay, bx, by) {
    const dx = bx - ax;
    const dy = by - ay;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return Math.hypot(px - ax, py - ay);
    let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
  }

  function isPointInWorkRange(x, y, routePoints, targetBuilding, workRangeRadius) {
    if (targetBuilding) {
      const dTarget = Math.hypot(x - targetBuilding.x, y - targetBuilding.y);
      if (dTarget <= (workRangeRadius || 125)) return true;
    }
    if (routePoints && routePoints.length >= 2) {
      for (let i = 1; i < routePoints.length; i++) {
        const d = pointToSegmentDist(
          x,
          y,
          routePoints[i - 1].x,
          routePoints[i - 1].y,
          routePoints[i].x,
          routePoints[i].y
        );
        if (d <= 72) return true;
      }
    }
    return false;
  }

  // Draw Google-Maps-style directional chevrons along the route tail
  function drawRouteChevrons(ctx, points, spacing = 36) {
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
      if (segLen < 18) continue;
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

  function drawGoogleStyleBaseTiles(ctx, config) {
    const W = config.mapWidth || 1000;
    const H = config.mapHeight || 700;

    // Google Maps warm pale terrain outside campus
    ctx.fillStyle = '#e8eaed';
    ctx.fillRect(0, 0, W, H);

    // Tile grid seams (250x250 virtual map tiles so it looks crisp at any zoom)
    ctx.strokeStyle = 'rgba(154, 160, 166, 0.22)';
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

    // Perimeter approach road (South Main Road outside gate)
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 650, W, 32);
    ctx.strokeStyle = '#dadce0';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, 650);
    ctx.lineTo(W, 650);
    ctx.moveTo(0, 682);
    ctx.lineTo(W, 682);
    ctx.stroke();

    ctx.fillStyle = '#70757a';
    ctx.font = '600 10.5px Inter, Segoe UI, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('CAMPUS APPROACH ROAD', 130, 670);

    // Campus ground polygon (Google Maps warm light-cream surface)
    const poly = config.boundaryPolygon || [];
    if (poly.length >= 3) {
      ctx.save();
      ctx.beginPath();
      poly.forEach((pt, idx) => {
        if (idx === 0) ctx.moveTo(pt.x, pt.y);
        else ctx.lineTo(pt.x, pt.y);
      });
      ctx.closePath();
      ctx.fillStyle = '#f8f9fa';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.setLineDash([10, 6]);
      ctx.strokeStyle = '#0f766e';
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // Google Maps green parks & gardens
    ctx.fillStyle = '#ceead6';
    drawRoundedRect(ctx, 370, 305, 260, 128, 22);
    ctx.fill();
    drawRoundedRect(ctx, 130, 290, 82, 160, 16);
    ctx.fill();
    drawRoundedRect(ctx, 795, 315, 95, 90, 16);
    ctx.fill();

    // Subtle water pond / fountain feature in quad
    ctx.fillStyle = '#a8dab5';
    ctx.beginPath();
    ctx.arc(500, 365, 26, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#9cd3f8';
    ctx.beginPath();
    ctx.arc(500, 365, 16, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#137333';
    ctx.font = '600 10px Inter, Segoe UI, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('Central Lawn', 500, 412);
  }

  function drawCampusScene(ctx, state, options = {}) {
    const campusMap = state.campusMap || {};
    const config = campusMap.config || { mapWidth: 1000, mapHeight: 700, boundaryPolygon: [], deadZones: [] };
    const buildings = campusMap.buildings || [];
    const graphNodes = campusMap.graphNodes || {};
    const graphEdges = campusMap.graphEdges || [];

    const {
      visitorX,
      visitorY,
      visitorTrail = [],
      targetBuildingId,
      routePoints,
      workRangeRadius = 125,
      workTitle = '',
      showWorkMask = true,
      otherVisitors = null,
      selectedBuildingId = null,
      edgeStartNode = null,
    } = state;

    const W = config.mapWidth || 1000;
    const H = config.mapHeight || 700;
    const targetBuilding = buildings.find((b) => b.id === targetBuildingId);

    // 1. Base Layer: Admin-uploaded Custom Map Image OR Google-Maps-style vector tiles
    const customImg = config.customMapImage
      ? getCachedImage(config.customMapImage, options.onAsyncImageReady)
      : null;

    if (customImg) {
      ctx.fillStyle = '#f8f9fa';
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(customImg, 0, 0, W, H);

      // Draw campus geofence outline over custom map
      const poly = config.boundaryPolygon || [];
      if (poly.length >= 3) {
        ctx.save();
        ctx.beginPath();
        poly.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.closePath();
        ctx.lineWidth = 3;
        ctx.setLineDash([10, 6]);
        ctx.strokeStyle = '#0f766e';
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.restore();
      }
    } else {
      drawGoogleStyleBaseTiles(ctx, config);
    }

    // 2. Dead-Zone (Low Signal) indicators
    for (const dz of config.deadZones || []) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(dz.x, dz.y, dz.radius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(245, 158, 11, 0.12)';
      ctx.fill();
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = 'rgba(217, 119, 6, 0.65)';
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.restore();
    }

    // 3. Google-Maps-style Campus Roads & Walkways
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#dadce0';
    ctx.lineWidth = 16;
    for (const [a, b] of graphEdges) {
      const pa = graphNodes[a];
      const pb = graphNodes[b];
      if (!pa || !pb) continue;
      ctx.beginPath();
      ctx.moveTo(pa.x, pa.y);
      ctx.lineTo(pb.x, pb.y);
      ctx.stroke();
    }
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 11;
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

    // 4. Soft Work-Range Zone Highlight (keeps rest of map crisp & readable like Google Maps)
    if (showWorkMask && targetBuilding) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(targetBuilding.x, targetBuilding.y, workRangeRadius, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(20, 184, 166, 0.09)';
      ctx.fill();
      ctx.strokeStyle = '#0d9488';
      ctx.lineWidth = 2.5;
      ctx.setLineDash([7, 5]);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.restore();
    }

    // 5. Buildings (Google Maps style crisp architectural blocks)
    for (const b of buildings) {
      const isTarget = b.id === targetBuildingId;
      const isSelected = b.id === selectedBuildingId;
      const inRange =
        !showWorkMask || isPointInWorkRange(b.x, b.y, routePoints, targetBuilding, workRangeRadius);

      ctx.save();
      const bx = b.x - b.width / 2;
      const by = b.y - b.height / 2;

      // Subtle 3D footprint shadow
      ctx.fillStyle = 'rgba(60, 64, 67, 0.16)';
      drawRoundedRect(ctx, bx + 2.5, by + 3.5, b.width, b.height, 9);
      ctx.fill();

      ctx.fillStyle = isTarget ? b.color : inRange ? '#ffffff' : 'rgba(241, 243, 244, 0.92)';
      drawRoundedRect(ctx, bx, by, b.width, b.height, 9);
      ctx.fill();

      ctx.lineWidth = isSelected ? 3.5 : isTarget ? 2.5 : 1.4;
      ctx.strokeStyle = isSelected ? '#d93025' : isTarget ? '#0b1324' : inRange ? b.color : '#bdc1c6';
      ctx.stroke();

      ctx.fillStyle = isTarget ? '#ffffff' : inRange ? '#202124' : '#5f6368';
      ctx.font = isTarget ? '700 12.5px Inter, Segoe UI, sans-serif' : '600 11px Inter, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(b.shortLabel, b.x, b.y - (b.hasDeadZone ? 6 : 0));

      if (b.hasDeadZone) {
        ctx.font = '600 9px Inter, Segoe UI, sans-serif';
        ctx.fillStyle = isTarget ? '#fde68a' : '#b45309';
        ctx.fillText('Low Signal Zone', b.x, b.y + 10);
      }
      ctx.restore();
    }

    // 6. Walked Breadcrumb Tail behind visitor (Google Maps walking breadcrumb dots)
    if (Array.isArray(visitorTrail) && visitorTrail.length >= 2) {
      ctx.save();
      ctx.strokeStyle = 'rgba(26, 115, 232, 0.45)';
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

    // 7. Google-Maps-Style Active Route Tail (vivid #1a73e8 with #174ea6 border + white chevrons!)
    if (routePoints && routePoints.length >= 2) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      // Soft outer glow
      ctx.strokeStyle = 'rgba(26, 115, 232, 0.24)';
      ctx.lineWidth = 15;
      ctx.beginPath();
      routePoints.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();

      // Dark blue casing
      ctx.strokeStyle = '#174ea6';
      ctx.lineWidth = 10;
      ctx.beginPath();
      routePoints.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();

      // Vivid Google Maps blue core
      ctx.strokeStyle = '#1a73e8';
      ctx.lineWidth = 7;
      ctx.beginPath();
      routePoints.forEach((p, idx) => {
        if (idx === 0) ctx.moveTo(p.x, p.y);
        else ctx.lineTo(p.x, p.y);
      });
      ctx.stroke();

      // Crisp directional chevrons
      drawRouteChevrons(ctx, routePoints, 34);
      ctx.restore();
    }

    // 8. Google-Maps-Style Destination Pin
    if (targetBuilding) {
      ctx.save();
      const px = targetBuilding.x;
      const py = targetBuilding.y - targetBuilding.height / 2 - 8;
      ctx.fillStyle = '#ea4335';
      ctx.beginPath();
      ctx.arc(px, py - 12, 11.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(px - 8.5, py - 6);
      ctx.lineTo(px + 8.5, py - 6);
      ctx.lineTo(px, py + 8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#9b1c1c';
      ctx.beginPath();
      ctx.arc(px, py - 12, 4.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // 9. Admin Radar Active Visitors
    if (Array.isArray(otherVisitors)) {
      for (const v of otherVisitors) {
        if (v.status === 'exited' || typeof v.last_map_x !== 'number') continue;
        ctx.save();
        ctx.beginPath();
        ctx.arc(v.last_map_x, v.last_map_y, 8, 0, Math.PI * 2);
        ctx.fillStyle = v.status === 'offline_zone' ? '#f59e0b' : '#0f766e';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = '#ffffff';
        ctx.stroke();
        ctx.font = '700 10.5px Inter, Segoe UI, sans-serif';
        ctx.fillStyle = '#202124';
        ctx.textAlign = 'center';
        ctx.fillText(v.name.split(' ')[0], v.last_map_x, v.last_map_y - 13);
        ctx.restore();
      }
    }

    // 10. Live Visitor Blue Dot + Clean Non-Overlapping "YOU" Pill
    if (typeof visitorX === 'number' && typeof visitorY === 'number') {
      ctx.save();
      ctx.beginPath();
      ctx.arc(visitorX, visitorY, 18, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(26, 115, 232, 0.22)';
      ctx.fill();

      ctx.beginPath();
      ctx.arc(visitorX, visitorY, 8.5, 0, Math.PI * 2);
      ctx.fillStyle = '#1a73e8';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();

      // Offset "YOU" pill cleanly to the right so it never overlaps Main Gate text
      const pillX = visitorX + 16;
      const pillY = visitorY - 10;
      ctx.fillStyle = '#0b1324';
      drawRoundedRect(ctx, pillX, pillY, 36, 20, 6);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.font = '700 10px Inter, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('YOU', pillX + 18, pillY + 10);
      ctx.restore();
    }

    // 11. Top Map Badges
    if (!options.hideOverlayChrome) {
      ctx.save();
      ctx.font = '600 12px Inter, Segoe UI, sans-serif';
      const labelText =
        options.chromeLabel ||
        (customImg
          ? `${config.shortName || 'CAMPUS'} • CUSTOM MAP`
          : `${config.shortName || 'CAMPUS'} • LIVE MAP`);
      const labelW = Math.ceil(ctx.measureText(labelText).width + 22);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.84)';
      drawRoundedRect(ctx, 16, 14, labelW, 30, 8);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(labelText, 27, 29);

      if (workTitle) {
        const badgeText = `${workTitle.slice(0, 38)}${workTitle.length > 38 ? '…' : ''}`;
        const tw = Math.min(360, ctx.measureText(badgeText).width + 24);
        ctx.fillStyle = 'rgba(15, 118, 110, 0.92)';
        drawRoundedRect(ctx, W - tw - 16, 14, tw, 30, 8);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.fillText(badgeText, W - tw - 4, 29);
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

    const fullCanvas = document.createElement('canvas');
    fullCanvas.width = W;
    fullCanvas.height = H;
    const fctx = fullCanvas.getContext('2d');
    drawCampusScene(fctx, { ...state, showWorkMask: true }, { hideOverlayChrome: true });

    const targetBuilding = buildings.find((b) => b.id === state.targetBuildingId);
    const pad = (state.workRangeRadius || 125) + 30;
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
    const sw = Math.max(280, ex - sx);
    const sh = Math.max(230, ey - sy);

    const outW = 760;
    const headerH = 74;
    const footerH = 48;
    const cropH = Math.round((sh / sw) * outW);
    const outCanvas = document.createElement('canvas');
    outCanvas.width = outW;
    outCanvas.height = headerH + cropH + footerH;
    const octx = outCanvas.getContext('2d');

    octx.fillStyle = '#0b1324';
    octx.fillRect(0, 0, outW, headerH);
    octx.fillStyle = '#5eead4';
    octx.font = '700 13px Inter, Segoe UI, sans-serif';
    octx.fillText(`OFFLINE ROUTE & WORK-RANGE MAP • ${config.shortName || 'CAMPUS'}`, 20, 25);
    octx.fillStyle = '#ffffff';
    octx.font = '700 17px Inter, Segoe UI, sans-serif';
    octx.fillText(
      `${state.workTitle || 'Assigned Work'} -> ${targetBuilding ? targetBuilding.shortLabel : ''}`,
      20,
      51
    );

    octx.drawImage(fullCanvas, sx, sy, sw, sh, 0, headerH, outW, cropH);

    octx.fillStyle = '#fef3c7';
    octx.fillRect(0, headerH + cropH, outW, footerH);
    octx.fillStyle = '#78350f';
    octx.font = '600 13px Inter, Segoe UI, sans-serif';
    octx.fillText(
      `Visitor: ${state.visitorName || 'Guest'}  •  Est. ${state.distanceMeters ?? '--'} m (${state.walkMinutes ?? '--'} min)  •  Works Offline`,
      20,
      headerH + cropH + 29
    );

    return outCanvas.toDataURL('image/png');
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
      const boxW = Math.max(280, maxX - minX + 240);
      const boxH = Math.max(210, maxY - minY + 200);
      const zoom = Math.min(1.85, Math.max(1, Math.min(1000 / boxW, 700 / boxH)));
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
    }
  }

  root.NAV_MAP_ENGINE = {
    InteractiveCampusMap,
    generateWorkSnippetImage,
    drawCampusScene,
  };
})(window);
