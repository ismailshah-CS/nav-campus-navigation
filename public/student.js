(function () {
  const campus = window.NAV_CAMPUS;
  const mapEngine = window.NAV_MAP_ENGINE;

  const collegeSelect = document.getElementById('student-college-select');
  const collegeSub = document.getElementById('student-college-sub');
  const startSelect = document.getElementById('student-start-node');
  const destSearch = document.getElementById('student-dest-search');
  const destSelect = document.getElementById('student-dest-select');
  const hudDest = document.getElementById('stu-hud-dest');
  const hudDist = document.getElementById('stu-hud-dist');
  const hudEta = document.getElementById('stu-hud-eta');
  const resetZoomBtn = document.getElementById('stu-reset-zoom');
  const canvasEl = document.getElementById('student-map-canvas');
  const bldgDesc = document.getElementById('stu-bldg-desc');
  const directionsEl = document.getElementById('stu-directions');
  const floorsEl = document.getElementById('stu-floors');

  let activeMap = null;
  let interactiveMap = null;

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function populateDestinations(query) {
    if (!activeMap) return;
    const q = (query || '').trim().toLowerCase();
    const prevVal = destSelect.value;
    destSelect.innerHTML = '';

    const matches = activeMap.buildings.filter((b) => {
      if (!q) return true;
      const rooms = (b.floors || []).flatMap((f) => f.rooms || []).join(' ');
      return `${b.name} ${b.shortLabel} ${b.category} ${b.description} ${rooms}`.toLowerCase().includes(q);
    });

    for (const b of matches) {
      const opt = document.createElement('option');
      opt.value = b.id;
      opt.textContent = `${b.name} (${b.category})`;
      destSelect.appendChild(opt);
    }

    if (matches.some((m) => m.id === prevVal)) {
      destSelect.value = prevVal;
    } else if (matches.length > 1 && matches[0].id === 'main_gate') {
      destSelect.value = matches[1].id;
    }
    updateRoute();
  }

  function updateRoute() {
    if (!activeMap) return;
    const startId = startSelect.value || 'main_gate';
    const startPt = activeMap.graphNodes[startId] || { x: 500, y: 615 };
    const destId = destSelect.value || activeMap.buildings[0].id;
    const targetBldg = activeMap.buildings.find((b) => b.id === destId) || activeMap.buildings[0];

    const route = campus.computeRoute(startPt.x, startPt.y, destId, activeMap);
    hudDest.textContent = targetBldg.shortLabel;
    hudDist.textContent = `${route.distanceMeters} m`;
    hudEta.textContent = `${route.walkMinutes} min walk`;
    bldgDesc.textContent = `${targetBldg.name} — ${targetBldg.description || ''}`;

    directionsEl.innerHTML = '';
    const steps = [
      `Start from ${startId.replace(/_/g, ' ')} on the published campus map.`,
      `Follow the shortest Dijkstra route (${route.distanceMeters} m, ~${route.walkMinutes} min) to ${targetBldg.shortLabel}.`,
      `Use the indoor floor directory below to locate your classroom, lab, or office.`,
    ];
    for (const s of steps) {
      const li = document.createElement('li');
      li.textContent = s;
      directionsEl.appendChild(li);
    }

    floorsEl.innerHTML = (targetBldg.floors || [])
      .map(
        (fl) => `
        <div class="floor-card">
          <h3>${escapeHtml(fl.name)}</h3>
          <div class="room-pill-row">
            ${(fl.rooms || []).map((r) => `<span class="room-pill">${escapeHtml(r)}</span>`).join('')}
          </div>
        </div>
      `
      )
      .join('');

    if (!interactiveMap) {
      interactiveMap = new mapEngine.InteractiveCampusMap(canvasEl, (cx, cy) => {
        const hit = activeMap.buildings.find(
          (b) => Math.abs(cx - b.x) <= b.width / 2 && Math.abs(cy - b.y) <= b.height / 2
        );
        if (hit) {
          destSelect.value = hit.id;
          updateRoute();
        }
      });
    }

    interactiveMap.setState({
      campusMap: activeMap,
      visitorX: startPt.x,
      visitorY: startPt.y,
      targetBuildingId: destId,
      routePoints: route.points,
      showWorkMask: false,
    });
  }

  async function loadCampus(slug, initialNode) {
    const res = await fetch(`/api/campus?college=${encodeURIComponent(slug || '')}`);
    activeMap = await res.json();
    collegeSub.textContent = `${activeMap.institution.name} • Published v${activeMap.institution.publishedVersion}`;

    startSelect.innerHTML = '';
    for (const nid of Object.keys(activeMap.graphNodes || {})) {
      const opt = document.createElement('option');
      opt.value = nid;
      opt.textContent = nid.replace(/_/g, ' ');
      if (initialNode && nid === initialNode) opt.selected = true;
      startSelect.appendChild(opt);
    }
    populateDestinations(destSearch.value);
  }

  collegeSelect.addEventListener('change', () => loadCampus(collegeSelect.value));
  startSelect.addEventListener('change', updateRoute);
  destSelect.addEventListener('change', updateRoute);
  destSearch.addEventListener('input', () => populateDestinations(destSearch.value));
  resetZoomBtn.addEventListener('click', () => { if (interactiveMap) interactiveMap.resetView(); });

  (async function init() {
    const params = new URLSearchParams(window.location.search);
    const urlCollege = params.get('college') || '';
    const urlNode = params.get('node') || '';

    const res = await fetch('/api/institutions');
    const data = await res.json();
    collegeSelect.innerHTML = '';
    for (const inst of data.institutions || []) {
      const opt = document.createElement('option');
      opt.value = inst.slug;
      opt.textContent = inst.short_name;
      if (urlCollege && inst.slug === urlCollege) opt.selected = true;
      collegeSelect.appendChild(opt);
    }
    await loadCampus(urlCollege || (data.institutions[0] && data.institutions[0].slug), urlNode);
  })();
})();
