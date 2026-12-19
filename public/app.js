(function () {
  const campus = window.NAV_CAMPUS;
  const mapEngine = window.NAV_MAP_ENGINE;

  const STORAGE_SESSION_KEY = 'nav_visitor_session_v3';
  const STORAGE_SNIPPET_KEY = 'nav_offline_snippet_v3';
  const STORAGE_QUEUE_KEY = 'nav_offline_sync_queue_v3';

  const collegeSelect = document.getElementById('college-select');
  const brandCollegeName = document.getElementById('brand-college-name');
  const heroCollegeDesc = document.getElementById('hero-college-desc');
  const networkPill = document.getElementById('network-pill');

  const viewCheckin = document.getElementById('view-checkin');
  const viewMap = document.getElementById('view-map');
  const viewBacking = document.getElementById('view-backing');

  const gpsBox = document.getElementById('gps-box');
  const gpsStatusTitle = document.getElementById('gps-status-title');
  const gpsStatusMeta = document.getElementById('gps-status-meta');
  const btnRequestGps = document.getElementById('btn-request-gps');
  const btnGateSim = document.getElementById('btn-gate-sim');

  const selfieBox = document.getElementById('selfie-box');
  const selfieVideo = document.getElementById('selfie-video');
  const selfiePreviewImg = document.getElementById('selfie-preview-img');
  const selfiePlaceholder = document.getElementById('selfie-placeholder');
  const selfieGeoMeta = document.getElementById('selfie-geo-meta');
  const btnStartCamera = document.getElementById('btn-start-camera');
  const btnCaptureSelfie = document.getElementById('btn-capture-selfie');
  const btnRetakeSelfie = document.getElementById('btn-retake-selfie');
  const btnDemoSelfie = document.getElementById('btn-demo-selfie');
  const selfieDataInput = document.getElementById('selfie-data-input');
  const selfieErrorEl = document.getElementById('selfie-error');

  const checkinForm = document.getElementById('checkin-form');
  const inputName = document.getElementById('visitor-name');
  const inputFrom = document.getElementById('visitor-from');
  const inputPhone = document.getElementById('visitor-phone');
  const btnOpenShutter = document.getElementById('open-work-shutter');
  const selectedWorkDisplay = document.getElementById('selected-work-display');
  const selectedWorkTitle = document.getElementById('selected-work-title');
  const selectedWorkId = document.getElementById('selected-work-id');
  const workErrorEl = document.getElementById('work-error');
  const facultySelect = document.getElementById('visitor-faculty');
  const btnSubmitCheckin = document.getElementById('btn-submit-checkin');

  const passSelfieThumb = document.getElementById('pass-selfie-thumb');
  const passVisitorName = document.getElementById('pass-visitor-name');
  const passVisitorMeta = document.getElementById('pass-visitor-meta');
  const campusRangeBadge = document.getElementById('campus-range-badge');
  const geofenceLockPanel = document.getElementById('geofence-lock-panel');
  const exitTimeSummary = document.getElementById('exit-time-summary');
  const btnNewCheckin = document.getElementById('btn-new-checkin');
  const activeMapContainer = document.getElementById('active-map-container');
  const offlineSnippetPanel = document.getElementById('offline-snippet-panel');
  const offlineSnippetImg = document.getElementById('offline-snippet-img');
  const btnDownloadSnippetOffline = document.getElementById('btn-download-snippet-offline');
  const liveMapShell = document.getElementById('live-map-shell');
  const hudDestination = document.getElementById('hud-destination');
  const hudDistance = document.getElementById('hud-distance');
  const hudEta = document.getElementById('hud-eta');
  const btnResetZoom = document.getElementById('btn-reset-zoom');
  const btnPreviewSnippet = document.getElementById('btn-preview-snippet');
  const canvasEl = document.getElementById('campus-map');
  const workRoomDetail = document.getElementById('work-room-detail');
  const directionsList = document.getElementById('directions-list');
  const indoorFloorsWrap = document.getElementById('indoor-floors-wrap');
  const btnWorkCompleted = document.getElementById('btn-work-completed');
  const btnReturnGate = document.getElementById('btn-return-gate');

  const simWalkStepBtn = document.getElementById('sim-walk-step');
  const simArriveBtn = document.getElementById('sim-arrive');
  const simDeadZoneBtn = document.getElementById('sim-dead-zone');
  const simExitCampusBtn = document.getElementById('sim-exit-campus');

  const backingProfileSummary = document.getElementById('backing-profile-summary');
  const backingForm = document.getElementById('backing-form');
  const btnOpenBackingShutter = document.getElementById('open-backing-shutter');
  const backingWorkDisplay = document.getElementById('backing-work-display');
  const backingWorkTitle = document.getElementById('backing-work-title');
  const backingWorkId = document.getElementById('backing-work-id');
  const backingWorkError = document.getElementById('backing-work-error');
  const backingFacultySelect = document.getElementById('backing-faculty');
  const btnCancelBacking = document.getElementById('btn-cancel-backing');

  const shutterDialog = document.getElementById('work-shutter-dialog');
  const btnCloseShutter = document.getElementById('btn-close-shutter');
  const shutterSearchInput = document.getElementById('shutter-search-input');
  const shutterOptionsList = document.getElementById('shutter-options-list');

  const snippetDialog = document.getElementById('snippet-preview-dialog');
  const btnCloseSnippetDlg = document.getElementById('btn-close-snippet-dlg');
  const previewSnippetImg = document.getElementById('preview-snippet-img');
  const btnDownloadSnippetModal = document.getElementById('btn-download-snippet-modal');

  let activeCampusMap = null;
  let shutterTargetMode = 'checkin';
  let currentCoords = { mapX: 500, mapY: 615, lat: 12.9716, lng: 77.5946, source: 'gate-default', verified: false };
  let session = null; // { institution, campusMap, visitor, visitorToken, work, route }
  let simulatedDeadZone = false;
  let browserOffline = !navigator.onLine;
  let geoWatchId = null;
  let interactiveMap = null;
  let lastLocationPushMs = 0;
  let cameraStream = null;
  let selfieMeta = null;
  let visitorTrail = [];

  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  function attachDialogFallback(dialog) {
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;
    let pressedOutside = false;
    const isOutside = (e) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    dialog.addEventListener('pointerdown', (e) => { pressedOutside = isOutside(e); });
    dialog.addEventListener('pointerup', (e) => { if (pressedOutside && isOutside(e)) dialog.close(); });
  }
  attachDialogFallback(shutterDialog);
  attachDialogFallback(snippetDialog);

  function setupAriaValidation(formEl) {
    const linkError = (el, shown) => {
      const errorId = el.dataset.error;
      if (!errorId) return;
      const ids = (el.getAttribute('aria-describedby') || '').split(/\s+/).filter((id) => id && id !== errorId);
      if (shown) ids.push(errorId);
      if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
      else el.removeAttribute('aria-describedby');
    };
    const syncAria = (el) => {
      if (!el.matches?.('input[type="text"], input[type="tel"]')) return;
      const invalid = el.matches(':user-invalid') || el.classList.contains('user-invalid-fallback');
      el.setAttribute('aria-invalid', invalid ? 'true' : 'false');
      linkError(el, invalid);
    };
    formEl.querySelectorAll('input').forEach((el) => {
      if (!el.hasAttribute('aria-invalid')) el.setAttribute('aria-invalid', 'false');
    });
    formEl.addEventListener('blur', (e) => syncAria(e.target), true);
    formEl.addEventListener('input', (e) => {
      e.target.classList.remove('user-invalid-fallback');
      syncAria(e.target);
    });
  }
  setupAriaValidation(checkinForm);

  function showView(name) {
    viewCheckin.hidden = name !== 'checkin';
    viewMap.hidden = name !== 'map';
    viewBacking.hidden = name !== 'backing';
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  function populateFacultyDropdowns(filterHint) {
    const list = (activeCampusMap && activeCampusMap.facultyList) || [];
    const hintLower = (filterHint || '').toLowerCase();

    for (const selectEl of [facultySelect, backingFacultySelect]) {
      const prev = selectEl.value;
      selectEl.innerHTML = '<option value="">Any Available Faculty / Staff</option>';
      for (const f of list) {
        const opt = document.createElement('option');
        opt.value = `${f.name} (${f.stream})`;
        opt.textContent = `${f.name} — ${f.stream} (${f.role})`;
        selectEl.appendChild(opt);
      }
      if (prev && [...selectEl.options].some((o) => o.value === prev)) {
        selectEl.value = prev;
      } else if (hintLower) {
        // Auto-suggest matching stream faculty when user selects Commerce or Science
        const matched = list.find(
          (f) =>
            (hintLower.includes('commerce') && f.stream.toLowerCase().includes('commerce')) ||
            (hintLower.includes('science') && f.stream.toLowerCase().includes('science'))
        );
        if (matched) selectEl.value = `${matched.name} (${matched.stream})`;
      }
    }
  }

  // ---------- LIVE GEO-TAGGED SELFIE ----------

  function stopCamera() {
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      cameraStream = null;
    }
    selfieVideo.srcObject = null;
    selfieVideo.hidden = true;
  }

  function stampGeoTaggedSelfie(drawSourceFn) {
    const W = 480;
    const H = 360;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    drawSourceFn(ctx, W, H);

    if (!currentCoords.verified && activeCampusMap) {
      const gate = (activeCampusMap.graphNodes && activeCampusMap.graphNodes.main_gate) || { x: 500, y: 615 };
      const gps = campus.mapToGps(gate.x, gate.y, activeCampusMap.config);
      applyCoordinates(gps.lat, gps.lng, gate.x, gate.y, 'gate-selfie');
    }

    const now = new Date();
    const localTime = now.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });

    ctx.fillStyle = 'rgba(11, 19, 36, 0.84)';
    ctx.fillRect(0, H - 58, W, 58);
    ctx.fillStyle = '#5eead4';
    ctx.font = '700 12px Inter, Segoe UI, sans-serif';
    ctx.fillText(`GATE SELFIE • ${(activeCampusMap?.institution?.shortName || 'CAMPUS').toUpperCase()}`, 12, H - 36);
    ctx.fillStyle = '#f8fafc';
    ctx.font = '600 11.5px Inter, Segoe UI, sans-serif';
    ctx.fillText(`GPS: ${Number(currentCoords.lat).toFixed(5)}, ${Number(currentCoords.lng).toFixed(5)}  •  ${localTime}`, 12, H - 14);

    const dataUrl = c.toDataURL('image/jpeg', 0.85);
    selfieDataInput.value = dataUrl;
    selfieMeta = { lat: currentCoords.lat, lng: currentCoords.lng, capturedAt: now.toISOString(), localTime };

    selfiePreviewImg.src = dataUrl;
    selfiePreviewImg.hidden = false;
    selfiePlaceholder.hidden = true;
    btnCaptureSelfie.hidden = true;
    btnStartCamera.hidden = true;
    btnRetakeSelfie.hidden = false;
    selfieBox.classList.add('captured');
    selfieErrorEl.classList.remove('visible');
    selfieGeoMeta.textContent = `Photo ready! Location & time stamped (${localTime}).`;
    stopCamera();
  }

  btnStartCamera.addEventListener('click', async () => {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      selfieGeoMeta.textContent = 'Camera not available here — please tap "Sample Selfie (No Cam)".';
      return;
    }
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      selfieVideo.srcObject = cameraStream;
      selfieVideo.hidden = false;
      selfiePreviewImg.hidden = true;
      selfiePlaceholder.hidden = true;
      btnCaptureSelfie.hidden = false;
      btnStartCamera.hidden = true;
      btnRetakeSelfie.hidden = true;
      selfieGeoMeta.textContent = 'Look at the camera and tap "Click Selfie".';
    } catch {
      selfieGeoMeta.textContent = 'Camera could not open. You can tap "Sample Selfie (No Cam)" instead.';
    }
  });

  btnCaptureSelfie.addEventListener('click', () => {
    if (!selfieVideo.videoWidth) return;
    stampGeoTaggedSelfie((ctx, W, H) => { ctx.drawImage(selfieVideo, 0, 0, W, H); });
  });

  btnDemoSelfie.addEventListener('click', () => {
    stampGeoTaggedSelfie((ctx, W, H) => {
      const grad = ctx.createLinearGradient(0, 0, W, H);
      grad.addColorStop(0, '#0f3b4a');
      grad.addColorStop(1, '#1e293b');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#5eead4';
      ctx.beginPath();
      ctx.arc(W / 2, 128, 50, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(W / 2, 265, 92, Math.PI, 0);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.font = '700 14px Inter, Segoe UI, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('VISITOR PHOTO VERIFIED', W / 2, 38);
      ctx.textAlign = 'left';
    });
  });

  btnRetakeSelfie.addEventListener('click', () => {
    selfieDataInput.value = '';
    selfieMeta = null;
    selfieBox.classList.remove('captured');
    selfiePreviewImg.hidden = true;
    selfiePlaceholder.hidden = false;
    btnStartCamera.hidden = false;
    btnRetakeSelfie.hidden = true;
    selfieGeoMeta.textContent = 'Location & time are added automatically to your photo.';
  });

  // ---------- OFFLINE SYNC & DEAD ZONE ----------

  function enqueueSync(item) {
    const q = JSON.parse(localStorage.getItem(STORAGE_QUEUE_KEY) || '[]');
    q.push(item);
    localStorage.setItem(STORAGE_QUEUE_KEY, JSON.stringify(q));
  }

  async function flushSyncQueue() {
    if (!navigator.onLine) return;
    const q = JSON.parse(localStorage.getItem(STORAGE_QUEUE_KEY) || '[]');
    if (q.length === 0) return;
    const remaining = [];
    for (const item of q) {
      try {
        const res = await fetch(item.url, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(item.visitorToken ? { 'x-visitor-token': item.visitorToken } : {}),
          },
          body: JSON.stringify(item.payload),
        });
        if (!res.ok && res.status >= 500) remaining.push(item);
      } catch {
        remaining.push(item);
      }
    }
    localStorage.setItem(STORAGE_QUEUE_KEY, JSON.stringify(remaining));
  }

  function isOfflineActive() {
    const dz = activeCampusMap ? campus.getDeadZoneAt(currentCoords.mapX, currentCoords.mapY, activeCampusMap.config) : null;
    return browserOffline || simulatedDeadZone || Boolean(dz);
  }

  function updateNetworkAndOfflineUI() {
    const dz = activeCampusMap ? campus.getDeadZoneAt(currentCoords.mapX, currentCoords.mapY, activeCampusMap.config) : null;
    const offlineNow = isOfflineActive();

    if (browserOffline || simulatedDeadZone || dz) {
      networkPill.textContent = 'Offline Map';
      networkPill.className = 'pill pill-offline';
    } else {
      networkPill.textContent = 'Online';
      networkPill.className = 'pill pill-online';
    }

    if (!session || !session.visitor || session.visitor.status === 'exited') return;

    if (offlineNow) {
      const savedSnippet = localStorage.getItem(STORAGE_SNIPPET_KEY);
      if (savedSnippet) {
        offlineSnippetImg.src = savedSnippet;
        btnDownloadSnippetOffline.href = savedSnippet;
      }
      // Keep the live Google-Maps-style route tail & cached map visible even during low/no internet!
      liveMapShell.hidden = false;
      offlineSnippetPanel.hidden = false;
      if (interactiveMap) interactiveMap.render();
    } else {
      offlineSnippetPanel.hidden = true;
      liveMapShell.hidden = false;
      if (interactiveMap) interactiveMap.render();
    }
  }

  window.addEventListener('offline', () => { browserOffline = true; updateNetworkAndOfflineUI(); });
  window.addEventListener('online', () => { browserOffline = false; flushSyncQueue(); updateNetworkAndOfflineUI(); });

  setInterval(async () => {
    if (!navigator.onLine) {
      browserOffline = true;
      updateNetworkAndOfflineUI();
      return;
    }
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 2500);
      const res = await fetch('/api/health', { cache: 'no-store', signal: controller.signal });
      clearTimeout(t);
      const nextOffline = !res.ok;
      if (nextOffline !== browserOffline) {
        browserOffline = nextOffline;
        updateNetworkAndOfflineUI();
      }
      if (res.ok) flushSyncQueue();
    } catch {
      if (!browserOffline) {
        browserOffline = true;
        updateNetworkAndOfflineUI();
      }
    }
  }, 6000);

  // ---------- LIVE LOCATION ----------

  function setGpsBanner(kind, title, meta) {
    gpsBox.className = `gps-box ${kind}`;
    gpsStatusTitle.textContent = title;
    gpsStatusMeta.textContent = meta;
  }

  function applyCoordinates(lat, lng, mapX, mapY, source) {
    currentCoords = { lat, lng, mapX, mapY, source, verified: true };
    const cfg = activeCampusMap ? activeCampusMap.config : campus.DEFAULT_CONFIG;
    const inside = campus.isInsideCampus(mapX, mapY, cfg);

    if (inside) {
      const last = visitorTrail[visitorTrail.length - 1];
      if (!last || Math.hypot(mapX - last.x, mapY - last.y) >= 8) {
        visitorTrail.push({ x: mapX, y: mapY });
        if (visitorTrail.length > 80) visitorTrail.shift();
      }
      setGpsBanner('gps-ok', 'Location Ready — Inside Campus', `You are inside ${cfg.shortName || 'campus'}.`);
    } else {
      setGpsBanner('gps-out', 'Outside Campus Area', 'If you are testing from home, tap "I\'m at the Gate".');
    }

    if (session && session.visitor) handleVisitorPositionUpdate(inside);
  }

  function requestLiveGps() {
    if (!('geolocation' in navigator)) {
      setGpsBanner('gps-warn', 'Location Not Available', 'Tap "I\'m at the Gate" to continue.');
      return;
    }
    setGpsBanner('gps-warn', 'Checking your location…', 'Please tap Allow if your browser asks.');

    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const cfg = activeCampusMap ? activeCampusMap.config : campus.DEFAULT_CONFIG;
        const { latitude, longitude } = pos.coords;
        const pt = campus.gpsToMap(latitude, longitude, cfg);
        if (!campus.isInsideCampus(pt.x, pt.y, cfg)) {
          currentCoords = { lat: latitude, lng: longitude, mapX: pt.x, mapY: pt.y, source: 'gps', verified: true };
          setGpsBanner('gps-out', 'You Are Outside Campus', 'Testing from away? Tap "I\'m at the Gate" to start.');
          if (session && session.visitor) handleVisitorPositionUpdate(false);
        } else {
          applyCoordinates(latitude, longitude, pt.x, pt.y, 'gps');
        }
      },
      () => {
        setGpsBanner('gps-warn', 'Location Permission Needed', 'Allow location or tap "I\'m at the Gate".');
      },
      { enableHighAccuracy: true, timeout: 7000, maximumAge: 5000 }
    );

    if (geoWatchId === null) {
      geoWatchId = navigator.geolocation.watchPosition(
        (pos) => {
          if (currentCoords.source === 'gps' && activeCampusMap) {
            const pt = campus.gpsToMap(pos.coords.latitude, pos.coords.longitude, activeCampusMap.config);
            applyCoordinates(pos.coords.latitude, pos.coords.longitude, pt.x, pt.y, 'gps');
          }
        },
        () => {},
        { enableHighAccuracy: true, maximumAge: 4000 }
      );
    }
  }

  btnRequestGps.addEventListener('click', requestLiveGps);
  btnGateSim.addEventListener('click', () => {
    const cfg = activeCampusMap ? activeCampusMap.config : campus.DEFAULT_CONFIG;
    const gate = (activeCampusMap && activeCampusMap.graphNodes && activeCampusMap.graphNodes.main_gate) || { x: 500, y: 615 };
    const gps = campus.mapToGps(gate.x, gate.y, cfg);
    applyCoordinates(gps.lat, gps.lng, gate.x, gate.y, 'simulator');
  });

  // ---------- WORK SHUTTER ----------

  function renderShutterOptions(queryText) {
    if (!activeCampusMap) return;
    const q = (queryText || '').trim().toLowerCase();
    shutterOptionsList.innerHTML = '';

    if (queryText && queryText.trim().length >= 2) {
      const customText = queryText.trim();
      const resolvedPreview = campus.resolveWorkSelection(customText, null, activeCampusMap);
      const bldg = activeCampusMap.buildings.find((b) => b.id === resolvedPreview.buildingId);
      const customBtn = document.createElement('button');
      customBtn.type = 'button';
      customBtn.className = 'shutter-item shutter-item-custom';
      customBtn.innerHTML = `
        <div>
          <div class="shutter-item-title">Use: "${escapeHtml(customText)}"</div>
          <div class="shutter-item-meta">${escapeHtml(bldg ? bldg.name : 'Admin Block')}</div>
        </div>
        <span class="shutter-cat">Custom</span>
      `;
      customBtn.addEventListener('click', () => {
        selectWorkFromShutter({
          workId: '',
          workTitle: customText,
          buildingName: bldg ? bldg.shortLabel : 'Admin Block',
        });
      });
      shutterOptionsList.appendChild(customBtn);
    }

    const matches = (activeCampusMap.workOptions || []).filter((opt) => {
      if (!q) return true;
      const bldg = activeCampusMap.buildings.find((b) => b.id === opt.buildingId);
      const hay = `${opt.title} ${opt.category} ${opt.room} ${opt.keywords || ''} ${bldg ? bldg.name : ''}`.toLowerCase();
      return q.split(/\s+/).every((part) => hay.includes(part));
    });

    if (matches.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'hint';
      empty.style.padding = '0.75rem 0.25rem';
      empty.textContent = 'Tap the blue box above to use what you typed.';
      shutterOptionsList.appendChild(empty);
      return;
    }

    for (const opt of matches) {
      const bldg = activeCampusMap.buildings.find((b) => b.id === opt.buildingId);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'shutter-item';
      btn.setAttribute('role', 'option');
      btn.innerHTML = `
        <div>
          <div class="shutter-item-title">${escapeHtml(opt.title)}</div>
          <div class="shutter-item-meta">${escapeHtml(bldg ? bldg.name : '')} • ${escapeHtml(opt.room)}</div>
        </div>
        <span class="shutter-cat">${escapeHtml(opt.category)}</span>
      `;
      btn.addEventListener('click', () => {
        selectWorkFromShutter({
          workId: opt.id,
          workTitle: opt.title,
          buildingName: bldg ? `${bldg.shortLabel} (${opt.room})` : opt.room,
        });
      });
      shutterOptionsList.appendChild(btn);
    }
  }

  function openWorkShutter(mode) {
    shutterTargetMode = mode;
    shutterSearchInput.value = '';
    renderShutterOptions('');
    shutterDialog.showModal();
    setTimeout(() => shutterSearchInput.focus(), 50);
  }

  function selectWorkFromShutter({ workId, workTitle, buildingName }) {
    if (shutterTargetMode === 'checkin') {
      selectedWorkTitle.value = workTitle;
      selectedWorkId.value = workId;
      selectedWorkDisplay.className = '';
      selectedWorkDisplay.innerHTML = `
        <span class="shutter-value-title">${escapeHtml(workTitle)}</span>
        <span class="shutter-value-sub">${escapeHtml(buildingName)}</span>
      `;
      btnOpenShutter.classList.add('has-value');
      workErrorEl.classList.remove('visible');
    } else {
      backingWorkTitle.value = workTitle;
      backingWorkId.value = workId;
      backingWorkDisplay.className = '';
      backingWorkDisplay.innerHTML = `
        <span class="shutter-value-title">${escapeHtml(workTitle)}</span>
        <span class="shutter-value-sub">${escapeHtml(buildingName)}</span>
      `;
      btnOpenBackingShutter.classList.add('has-value');
      backingWorkError.classList.remove('visible');
    }
    populateFacultyDropdowns(workTitle);
    shutterDialog.close();
  }

  btnOpenShutter.addEventListener('click', () => openWorkShutter('checkin'));
  btnOpenBackingShutter.addEventListener('click', () => openWorkShutter('backing'));
  btnCloseShutter.addEventListener('click', () => shutterDialog.close());
  shutterSearchInput.addEventListener('input', (e) => renderShutterOptions(e.target.value));
  shutterSearchInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing) {
      e.preventDefault();
      const first = shutterOptionsList.querySelector('button.shutter-item');
      if (first) first.click();
    }
  });

  // ---------- CHECK-IN SUBMIT ----------

  checkinForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    let firstInvalid = null;
    if (!selfieDataInput.value) {
      selfieErrorEl.classList.add('visible');
      firstInvalid = btnStartCamera;
    }
    for (const field of [inputName, inputFrom, inputPhone]) {
      if (!field.checkValidity()) {
        field.classList.add('user-invalid-fallback');
        field.setAttribute('aria-invalid', 'true');
        if (!firstInvalid) firstInvalid = field;
      }
    }
    if (!selectedWorkTitle.value.trim()) {
      workErrorEl.classList.add('visible');
      if (!firstInvalid) firstInvalid = btnOpenShutter;
    }
    if (firstInvalid) {
      firstInvalid.focus();
      return;
    }

    if (!currentCoords.verified && activeCampusMap) {
      const gate = (activeCampusMap.graphNodes && activeCampusMap.graphNodes.main_gate) || { x: 500, y: 615 };
      const gps = campus.mapToGps(gate.x, gate.y, activeCampusMap.config);
      currentCoords = { lat: gps.lat, lng: gps.lng, mapX: gate.x, mapY: gate.y, source: 'gate-scan', verified: true };
    }

    btnSubmitCheckin.disabled = true;
    btnSubmitCheckin.textContent = 'Opening Map…';

    try {
      const payload = {
        college: activeCampusMap.institution.slug,
        institutionId: activeCampusMap.institution.id,
        name: inputName.value.trim(),
        originFrom: inputFrom.value.trim(),
        phone: inputPhone.value.trim(),
        workTitle: selectedWorkTitle.value.trim(),
        workId: selectedWorkId.value.trim() || undefined,
        facultyName: facultySelect.value || undefined,
        lat: currentCoords.lat,
        lng: currentCoords.lng,
        mapX: currentCoords.mapX,
        mapY: currentCoords.mapY,
        locationSource: currentCoords.source,
        entryTime: new Date().toISOString(),
        selfieData: selfieDataInput.value,
        selfieLat: selfieMeta ? selfieMeta.lat : currentCoords.lat,
        selfieLng: selfieMeta ? selfieMeta.lng : currentCoords.lng,
        selfieCapturedAt: selfieMeta ? selfieMeta.capturedAt : new Date().toISOString(),
      };

      const res = await fetch('/api/visitors', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        alert(data.error || 'Could not complete check-in.');
        return;
      }

      session = {
        institution: data.institution,
        campusMap: activeCampusMap,
        visitor: data.visitor,
        visitorToken: data.visitorToken,
        work: data.work,
        route: data.route,
      };
      localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(session));
      enterMapView();
    } catch {
      alert('Network error. Please check your connection and try again.');
    } finally {
      btnSubmitCheckin.disabled = false;
      btnSubmitCheckin.textContent = 'Show My Campus Map';
    }
  });

  // ---------- MAP VIEW ----------

  function buildDirectionsAndFloors(route, targetBuilding, work) {
    directionsList.innerHTML = '';
    const facultyText = session.visitor.faculty_name ? ` • Meeting: ${session.visitor.faculty_name}` : '';
    workRoomDetail.textContent = `${targetBuilding.name} • ${work.room}${facultyText}`;

    const steps = [
      `Follow the blue dotted path on the map (${route.distanceMeters} m, about ${route.walkMinutes} min walk) to ${targetBuilding.shortLabel}.`,
    ];
    if (targetBuilding.hasDeadZone) {
      steps.push(`Note: Some rooms inside ${targetBuilding.shortLabel} have weak signal — your map image is already saved offline.`);
    }
    steps.push(`Finished your work? Tap "I Finished This Work — Pick Next Work" below.`);

    for (const text of steps) {
      const li = document.createElement('li');
      li.textContent = text;
      directionsList.appendChild(li);
    }

    indoorFloorsWrap.innerHTML = '';
    for (const fl of targetBuilding.floors || []) {
      const div = document.createElement('div');
      div.className = 'floor-card';
      div.innerHTML = `
        <h3>${escapeHtml(fl.name)}</h3>
        <div class="room-pill-row">
          ${(fl.rooms || []).map((r) => `<span class="room-pill">${escapeHtml(r)}</span>`).join('')}
        </div>
      `;
      indoorFloorsWrap.appendChild(div);
    }
  }

  function refreshRouteAndSnippet() {
    if (!session || !activeCampusMap) return;
    const targetBuildingId = session.work.buildingId;
    const targetBuilding = activeCampusMap.buildings.find((b) => b.id === targetBuildingId) || activeCampusMap.buildings[0];
    const route = campus.computeRoute(currentCoords.mapX, currentCoords.mapY, targetBuildingId, activeCampusMap);
    session.route = route;

    hudDestination.textContent = targetBuilding.shortLabel;
    hudDistance.textContent = `${route.distanceMeters} m`;
    hudEta.textContent = `${route.walkMinutes} min walk`;
    buildDirectionsAndFloors(route, targetBuilding, session.work);

    const mapState = {
      campusMap: activeCampusMap,
      visitorX: currentCoords.mapX,
      visitorY: currentCoords.mapY,
      visitorTrail,
      targetBuildingId,
      routePoints: route.points,
      workRangeRadius: session.work.workRangeRadius || 125,
      workTitle: session.work.title,
      visitorName: session.visitor.name,
      distanceMeters: route.distanceMeters,
      walkMinutes: route.walkMinutes,
      showWorkMask: true,
    };

    if (!interactiveMap) {
      interactiveMap = new mapEngine.InteractiveCampusMap(canvasEl, (clickX, clickY) => {
        const gps = campus.mapToGps(clickX, clickY, activeCampusMap.config);
        applyCoordinates(gps.lat, gps.lng, clickX, clickY, 'simulator');
      });
    }
    interactiveMap.setState(mapState);

    const snippetDataUrl = mapEngine.generateWorkSnippetImage(mapState);
    localStorage.setItem(STORAGE_SNIPPET_KEY, snippetDataUrl);
    offlineSnippetImg.src = snippetDataUrl;
    previewSnippetImg.src = snippetDataUrl;
    btnDownloadSnippetOffline.href = snippetDataUrl;
    btnDownloadSnippetModal.href = snippetDataUrl;
  }

  function enterMapView() {
    if (!session || !session.visitor) return;
    if (session.campusMap) activeCampusMap = session.campusMap;
    showView('map');

    const v = session.visitor;
    passVisitorName.textContent = `${v.name} (${v.origin_from})`;
    passVisitorMeta.textContent = `${v.current_work}${v.faculty_name ? ' • ' + v.faculty_name : ''} • In: ${v.entry_time_local}`;
    if (v.selfie_data) {
      passSelfieThumb.src = v.selfie_data;
      passSelfieThumb.hidden = false;
    }

    if (v.status === 'exited' || !campus.isInsideCampus(currentCoords.mapX, currentCoords.mapY, activeCampusMap.config)) {
      lockMapForExit(v.exit_time_local || new Date().toLocaleString());
      return;
    }

    geofenceLockPanel.hidden = true;
    activeMapContainer.hidden = false;
    campusRangeBadge.textContent = 'Inside Campus';
    campusRangeBadge.className = 'pill pill-online';

    refreshRouteAndSnippet();
    interactiveMap.focusRoute(session.route.points);
    updateNetworkAndOfflineUI();
  }

  function lockMapForExit(exitTimeLabel) {
    geofenceLockPanel.hidden = false;
    activeMapContainer.hidden = true;
    campusRangeBadge.textContent = 'Outside Campus';
    campusRangeBadge.className = 'pill pill-danger';
    exitTimeSummary.textContent = `Exit Time: ${exitTimeLabel}`;
  }

  async function handleVisitorPositionUpdate(inside) {
    if (!session || !session.visitor) return;
    const nowIso = new Date().toISOString();

    if (!inside) {
      const localExit = new Date(nowIso).toLocaleString('en-IN', {
        year: 'numeric',
        month: 'short',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: true,
      });

      session.visitor.status = 'exited';
      session.visitor.inside_campus = 0;
      session.visitor.exit_time = session.visitor.exit_time || nowIso;
      session.visitor.exit_time_local = session.visitor.exit_time_local || localExit;
      localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(session));

      lockMapForExit(session.visitor.exit_time_local);

      const exitPayload = {
        lat: currentCoords.lat,
        lng: currentCoords.lng,
        mapX: currentCoords.mapX,
        mapY: currentCoords.mapY,
        exitTime: session.visitor.exit_time,
      };
      try {
        const res = await fetch(`/api/visitors/${encodeURIComponent(session.visitor.id)}/exit`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-visitor-token': session.visitorToken || '',
          },
          body: JSON.stringify(exitPayload),
        });
        if (res.status === 404 || res.status === 401) {
          localStorage.removeItem(STORAGE_SESSION_KEY);
          session = null;
          showView('checkin');
          return;
        }
        if (!res.ok) throw new Error('exit sync failed');
      } catch {
        enqueueSync({
          url: `/api/visitors/${encodeURIComponent(session.visitor.id)}/exit`,
          visitorToken: session.visitorToken,
          payload: exitPayload,
        });
      }
      return;
    }

    if (session.visitor.status === 'exited') return;

    refreshRouteAndSnippet();
    updateNetworkAndOfflineUI();

    const nowMs = Date.now();
    if (nowMs - lastLocationPushMs > 1200 && !browserOffline) {
      lastLocationPushMs = nowMs;
      fetch(`/api/visitors/${encodeURIComponent(session.visitor.id)}/location`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-visitor-token': session.visitorToken || '',
        },
        body: JSON.stringify({
          lat: currentCoords.lat,
          lng: currentCoords.lng,
          mapX: currentCoords.mapX,
          mapY: currentCoords.mapY,
          locationSource: currentCoords.source,
          simulatedOffline: simulatedDeadZone,
          timestamp: nowIso,
        }),
      })
        .then((r) => {
          if (r.status === 404 || r.status === 401) {
            localStorage.removeItem(STORAGE_SESSION_KEY);
            session = null;
            visitorTrail = [];
            showView('checkin');
            return null;
          }
          return r.ok ? r.json() : null;
        })
        .then((data) => {
          if (data && data.visitor) {
            session.visitor = data.visitor;
            localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(session));
          }
        })
        .catch(() => {});
    }
  }

  btnResetZoom.addEventListener('click', () => {
    if (interactiveMap && session) interactiveMap.focusRoute(session.route.points);
  });
  btnPreviewSnippet.addEventListener('click', () => {
    const saved = localStorage.getItem(STORAGE_SNIPPET_KEY);
    if (saved) {
      previewSnippetImg.src = saved;
      btnDownloadSnippetModal.href = saved;
    }
    snippetDialog.showModal();
  });
  btnCloseSnippetDlg.addEventListener('click', () => snippetDialog.close());

  // ---------- BACKING FLOW ----------

  function openBackingScreen() {
    if (!session || !session.visitor) return;
    const v = session.visitor;
    backingProfileSummary.innerHTML = `
      <div class="gps-row">
        <div>
          <div class="gps-title">${escapeHtml(v.name)} • ${escapeHtml(v.phone)}</div>
          <div class="gps-meta">From: ${escapeHtml(v.origin_from)} • Entered: ${escapeHtml(v.entry_time_local)}</div>
        </div>
        <span class="badge">${v.works ? v.works.length : 1} visit(s)</span>
      </div>
    `;
    backingWorkTitle.value = '';
    backingWorkId.value = '';
    backingWorkDisplay.className = 'shutter-placeholder';
    backingWorkDisplay.textContent = 'Tap to choose or type next work…';
    btnOpenBackingShutter.classList.remove('has-value');
    backingWorkError.classList.remove('visible');
    populateFacultyDropdowns('');
    showView('backing');
  }

  async function submitNewWork(workTitle, workId, facultyName) {
    if (!session || !session.visitor) return;
    const payload = {
      workTitle,
      workId: workId || undefined,
      facultyName: facultyName || undefined,
      lat: currentCoords.lat,
      lng: currentCoords.lng,
      mapX: currentCoords.mapX,
      mapY: currentCoords.mapY,
      timestamp: new Date().toISOString(),
    };

    try {
      const res = await fetch(`/api/visitors/${encodeURIComponent(session.visitor.id)}/work`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-visitor-token': session.visitorToken || '',
        },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (res.status === 404 || res.status === 401) {
        localStorage.removeItem(STORAGE_SESSION_KEY);
        session = null;
        visitorTrail = [];
        showView('checkin');
        return;
      }
      if (!res.ok) {
        alert(data.error || 'Unable to update work.');
        return;
      }
      session.visitor = data.visitor;
      session.work = data.work;
      session.route = data.route;
      localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(session));
      enterMapView();
    } catch {
      const resolved = campus.resolveWorkSelection(workTitle, workId, activeCampusMap);
      const route = campus.computeRoute(currentCoords.mapX, currentCoords.mapY, resolved.buildingId, activeCampusMap);
      session.visitor.current_work = resolved.title;
      session.visitor.current_building_id = resolved.buildingId;
      if (facultyName) session.visitor.faculty_name = facultyName;
      session.work = resolved;
      session.route = route;
      localStorage.setItem(STORAGE_SESSION_KEY, JSON.stringify(session));
      enqueueSync({
        url: `/api/visitors/${encodeURIComponent(session.visitor.id)}/work`,
        visitorToken: session.visitorToken,
        payload,
      });
      enterMapView();
    }
  }

  btnWorkCompleted.addEventListener('click', openBackingScreen);
  btnReturnGate.addEventListener('click', () => {
    const exitOpt = (activeCampusMap.workOptions || []).find((w) => w.buildingId === 'main_gate');
    submitNewWork(exitOpt ? exitOpt.title : 'Exit Campus — Back to Main Gate', exitOpt ? exitOpt.id : '');
  });
  btnCancelBacking.addEventListener('click', () => showView('map'));

  backingForm.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!backingWorkTitle.value.trim()) {
      backingWorkError.classList.add('visible');
      btnOpenBackingShutter.focus();
      return;
    }
    submitNewWork(backingWorkTitle.value.trim(), backingWorkId.value.trim(), backingFacultySelect.value);
  });

  btnNewCheckin.addEventListener('click', () => {
    localStorage.removeItem(STORAGE_SESSION_KEY);
    localStorage.removeItem(STORAGE_SNIPPET_KEY);
    session = null;
    visitorTrail = [];
    simulatedDeadZone = false;
    checkinForm.reset();
    selectedWorkTitle.value = '';
    selectedWorkId.value = '';
    selectedWorkDisplay.className = 'shutter-placeholder';
    selectedWorkDisplay.textContent = 'Choose Admission, Results, or type your work…';
    btnOpenShutter.classList.remove('has-value');
    btnRetakeSelfie.click();

    const gate = (activeCampusMap && activeCampusMap.graphNodes && activeCampusMap.graphNodes.main_gate) || { x: 500, y: 615 };
    const gps = campus.mapToGps(gate.x, gate.y, activeCampusMap ? activeCampusMap.config : campus.DEFAULT_CONFIG);
    applyCoordinates(gps.lat, gps.lng, gate.x, gate.y, 'simulator');
    showView('checkin');
  });

  simWalkStepBtn.addEventListener('click', () => {
    if (!session || !session.route || session.route.points.length < 2) return;
    const nextPt = session.route.points[1];
    const dx = nextPt.x - currentCoords.mapX;
    const dy = nextPt.y - currentCoords.mapY;
    const dist = Math.hypot(dx, dy);
    const step = 45;
    let nx = nextPt.x;
    let ny = nextPt.y;
    if (dist > step) {
      nx = currentCoords.mapX + (dx / dist) * step;
      ny = currentCoords.mapY + (dy / dist) * step;
    }
    const gps = campus.mapToGps(nx, ny, activeCampusMap.config);
    applyCoordinates(gps.lat, gps.lng, nx, ny, 'simulator');
  });

  simArriveBtn.addEventListener('click', () => {
    if (!session || !activeCampusMap) return;
    const bldg = activeCampusMap.buildings.find((b) => b.id === session.work.buildingId);
    if (!bldg) return;
    const gps = campus.mapToGps(bldg.x, bldg.y, activeCampusMap.config);
    applyCoordinates(gps.lat, gps.lng, bldg.x, bldg.y, 'simulator');
  });

  simDeadZoneBtn.addEventListener('click', () => {
    simulatedDeadZone = !simulatedDeadZone;
    updateNetworkAndOfflineUI();
  });

  simExitCampusBtn.addEventListener('click', () => {
    const outX = 500;
    const outY = 690;
    const gps = campus.mapToGps(outX, outY, activeCampusMap.config);
    applyCoordinates(gps.lat, gps.lng, outX, outY, 'simulator');
  });

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  async function loadCampus(slug) {
    const res = await fetch(`/api/campus?college=${encodeURIComponent(slug || '')}`);
    const data = await res.json();
    activeCampusMap = data;
    brandCollegeName.textContent = data.institution.name;
    heroCollegeDesc.textContent = `Welcome to ${data.institution.name}. Share your location, snap a quick selfie, and pick your work or faculty.`;
    populateFacultyDropdowns('');

    const params = new URLSearchParams(window.location.search);
    const nodeKey = params.get('node');
    if (nodeKey && data.graphNodes && data.graphNodes[nodeKey]) {
      const n = data.graphNodes[nodeKey];
      const gps = campus.mapToGps(n.x, n.y, data.config);
      currentCoords = { lat: gps.lat, lng: gps.lng, mapX: n.x, mapY: n.y, source: 'qr-node', verified: true };
      setGpsBanner('gps-ok', 'Gate Location Confirmed', 'Ready for check-in.');
    }
  }

  collegeSelect.addEventListener('change', async () => {
    await loadCampus(collegeSelect.value);
    const gate = (activeCampusMap.graphNodes && activeCampusMap.graphNodes.main_gate) || { x: 500, y: 615 };
    const gps = campus.mapToGps(gate.x, gate.y, activeCampusMap.config);
    if (currentCoords.source !== 'gps') {
      applyCoordinates(gps.lat, gps.lng, gate.x, gate.y, 'simulator');
    }
  });

  (async function init() {
    flushSyncQueue();
    const params = new URLSearchParams(window.location.search);
    const urlCollege = params.get('college') || '';

    try {
      const instRes = await fetch('/api/institutions');
      const instData = await instRes.json();
      collegeSelect.innerHTML = '';
      for (const inst of instData.institutions || []) {
        const opt = document.createElement('option');
        opt.value = inst.slug;
        opt.textContent = inst.short_name;
        if (urlCollege && inst.slug === urlCollege) opt.selected = true;
        collegeSelect.appendChild(opt);
      }
      await loadCampus(urlCollege || (instData.institutions[0] && instData.institutions[0].slug));
    } catch {
      // Offline fallback
    }

    const raw = localStorage.getItem(STORAGE_SESSION_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.visitor) {
          // If online, verify session still exists on server; if 404/401, clear stale session cleanly
          if (navigator.onLine) {
            try {
              const checkRes = await fetch(`/api/visitors/${encodeURIComponent(parsed.visitor.id)}`, {
                headers: { 'x-visitor-token': parsed.visitorToken || '' },
              });
              if (checkRes.status === 404 || checkRes.status === 401) {
                localStorage.removeItem(STORAGE_SESSION_KEY);
                localStorage.removeItem(STORAGE_SNIPPET_KEY);
                requestLiveGps();
                updateNetworkAndOfflineUI();
                return;
              }
            } catch {
              // Offline: allow cached session to restore!
            }
          }
          session = parsed;
          if (parsed.campusMap) activeCampusMap = parsed.campusMap;
          if (typeof parsed.visitor.last_map_x === 'number' && typeof parsed.visitor.last_map_y === 'number') {
            currentCoords = {
              lat: parsed.visitor.last_lat,
              lng: parsed.visitor.last_lng,
              mapX: parsed.visitor.last_map_x,
              mapY: parsed.visitor.last_map_y,
              source: parsed.visitor.location_source || 'simulator',
              verified: true,
            };
          }
          enterMapView();
          return;
        }
      } catch {
        localStorage.removeItem(STORAGE_SESSION_KEY);
      }
    }

    if (!currentCoords.verified) requestLiveGps();
    updateNetworkAndOfflineUI();
  })();
})();
