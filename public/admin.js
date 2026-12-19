(function () {
  const mapEngine = window.NAV_MAP_ENGINE;

  const adminCollegeHeading = document.getElementById('admin-college-heading');
  const adminUserSubtitle = document.getElementById('admin-user-subtitle');
  const btnLogout = document.getElementById('btn-logout');
  const headerOutsidePill = document.getElementById('header-outside-pill');
  const headerOutsideText = document.getElementById('header-outside-text');
  const outsideModeBanner = document.getElementById('outside-mode-banner');
  const outsideModeBadge = document.getElementById('outside-mode-badge');
  const quickOutsideToggle = document.getElementById('quick-outside-toggle');
  const quickOutsideLabel = document.getElementById('quick-outside-label');
  const quickOutsideFeedback = document.getElementById('quick-outside-feedback');

  const kpiVersion = document.getElementById('kpi-version');
  const kpiMapCounts = document.getElementById('kpi-map-counts');
  const kpiActive = document.getElementById('kpi-active');
  const kpiOffline = document.getElementById('kpi-offline');
  const kpiExited = document.getElementById('kpi-exited');
  const radarCanvas = document.getElementById('admin-radar-canvas');
  const radarCtx = radarCanvas.getContext('2d');

  const dbSearch = document.getElementById('db-search');
  const dbStatusFilter = document.getElementById('db-status-filter');
  const visitorsTbody = document.getElementById('visitors-tbody');
  const selfieModal = document.getElementById('selfie-modal');
  const selfieModalImg = document.getElementById('selfie-modal-img');
  const selfieModalMeta = document.getElementById('selfie-modal-meta');
  const btnCloseSelfieModal = document.getElementById('btn-close-selfie-modal');

  const qrCreateForm = document.getElementById('qr-create-form');
  const qrLabelInput = document.getElementById('qr-label');
  const qrNodeSelect = document.getElementById('qr-node');
  const qrSavedList = document.getElementById('qr-saved-list');
  const qrPreviewTitle = document.getElementById('qr-preview-title');
  const qrFrame = document.getElementById('qr-frame');
  const qrUrlSelect = document.getElementById('qr-url-select');
  const btnPrintQr = document.getElementById('btn-print-qr');

  // College Settings Form
  const settingsForm = document.getElementById('college-settings-form');
  const setName = document.getElementById('set-name');
  const setShort = document.getElementById('set-short');
  const setWelcomeTitle = document.getElementById('set-welcome-title');
  const setWelcomeSub = document.getElementById('set-welcome-sub');
  const setContact = document.getElementById('set-contact');
  const setOfficeStart = document.getElementById('set-office-start');
  const setOfficeEnd = document.getElementById('set-office-end');
  const setLat = document.getElementById('set-lat');
  const setLng = document.getElementById('set-lng');
  const setAllowOutside = document.getElementById('set-allow-outside');
  const settingsStatus = document.getElementById('settings-status');

  // Map Editor
  const editorCanvas = document.getElementById('editor-canvas');
  const editorCtx = editorCanvas.getContext('2d');
  const editorVersionStatus = document.getElementById('editor-version-status');
  const editorToolHint = document.getElementById('editor-tool-hint');
  const btnSaveDraft = document.getElementById('btn-save-draft');
  const btnPublishMap = document.getElementById('btn-publish-map');
  const edBldgName = document.getElementById('ed-bldg-name');
  const edBldgShort = document.getElementById('ed-bldg-short');
  const edBldgCat = document.getElementById('ed-bldg-cat');
  const btnApplyBldg = document.getElementById('btn-apply-bldg');
  const btnDeleteBldg = document.getElementById('btn-delete-bldg');
  const edCustomMapFile = document.getElementById('ed-custom-map-file');
  const btnClearCustomMap = document.getElementById('btn-clear-custom-map');
  const versionHistoryList = document.getElementById('version-history-list');

  // Sections & Faculty (.txt import)
  const txtImportForm = document.getElementById('txt-import-form');
  const txtFileInput = document.getElementById('txt-file-input');
  const txtPasteArea = document.getElementById('txt-paste-area');
  const txtPublishNow = document.getElementById('txt-publish-now');
  const txtImportStatus = document.getElementById('txt-import-status');
  const addWorkForm = document.getElementById('add-work-form');
  const newWorkTitle = document.getElementById('new-work-title');
  const newWorkBldg = document.getElementById('new-work-bldg');
  const newWorkRoom = document.getElementById('new-work-room');
  const adminFacultyList = document.getElementById('admin-faculty-list');
  const adminFloorsOverview = document.getElementById('admin-floors-overview');

  // Security & Audit
  const changePassForm = document.getElementById('change-pass-form');
  const curPassInput = document.getElementById('cur-pass');
  const newPassInput = document.getElementById('new-pass');
  const passStatus = document.getElementById('pass-status');
  const auditTbody = document.getElementById('audit-tbody');

  let currentUser = null;
  let csrfToken = '';
  let mapBundle = null;
  let activeTool = 'select';
  let selectedBuildingId = null;
  let edgeStartNode = null;
  let lastVisitors = [];
  let lastVisitorsHash = '';
  let signingOut = false;
  let pollTimer = null;

  if (selfieModal && !('closedBy' in HTMLDialogElement.prototype)) {
    let pressedOutside = false;
    const isOutside = (e) => {
      const r = selfieModal.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    selfieModal.addEventListener('pointerdown', (e) => { pressedOutside = isOutside(e); });
    selfieModal.addEventListener('pointerup', (e) => { if (pressedOutside && isOutside(e)) selfieModal.close(); });
  }

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function statusLabel(s) {
    if (s === 'active') return 'Inside';
    if (s === 'offline_zone') return 'Low-Signal';
    if (s === 'expired') return 'Expired';
    return 'Exited';
  }

  function authHeaders(extra = {}) {
    return {
      'Content-Type': 'application/json',
      'x-csrf-token': csrfToken,
      ...extra,
    };
  }

  async function ensureCsrf(forceRefresh = false) {
    if (csrfToken && !forceRefresh) return true;
    const meRes = await fetch('/api/admin/me', { cache: 'no-store' });
    if (meRes.status === 401) {
      window.location.href = '/admin/login';
      return false;
    }
    if (!meRes.ok) return false;
    const meData = await meRes.json();
    currentUser = meData.user;
    csrfToken = meData.csrfToken || '';
    if (currentUser && adminUserSubtitle) {
      adminUserSubtitle.textContent = `${currentUser.name} (${currentUser.email})`;
    }
    return Boolean(csrfToken);
  }

  async function adminFetch(url, options = {}) {
    const method = (options.method || 'GET').toUpperCase();
    if (method !== 'GET' && method !== 'HEAD') {
      const ok = await ensureCsrf(false);
      if (!ok) return new Response(null, { status: 401 });
    }
    const headers = authHeaders(options.headers || {});
    let res = await fetch(url, { cache: 'no-store', ...options, headers });
    if (res.status === 403 && method !== 'GET') {
      const refreshed = await ensureCsrf(true);
      if (refreshed) {
        res = await fetch(url, { cache: 'no-store', ...options, headers: authHeaders(options.headers || {}) });
      }
    }
    if (res.status === 401) {
      window.location.href = '/admin/login';
    }
    return res;
  }

  document.querySelectorAll('.sidebar-btn[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.tab;
      document.querySelectorAll('.sidebar-btn').forEach((b) => b.removeAttribute('aria-current'));
      btn.setAttribute('aria-current', 'page');
      document.querySelectorAll('.admin-tab').forEach((sec) => {
        sec.hidden = sec.id !== `tab-${target}`;
      });
      if (target === 'editor') renderEditorCanvas();
      if (target === 'audit') loadAuditLogs();
      if (target === 'qrcodes') loadQrCodes();
    });
  });

  btnLogout.addEventListener('click', async () => {
    signingOut = true;
    if (pollTimer) clearInterval(pollTimer);
    await fetch('/api/admin/logout', { method: 'POST', headers: authHeaders() });
    window.location.href = '/admin/login';
  });

  btnCloseSelfieModal.addEventListener('click', () => selfieModal.close());

  function syncOutsideAccessUi(allowed, feedbackText) {
    const isOpen = Boolean(allowed);
    if (setAllowOutside) setAllowOutside.checked = isOpen;
    if (quickOutsideToggle) quickOutsideToggle.checked = isOpen;
    if (outsideModeBanner) outsideModeBanner.classList.toggle('is-open', isOpen);
    if (outsideModeBadge) {
      outsideModeBadge.textContent = isOpen ? 'Open (Outside Visitors Allowed)' : 'Inside Campus Only';
      outsideModeBadge.className = `status-tag ${isOpen ? 'status-active' : 'status-exited'}`;
    }
    if (quickOutsideLabel) {
      quickOutsideLabel.textContent = isOpen ? 'Outside Access: ON' : 'Allow Outside Visitors';
    }
    if (headerOutsidePill) {
      headerOutsidePill.classList.toggle('on', isOpen);
      headerOutsidePill.classList.toggle('off', !isOpen);
      headerOutsidePill.setAttribute('aria-pressed', isOpen ? 'true' : 'false');
    }
    if (headerOutsideText) {
      headerOutsideText.textContent = isOpen ? 'Techfest / Outside: ON' : 'Outside Access: OFF';
    }
    if (feedbackText !== undefined && quickOutsideFeedback) {
      quickOutsideFeedback.textContent = feedbackText;
    }
  }

  async function toggleGlobalOutsideAccess(allow) {
    if (quickOutsideToggle) quickOutsideToggle.disabled = true;
    if (headerOutsidePill) headerOutsidePill.disabled = true;
    if (setAllowOutside) setAllowOutside.disabled = true;
    if (quickOutsideFeedback) quickOutsideFeedback.textContent = 'Updating live gate setting…';

    try {
      const res = await adminFetch('/api/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ allowOutsideCampusMap: Boolean(allow) }),
      });
      if (res.status === 401) return;
      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        syncOutsideAccessUi(!allow, errBody.error || 'Could not update outside access setting. Please refresh and sign in.');
        return;
      }
      mapBundle = await res.json();
      const updatedAllowed = Boolean(mapBundle.publishedMap?.config?.allowOutsideCampusMap);
      syncOutsideAccessUi(
        updatedAllowed,
        updatedAllowed
          ? 'Live now: Visitors standing outside campus can submit the form and view the map.'
          : 'Live now: Only visitors inside campus can validate the form.'
      );
      loadAuditLogs();
    } catch {
      syncOutsideAccessUi(!allow, 'Network error while updating outside access toggle.');
    } finally {
      if (quickOutsideToggle) quickOutsideToggle.disabled = false;
      if (headerOutsidePill) headerOutsidePill.disabled = false;
      if (setAllowOutside) setAllowOutside.disabled = false;
    }
  }

  if (quickOutsideToggle) {
    quickOutsideToggle.addEventListener('change', () => {
      toggleGlobalOutsideAccess(quickOutsideToggle.checked);
    });
  }

  if (setAllowOutside) {
    setAllowOutside.addEventListener('change', () => {
      toggleGlobalOutsideAccess(setAllowOutside.checked);
    });
  }

  if (headerOutsidePill) {
    headerOutsidePill.addEventListener('click', () => {
      const currentlyOpen = quickOutsideToggle
        ? quickOutsideToggle.checked
        : Boolean(mapBundle?.publishedMap?.config?.allowOutsideCampusMap);
      toggleGlobalOutsideAccess(!currentlyOpen);
    });
  }

  function populateSettingsForm(cfg) {
    setName.value = cfg.name || '';
    setShort.value = cfg.shortName || '';
    setWelcomeTitle.value = cfg.welcomeTitle || 'Welcome to Our College';
    setWelcomeSub.value = cfg.welcomeSubtitle || '';
    setContact.value = cfg.contactInfo || '';
    setOfficeStart.value = cfg.officeStart || '09:00';
    setOfficeEnd.value = cfg.officeEnd || '18:00';
    setLat.value = cfg.originLat ?? 19.1315;
    setLng.value = cfg.originLng ?? 72.9146;
    syncOutsideAccessUi(Boolean(cfg.allowOutsideCampusMap));
  }

  async function loadMapBundle() {
    const res = await fetch('/api/admin/map');
    if (!res.ok) return;
    mapBundle = await res.json();

    adminCollegeHeading.textContent = `${mapBundle.institution.name} — Admin`;
    if (kpiVersion) kpiVersion.textContent = `v${mapBundle.institution.publishedVersion}`;
    if (kpiMapCounts) kpiMapCounts.textContent = `${mapBundle.publishedMap.buildings.length} / ${mapBundle.publishedMap.graphEdges.length}`;
    if (editorVersionStatus) editorVersionStatus.textContent = `${mapBundle.institution.name}`;

    populateSettingsForm(mapBundle.publishedMap.config);

    qrNodeSelect.innerHTML = '';
    for (const nodeId of Object.keys(mapBundle.publishedMap.graphNodes || {})) {
      const opt = document.createElement('option');
      opt.value = nodeId;
      opt.textContent = nodeId;
      qrNodeSelect.appendChild(opt);
    }

    newWorkBldg.innerHTML = '';
    for (const b of mapBundle.draftMap.buildings) {
      const opt = document.createElement('option');
      opt.value = b.id;
      opt.textContent = b.name;
      newWorkBldg.appendChild(opt);
    }

    if (versionHistoryList) {
      versionHistoryList.innerHTML = (mapBundle.versions || [])
        .map(
          (v) =>
            `<div><strong>v${v.version_number}</strong> (${v.status}) — ${escapeHtml(v.published_by)} (${new Date(v.created_at).toLocaleString()})</div>`
        )
        .join('');
    }

    renderFloorsAndFaculty();
    renderEditorCanvas();
  }

  function renderFloorsAndFaculty() {
    if (!mapBundle) return;
    const fac = mapBundle.draftMap.facultyList || [];
    adminFacultyList.innerHTML = fac.length
      ? fac.map((f) => `<span class="room-pill"><strong>${escapeHtml(f.name)}</strong> • ${escapeHtml(f.stream)}</span>`).join('')
      : '<span class="hint">No faculty entries yet.</span>';

    adminFloorsOverview.innerHTML = mapBundle.draftMap.buildings
      .map((b) => {
        const flHtml = (b.floors || [{ floor: 0, name: 'Ground', rooms: ['Main Area'] }])
          .map(
            (f) =>
              `<div style="margin-top:0.35rem;"><strong>${escapeHtml(f.name)}:</strong> ${(f.rooms || []).map((r) => `<span class="room-pill">${escapeHtml(r)}</span>`).join(' ')}</div>`
          )
          .join('');
        return `<div class="floor-card"><h3>${escapeHtml(b.name)}</h3>${flHtml}</div>`;
      })
      .join('');
  }

  // ---------- COLLEGE SETTINGS & OFFICE HOURS ----------

  settingsForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    settingsStatus.textContent = '';
    const res = await adminFetch('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify({
        name: setName.value.trim(),
        shortName: setShort.value.trim(),
        welcomeTitle: setWelcomeTitle.value.trim(),
        welcomeSubtitle: setWelcomeSub.value.trim(),
        contactInfo: setContact.value.trim(),
        officeStart: setOfficeStart.value.trim(),
        officeEnd: setOfficeEnd.value.trim(),
        originLat: Number(setLat.value),
        originLng: Number(setLng.value),
        allowOutsideCampusMap: setAllowOutside.checked,
      }),
    });
    if (!res.ok) {
      settingsStatus.textContent = 'Could not save settings.';
      return;
    }
    await loadMapBundle();
    settingsStatus.textContent = 'Settings saved!';
    loadAuditLogs();
  });

  // ---------- TXT SECTIONS & FACULTY IMPORT ----------

  txtFileInput.addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    txtPasteArea.value = await file.text();
  });

  txtImportForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const textContent = txtPasteArea.value.trim();
    if (!textContent) {
      txtImportStatus.textContent = 'Please upload a .txt file or paste text first.';
      return;
    }
    const res = await fetch('/api/admin/import-txt', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ textContent, publishNow: txtPublishNow.checked }),
    });
    const data = await res.json();
    if (!res.ok) {
      txtImportStatus.textContent = data.error || 'Import failed.';
      return;
    }
    txtImportStatus.textContent = `Imported ${data.addedWorksCount} section(s) and ${data.addedFacultyCount} faculty member(s)!`;
    await loadMapBundle();
    loadAuditLogs();
  });

  // ---------- MAP EDITOR ----------

  document.querySelectorAll('.tool-chip[data-tool]').forEach((chip) => {
    chip.addEventListener('click', () => {
      document.querySelectorAll('.tool-chip[data-tool]').forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      activeTool = chip.dataset.tool;
      edgeStartNode = null;
      if (activeTool === 'select') editorToolHint.textContent = 'Click a building to edit, or click empty spot after selecting to move it.';
      if (activeTool === 'add-building') editorToolHint.textContent = 'Click anywhere on the map to place a new building.';
      if (activeTool === 'add-edge') editorToolHint.textContent = 'Click 2 blue dots on the map to connect a walkway.';
      renderEditorCanvas();
    });
  });

  function renderEditorCanvas() {
    if (!mapBundle) return;
    btnClearCustomMap.hidden = !(mapBundle.draftMap.config && mapBundle.draftMap.config.customMapImage);
    mapEngine.drawCampusScene(
      editorCtx,
      {
        campusMap: mapBundle.draftMap,
        showWorkMask: false,
        selectedBuildingId,
        edgeStartNode,
      },
      { showNodes: true, chromeLabel: `${mapBundle.institution.shortName} • MAP EDITOR`, onAsyncImageReady: renderEditorCanvas }
    );
  }

  edCustomMapFile.addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file || !mapBundle) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = 1000;
        c.height = 700;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#f8f9fa';
        ctx.fillRect(0, 0, 1000, 700);
        ctx.drawImage(img, 0, 0, 1000, 700);
        mapBundle.draftMap.config.customMapImage = c.toDataURL('image/jpeg', 0.82);
        editorToolHint.textContent = 'Custom map loaded! Click "Save Draft" or "Publish Map Live".';
        renderEditorCanvas();
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });

  btnClearCustomMap.addEventListener('click', () => {
    if (!mapBundle) return;
    delete mapBundle.draftMap.config.customMapImage;
    editorToolHint.textContent = 'Reverted to IIT Bombay map tiles.';
    renderEditorCanvas();
  });

  editorCanvas.addEventListener('click', (e) => {
    if (!mapBundle) return;
    const rect = editorCanvas.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * editorCanvas.width);
    const y = Math.round(((e.clientY - rect.top) / rect.height) * editorCanvas.height);
    const draft = mapBundle.draftMap;

    if (activeTool === 'select') {
      const hit = draft.buildings.find(
        (b) => Math.abs(x - b.x) <= b.width / 2 && Math.abs(y - b.y) <= b.height / 2
      );
      if (hit) {
        selectedBuildingId = hit.id;
        edBldgName.value = hit.name;
        edBldgShort.value = hit.shortLabel;
        edBldgCat.value = hit.category || 'Academic';
      } else if (selectedBuildingId) {
        const b = draft.buildings.find((item) => item.id === selectedBuildingId);
        if (b) {
          b.x = x;
          b.y = y;
          if (draft.graphNodes[b.id]) draft.graphNodes[b.id] = { x, y };
        }
      }
      renderEditorCanvas();
      return;
    }

    if (activeTool === 'add-building') {
      const name = edBldgName.value.trim() || `New Block ${draft.buildings.length + 1}`;
      const shortLabel = edBldgShort.value.trim() || name.slice(0, 14);
      const id = `bldg_${Date.now().toString(36)}`;
      draft.buildings.push({
        id,
        name,
        shortLabel,
        category: edBldgCat.value.trim() || 'Academic',
        x,
        y,
        width: 112,
        height: 44,
        color: '#1e4620',
        description: `${name}`,
        floors: [{ floor: 0, name: 'Ground Floor', rooms: ['Reception'] }],
      });
      draft.graphNodes[id] = { x, y };
      let nearestId = null;
      let bestD = Infinity;
      for (const [nid, pt] of Object.entries(draft.graphNodes)) {
        if (nid === id) continue;
        const d = Math.hypot(x - pt.x, y - pt.y);
        if (d < bestD) { bestD = d; nearestId = nid; }
      }
      if (nearestId) draft.graphEdges.push([nearestId, id]);
      selectedBuildingId = id;
      edBldgName.value = name;
      edBldgShort.value = shortLabel;
      renderEditorCanvas();
      return;
    }

    if (activeTool === 'add-edge') {
      let nearestNode = null;
      let bestD = 32;
      for (const [nid, pt] of Object.entries(draft.graphNodes)) {
        const d = Math.hypot(x - pt.x, y - pt.y);
        if (d < bestD) { bestD = d; nearestNode = nid; }
      }
      if (!nearestNode) return;
      if (!edgeStartNode) {
        edgeStartNode = nearestNode;
        editorToolHint.textContent = `Selected "${edgeStartNode}". Now click the second dot.`;
      } else if (edgeStartNode !== nearestNode) {
        draft.graphEdges.push([edgeStartNode, nearestNode]);
        editorToolHint.textContent = `Path connected: ${edgeStartNode} <-> ${nearestNode}`;
        edgeStartNode = null;
      }
      renderEditorCanvas();
    }
  });

  btnApplyBldg.addEventListener('click', () => {
    if (!mapBundle || !selectedBuildingId) return;
    const b = mapBundle.draftMap.buildings.find((item) => item.id === selectedBuildingId);
    if (!b) return;
    b.name = edBldgName.value.trim() || b.name;
    b.shortLabel = edBldgShort.value.trim() || b.shortLabel;
    b.category = edBldgCat.value.trim() || b.category;
    renderEditorCanvas();
  });

  btnDeleteBldg.addEventListener('click', () => {
    if (!mapBundle || !selectedBuildingId) return;
    if (selectedBuildingId === 'main_gate') {
      alert('Main Gate cannot be removed.');
      return;
    }
    mapBundle.draftMap.buildings = mapBundle.draftMap.buildings.filter((b) => b.id !== selectedBuildingId);
    delete mapBundle.draftMap.graphNodes[selectedBuildingId];
    mapBundle.draftMap.graphEdges = mapBundle.draftMap.graphEdges.filter(
      ([a, b]) => a !== selectedBuildingId && b !== selectedBuildingId
    );
    selectedBuildingId = null;
    renderEditorCanvas();
  });

  btnSaveDraft.addEventListener('click', async () => {
    if (!mapBundle) return;
    const res = await fetch('/api/admin/map/draft', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ map: mapBundle.draftMap }),
    });
    if (res.ok) {
      mapBundle = await res.json();
      editorVersionStatus.textContent = `Draft saved! Live map stays v${mapBundle.institution.publishedVersion} until published.`;
      loadAuditLogs();
    }
  });

  btnPublishMap.addEventListener('click', async () => {
    if (!mapBundle) return;
    const res = await fetch('/api/admin/map/publish', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({ map: mapBundle.draftMap }),
    });
    if (res.ok) {
      await loadMapBundle();
      editorVersionStatus.textContent = `Published v${mapBundle.institution.publishedVersion} live!`;
      loadAuditLogs();
    }
  });

  addWorkForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!mapBundle) return;
    mapBundle.draftMap.workOptions.push({
      id: `work-${Date.now().toString(36)}`,
      title: newWorkTitle.value.trim(),
      buildingId: newWorkBldg.value,
      category: 'Section',
      room: newWorkRoom.value.trim(),
      keywords: newWorkTitle.value.trim().toLowerCase(),
      workRangeRadius: 105,
    });
    const res = await fetch('/api/admin/map/draft', {
      method: 'PUT',
      headers: authHeaders(),
      body: JSON.stringify({ map: mapBundle.draftMap }),
    });
    if (res.ok) {
      newWorkTitle.value = '';
      newWorkRoom.value = '';
      await loadMapBundle();
      alert('Section added to draft! Click "Publish Map Live" in Campus Map Editor when ready.');
    }
  });

  // ---------- QR POSTERS ----------

  async function renderQrPreview(label, node, customUrl) {
    const qs = new URLSearchParams({ node: node || 'main_gate' });
    if (customUrl) qs.set('url', customUrl);
    const res = await fetch(`/api/qr?${qs.toString()}`);
    const data = await res.json();
    qrPreviewTitle.textContent = label || 'Main Gate Visitor QR';
    qrFrame.innerHTML = data.svg || '';

    qrUrlSelect.innerHTML = '';
    for (const u of data.networkUrls || []) {
      const opt = document.createElement('option');
      opt.value = u;
      opt.textContent = u;
      if (u === data.targetUrl) opt.selected = true;
      qrUrlSelect.appendChild(opt);
    }
    qrUrlSelect.dataset.node = node || 'main_gate';
    qrUrlSelect.dataset.label = label || 'Main Gate Visitor QR';
  }

  qrUrlSelect.addEventListener('change', () => {
    renderQrPreview(qrUrlSelect.dataset.label, qrUrlSelect.dataset.node, qrUrlSelect.value);
  });
  btnPrintQr.addEventListener('click', () => window.print());

  async function loadQrCodes() {
    const res = await fetch('/api/admin/qr-codes');
    if (!res.ok) return;
    const data = await res.json();
    qrSavedList.innerHTML = '';
    for (const q of data.qrCodes || []) {
      const row = document.createElement('div');
      row.className = 'floor-card';
      row.style.display = 'flex';
      row.style.justifyContent = 'space-between';
      row.style.alignItems = 'center';
      row.style.gap = '0.5rem';
      row.innerHTML = `
        <div>
          <strong>${escapeHtml(q.label)}</strong>
          <div class="hint">Start: ${escapeHtml(q.target_node)}</div>
        </div>
        <button type="button" class="btn btn-sm btn-outline">Show QR</button>
      `;
      row.querySelector('button').addEventListener('click', () => renderQrPreview(q.label, q.target_node));
      qrSavedList.appendChild(row);
    }
    if (data.qrCodes && data.qrCodes[0]) {
      renderQrPreview(data.qrCodes[0].label, data.qrCodes[0].target_node);
    }
  }

  qrCreateForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const res = await fetch('/api/admin/qr-codes', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        label: qrLabelInput.value.trim(),
        targetNode: qrNodeSelect.value,
      }),
    });
    if (res.ok) {
      qrLabelInput.value = '';
      await loadQrCodes();
    }
  });

  // ---------- VISITORS & PHOTOS ----------

  function renderRadar() {
    if (!mapBundle) return;
    mapEngine.drawCampusScene(
      radarCtx,
      {
        campusMap: mapBundle.publishedMap,
        showWorkMask: false,
        otherVisitors: lastVisitors,
      },
      { chromeLabel: `${mapBundle.institution.shortName} • LIVE VISITORS`, onAsyncImageReady: renderRadar }
    );
  }

  async function refreshVisitors(forceRender = false) {
    if (signingOut || (document.hidden && !forceRender)) return;
    try {
      const params = new URLSearchParams();
      if (dbStatusFilter.value !== 'all') params.set('status', dbStatusFilter.value);
      if (dbSearch.value.trim()) params.set('search', dbSearch.value.trim());

      const res = await fetch(`/api/admin/visitors?${params.toString()}`, { cache: 'no-store' });
      if (signingOut) return;
      if (res.status === 401) {
        window.location.href = '/admin/login';
        return;
      }
      if (!res.ok) return;
      const data = await res.json();

      kpiActive.textContent = data.stats.active;
      kpiOffline.textContent = data.stats.offlineZone;
      kpiExited.textContent = data.stats.exited;
      lastVisitors = data.visitors || [];

      renderRadar();

      const nextHash = JSON.stringify({
        q: dbSearch.value.trim(),
        s: dbStatusFilter.value,
        rows: lastVisitors.map((v) => `${v.id}:${v.status}:${v.current_work}:${v.allow_outside_access}:${v.exit_time || ''}`),
      });
      if (!forceRender && nextHash === lastVisitorsHash) return;
      lastVisitorsHash = nextHash;

    if (!data.visitors || data.visitors.length === 0) {
      visitorsTbody.innerHTML = `<tr><td colspan="9" style="text-align:center;color:var(--ink-muted);padding:1.5rem;">No visitors recorded yet.</td></tr>`;
      return;
    }

    visitorsTbody.innerHTML = data.visitors
      .map((v) => {
        const worksHtml = (v.works || [])
          .map(
            (w, idx) =>
              `<div>${idx + 1}. <strong>${escapeHtml(w.work_title)}</strong>${w.faculty_name ? ` <span style="color:var(--primary);">(${escapeHtml(w.faculty_name)})</span>` : ''} <span style="color:var(--ink-muted);font-size:0.77rem;">• ${escapeHtml(w.started_at_local)}</span></div>`
          )
          .join('');
        const selfieHtml = v.selfie_data
          ? `<img src="${v.selfie_data}" class="selfie-thumb" data-vid="${escapeHtml(v.id)}" alt="Live selfie of ${escapeHtml(v.name)}">`
          : `<span class="hint">None</span>`;
        const exitHtml = v.exit_time_local
          ? escapeHtml(v.exit_time_local)
          : `<span style="color:var(--primary);font-weight:600;">Inside</span>`;
        const allowOutside = Boolean(v.allow_outside_access);
        const toggleBtnHtml = `<button type="button" class="btn btn-sm ${allowOutside ? 'btn-warn' : 'btn-outline'} toggle-outside-btn" data-vid="${escapeHtml(v.id)}" data-allow="${allowOutside ? '0' : '1'}">${allowOutside ? 'Outside Allowed ✓' : 'Allow Outside'}</button>`;

        return `
          <tr>
            <td>${selfieHtml}</td>
            <td><strong>${escapeHtml(v.name)}</strong><div class="hint">${escapeHtml(v.id)}</div></td>
            <td>${escapeHtml(v.origin_from)}</td>
            <td>${escapeHtml(v.phone)}</td>
            <td>${worksHtml}</td>
            <td>${escapeHtml(v.entry_time_local)}</td>
            <td>${exitHtml}</td>
            <td><span class="status-tag status-${escapeHtml(v.status)}">${escapeHtml(statusLabel(v.status))}</span></td>
            <td>${toggleBtnHtml}</td>
          </tr>
        `;
      })
      .join('');

    visitorsTbody.querySelectorAll('button.toggle-outside-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const vid = btn.dataset.vid;
        const allow = btn.dataset.allow === '1';
        btn.disabled = true;
        const prevText = btn.textContent;
        btn.textContent = 'Saving…';
        try {
          const res = await adminFetch(`/api/admin/visitors/${encodeURIComponent(vid)}/outside-access`, {
            method: 'POST',
            body: JSON.stringify({ allow }),
          });
          if (res.ok) {
            await refreshVisitors();
            loadAuditLogs();
          } else {
            const err = await res.json().catch(() => ({}));
            btn.disabled = false;
            btn.textContent = prevText;
            alert(err.error || 'Could not update visitor outside access.');
          }
        } catch {
          btn.disabled = false;
          btn.textContent = prevText;
        }
      });
    });

    visitorsTbody.querySelectorAll('img.selfie-thumb').forEach((img) => {
      img.addEventListener('click', () => {
        const v = data.visitors.find((item) => item.id === img.dataset.vid);
        if (!v) return;
        selfieModalImg.src = v.selfie_data;
        selfieModalMeta.textContent = `${v.name} • GPS (${v.selfie_lat ?? '--'}, ${v.selfie_lng ?? '--'}) • Checked in: ${v.entry_time_local}`;
        selfieModal.showModal();
      });
    });
    } catch {
      // Keep UI stable if a transient network poll fails
    }
  }

  dbSearch.addEventListener('input', refreshVisitors);
  dbStatusFilter.addEventListener('change', refreshVisitors);

  // ---------- SECURITY & AUDIT LOGS ----------

  changePassForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    passStatus.textContent = '';
    const res = await fetch('/api/admin/change-password', {
      method: 'POST',
      headers: authHeaders(),
      body: JSON.stringify({
        currentPassword: curPassInput.value,
        newPassword: newPassInput.value,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      passStatus.textContent = data.error || 'Could not update password.';
      return;
    }
    changePassForm.reset();
    passStatus.textContent = 'Password updated securely!';
    loadAuditLogs();
  });

  async function loadAuditLogs() {
    if (!auditTbody) return;
    const res = await fetch('/api/admin/audit-logs');
    if (!res.ok) return;
    const data = await res.json();
    auditTbody.innerHTML = (data.logs || [])
      .map(
        (l) => `
        <tr>
          <td>${new Date(l.created_at).toLocaleString()}</td>
          <td>${escapeHtml(l.user_email)}</td>
          <td><strong>${escapeHtml(l.action)}</strong></td>
          <td>${escapeHtml(l.details)}</td>
        </tr>
      `
      )
      .join('');
  }

  async function boot() {
    const meRes = await fetch('/api/admin/me');
    if (meRes.status === 401) {
      window.location.href = '/admin/login';
      return;
    }
    const meData = await meRes.json();
    currentUser = meData.user;
    csrfToken = meData.csrfToken || '';
    adminUserSubtitle.textContent = `${currentUser.name} (${currentUser.email})`;

    await loadMapBundle();
    await refreshVisitors();
    await loadQrCodes();
    await loadAuditLogs();
  }

  boot();
  pollTimer = setInterval(refreshVisitors, 3000);
})();
