(function () {
  const campus = window.NAV_CAMPUS;
  const mapEngine = window.NAV_MAP_ENGINE;

  const STORAGE_SESSION_KEY = 'nav_visitor_session_v4';
  const STORAGE_SNIPPET_KEY = 'nav_offline_snippet_v4';
  const STORAGE_QUEUE_KEY = 'nav_offline_sync_queue_v4';
  const STORAGE_CAMPUS_CACHE_KEY = 'nav_campus_map_cache_v4';

  const brandCollegeTitle = document.getElementById('brand-college-title');
  const brandOfficeHours = document.getElementById('brand-office-hours');
  const networkPill = document.getElementById('network-pill');
  const checkinHeading = document.getElementById('checkin-heading');
  const heroCollegeDesc = document.getElementById('hero-college-desc');
  const footerContactText = document.getElementById('footer-contact-text');
  const officeHoursBanner = document.getElementById('office-hours-banner');
  const officeHoursMsg = document.getElementById('office-hours-msg');

  const viewCheckin = document.getElementById('view-checkin');
  const viewMap = document.getElementById('view-map');
  const viewBacking = document.getElementById('view-backing');

  const gpsBox = document.getElementById('gps-box');
  const gpsStatusTitle = document.getElementById('gps-status-title');
  const gpsStatusMeta = document.getElementById('gps-status-meta');
  const btnRequestGps = document.getElementById('btn-request-gps');

  const selfieBox = document.getElementById('selfie-box');
  const selfieVideo = document.getElementById('selfie-video');
  const faceOverlay = document.getElementById('face-overlay');
  const selfiePreviewImg = document.getElementById('selfie-preview-img');
  const selfiePlaceholder = document.getElementById('selfie-placeholder');
  const selfieGeoMeta = document.getElementById('selfie-geo-meta');
  const btnStartCamera = document.getElementById('btn-start-camera');
  const btnCaptureSelfie = document.getElementById('btn-capture-selfie');
  const btnRetakeSelfie = document.getElementById('btn-retake-selfie');
  const selfieDataInput = document.getElementById('selfie-data-input');
  const selfieFaceVerified = document.getElementById('selfie-face-verified');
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
  const lockTitle = document.getElementById('lock-title');
  const lockDesc = document.getElementById('lock-desc');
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

  const outsideErrorDialog = document.getElementById('outside-error-dialog');
  const outsideDlgTitle = document.getElementById('outside-dlg-title');
  const outsideDlgDesc = document.getElementById('outside-dlg-desc');
  const btnRetryOutsideLocation = document.getElementById('btn-retry-outside-location');

  let activeCampusMap = null;
  let shutterTargetMode = 'checkin';
  let currentCoords = { mapX: null, mapY: null, lat: null, lng: null, source: 'gps', verified: false };
  let session = null;
  let browserOffline = !navigator.onLine;
  let geoWatchId = null;
  let interactiveMap = null;
  let lastLocationPushMs = 0;
  let cameraStream = null;
  let selfieMeta = null;
  let visitorTrail = [];
  let faceDetectTimer = null;
  let faceDetectedNow = false;
  let faceDetectBusy = false;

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

  if (outsideErrorDialog) {
    outsideErrorDialog.addEventListener('cancel', (e) => {
      e.preventDefault();
    });
  }

  function showOutsideCampusCenterError(shortName) {
    if (!outsideErrorDialog) return;
    if (outsideDlgTitle) outsideDlgTitle.textContent = `Outside ${shortName || 'IIT Bombay'} Campus`;
    if (outsideDlgDesc) {
      outsideDlgDesc.textContent = `You are currently outside ${shortName || 'IIT Bombay'}, so visitor check-in is closed. Please step inside the campus gate and tap Check My Location Again.`;
    }
    stopCamera();
    if (!outsideErrorDialog.open) {
      outsideErrorDialog.showModal();
    }
  }

  function hideOutsideCampusCenterError() {
    if (outsideErrorDialog && outsideErrorDialog.open) {
      outsideErrorDialog.close();
    }
  }

  if (btnRetryOutsideLocation) {
    btnRetryOutsideLocation.addEventListener('click', async () => {
      btnRetryOutsideLocation.disabled = true;
      btnRetryOutsideLocation.textContent = 'Checking…';
      try {
        if (navigator.onLine) {
          const res = await fetch('/api/campus', { cache: 'no-store' });
          if (res.ok) {
            activeCampusMap = await res.json();
            localStorage.setItem(STORAGE_CAMPUS_CACHE_KEY, JSON.stringify(activeCampusMap));
          }
        }
      } catch {
        // Ignore transient network errors
      } finally {
        btnRetryOutsideLocation.disabled = false;
        btnRetryOutsideLocation.textContent = 'Check My Location Again';
      }
      requestLiveGps();
    });
  }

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

  function applyCollegeBranding(data) {
    const cfg = data.config || {};
    brandCollegeTitle.textContent = cfg.name || 'Campus Guide';
    brandOfficeHours.textContent = `Office Hours: ${cfg.officeStart || '09:00'} – ${cfg.officeEnd || '18:00'}`;
    checkinHeading.textContent = cfg.welcomeTitle || 'Welcome to Our College';
    heroCollegeDesc.textContent =
      cfg.welcomeSubtitle ||
      'Namaste! Please allow your location and camera to take a quick selfie and get accurate campus directions.';
    footerContactText.textContent = cfg.contactInfo || 'Main Gate Security & Visitor Help Desk';

    const oh = campus.isWithinOfficeHours(cfg);
    if (!oh.within) {
      officeHoursBanner.hidden = false;
      officeHoursMsg.textContent = `Current time (${oh.currentTime}) is outside office hours (${oh.officeStart} – ${oh.officeEnd}). Previous visitor passes expire after office hours — please re-fill the check-in form.`;
    } else {
      officeHoursBanner.hidden = true;
    }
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
        const matched = list.find(
          (f) =>
            (hintLower.includes('commerce') && f.stream.toLowerCase().includes('commerce')) ||
            (hintLower.includes('science') && f.stream.toLowerCase().includes('science'))
        );
        if (matched) selectEl.value = `${matched.name} (${matched.stream})`;
      }
    }
  }

  // ---------- MANDATORY LIVE CAMERA SELFIE ----------

  function drawFaceGuide(result) {
    if (!faceOverlay) return;
    const vw = selfieVideo.videoWidth || 320;
    const vh = selfieVideo.videoHeight || 240;
    if (faceOverlay.width !== vw) faceOverlay.width = vw;
    if (faceOverlay.height !== vh) faceOverlay.height = vh;
    const ctx = faceOverlay.getContext('2d');
    ctx.clearRect(0, 0, vw, vh);

    const detected = Boolean(result && result.detected);
    ctx.lineWidth = 3;
    ctx.strokeStyle = detected ? '#22c55e' : '#f59e0b';
    if (detected && result.box) {
      const b = result.box;
      ctx.strokeRect(b.x, b.y, b.width, b.height);
    } else {
      ctx.setLineDash([6, 5]);
      ctx.beginPath();
      ctx.ellipse(vw / 2, vh / 2, vw * 0.22, vh * 0.34, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  function stopCamera() {
    if (faceDetectTimer) {
      clearInterval(faceDetectTimer);
      faceDetectTimer = null;
    }
    faceDetectedNow = false;
    faceDetectBusy = false;
    if (faceOverlay) {
      const ctx = faceOverlay.getContext('2d');
      ctx.clearRect(0, 0, faceOverlay.width, faceOverlay.height);
      faceOverlay.hidden = true;
    }
    if (cameraStream) {
      cameraStream.getTracks().forEach((t) => t.stop());
      cameraStream = null;
    }
    selfieVideo.srcObject = null;
    selfieVideo.hidden = true;
    btnCaptureSelfie.disabled = true;
  }

  async function startCameraStream() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      selfieGeoMeta.textContent = 'Camera is not available on this device. Please open on a phone or laptop with a camera.';
      return;
    }
    stopCamera();
    try {
      cameraStream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      selfieVideo.srcObject = cameraStream;
      selfieVideo.hidden = false;
      if (faceOverlay) faceOverlay.hidden = false;
      selfiePreviewImg.hidden = true;
      selfiePlaceholder.hidden = true;
      btnCaptureSelfie.hidden = false;
      btnCaptureSelfie.disabled = true;
      btnStartCamera.hidden = true;
      btnRetakeSelfie.hidden = true;
      selfieFaceVerified.value = 'false';
      faceDetectedNow = false;
      selfieGeoMeta.textContent = 'Looking for your face… Please look at the camera.';

      faceDetectTimer = setInterval(async () => {
        if (document.hidden || faceDetectBusy || !selfieVideo.videoWidth || selfieVideo.hidden) return;
        if (!window.NAV_FACE_DETECT || typeof window.NAV_FACE_DETECT.detectFaceInVideo !== 'function') return;
        faceDetectBusy = true;
        try {
          const result = await window.NAV_FACE_DETECT.detectFaceInVideo(selfieVideo);
          if (!cameraStream || selfieVideo.hidden) return;
          faceDetectedNow = Boolean(result && result.detected);
          btnCaptureSelfie.disabled = !faceDetectedNow;
          drawFaceGuide(result);
          if (faceDetectedNow) {
            selfieGeoMeta.textContent = 'Face ready — tap "Take Photo" now.';
          } else {
            selfieGeoMeta.textContent = (result && result.reason) || 'Please center your face inside the circle.';
          }
        } finally {
          faceDetectBusy = false;
        }
      }, 240);
    } catch {
      selfieGeoMeta.textContent = 'Camera was blocked. Please allow camera access and tap "Open Camera".';
    }
  }

  btnStartCamera.addEventListener('click', startCameraStream);

  btnCaptureSelfie.addEventListener('click', () => {
    if (!selfieVideo.videoWidth || !faceDetectedNow) {
      selfieGeoMeta.textContent = 'Face not detected. Please look at the camera first.';
      return;
    }
    const W = 480;
    const H = 360;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    ctx.drawImage(selfieVideo, 0, 0, W, H);

    const now = new Date();
    const localTime = now.toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: true,
    });

    const latLabel = currentCoords.verified ? Number(currentCoords.lat).toFixed(5) : 'GPS pending';
    const lngLabel = currentCoords.verified ? Number(currentCoords.lng).toFixed(5) : '';

    ctx.fillStyle = 'rgba(20, 40, 20, 0.86)';
    ctx.fillRect(0, H - 58, W, 58);
    ctx.fillStyle = '#bbf7d0';
    ctx.font = '700 12px Inter, Segoe UI, sans-serif';
    ctx.fillText(`LIVE GATE SELFIE • ${(activeCampusMap?.config?.shortName || 'CAMPUS').toUpperCase()}`, 12, H - 36);
    ctx.fillStyle = '#ffffff';
    ctx.font = '600 11.5px Inter, Segoe UI, sans-serif';
    ctx.fillText(`GPS: ${latLabel}${lngLabel ? ', ' + lngLabel : ''}  •  ${localTime}`, 12, H - 14);

    const dataUrl = c.toDataURL('image/jpeg', 0.85);
    selfieDataInput.value = dataUrl;
    selfieFaceVerified.value = 'true';
    selfieMeta = {
      lat: currentCoords.lat,
      lng: currentCoords.lng,
      capturedAt: now.toISOString(),
      localTime,
      faceVerified: true,
    };

    selfiePreviewImg.src = dataUrl;
    selfiePreviewImg.hidden = false;
    selfiePlaceholder.hidden = true;
    btnCaptureSelfie.hidden = true;
    btnStartCamera.hidden = true;
    btnRetakeSelfie.hidden = false;
    selfieBox.classList.add('captured');
    selfieErrorEl.classList.remove('visible');
    selfieGeoMeta.textContent = `Photo saved (${localTime}).`;
    stopCamera();
  });

  btnRetakeSelfie.addEventListener('click', () => {
    selfieDataInput.value = '';
    selfieFaceVerified.value = 'false';
    selfieMeta = null;
    selfieBox.classList.remove('captured');
    selfiePreviewImg.hidden = true;
    selfiePlaceholder.hidden = false;
    btnRetakeSelfie.hidden = true;
    startCameraStream();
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
    const dz =
      activeCampusMap && typeof currentCoords.mapX === 'number'
        ? campus.getDeadZoneAt(currentCoords.mapX, currentCoords.mapY, activeCampusMap.config)
        : null;
    return browserOffline || Boolean(dz);
  }

  function updateNetworkAndOfflineUI() {
    const offlineNow = isOfflineActive();
    if (offlineNow) {
      networkPill.textContent = 'Saved Map';
      networkPill.className = 'pill pill-offline';
    } else {
      networkPill.textContent = 'Ready';
      networkPill.className = 'pill pill-online';
    }

    if (!session || !session.visitor || session.visitor.status === 'exited' || session.visitor.status === 'expired') {
      return;
    }

    if (offlineNow) {
      const savedSnippet = localStorage.getItem(STORAGE_SNIPPET_KEY);
      if (savedSnippet) {
        offlineSnippetImg.src = savedSnippet;
        btnDownloadSnippetOffline.href = savedSnippet;
      }
      // Keep live map + accurate route tail visible offline too!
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
    if (document.hidden) return;
    checkAndEnforceOfficeHoursExpiry();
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
  }, 15000);

  // ---------- OFFICE-HOURS TIME LIMITATION ----------

  function checkAndEnforceOfficeHoursExpiry() {
    if (!session || !session.visitor || !activeCampusMap) return false;
    const expired = campus.isSessionExpiredByOfficeHours(session.visitor.entry_time, activeCampusMap.config);
    if (expired) {
      lockForOfficeHoursExpired();
      return true;
    }
    return false;
  }

  function lockForOfficeHoursExpired() {
    localStorage.removeItem(STORAGE_SESSION_KEY);
    localStorage.removeItem(STORAGE_SNIPPET_KEY);
    if (session && session.visitor) session.visitor.status = 'expired';
    showView('map');
    geofenceLockPanel.hidden = false;
    activeMapContainer.hidden = true;
    campusRangeBadge.textContent = 'Office Hours Ended';
    campusRangeBadge.className = 'pill pill-danger';
    lockTitle.textContent = 'Office Hours Have Ended';
    lockDesc.textContent =
      'Campus office hours are over, so your visitor pass has expired. Please re-fill the check-in form on your next visit.';
    exitTimeSummary.textContent = `Office Hours: ${activeCampusMap?.config?.officeStart || '09:00'} – ${activeCampusMap?.config?.officeEnd || '18:00'}`;
  }

  // ---------- MANDATORY LIVE GPS ----------

  function setGpsBanner(kind, title, meta) {
    gpsBox.className = `gps-box ${kind}`;
    gpsStatusTitle.textContent = title;
    gpsStatusMeta.textContent = meta;
  }

  function isOutsideAllowed() {
    return Boolean(
      (activeCampusMap && activeCampusMap.config && activeCampusMap.config.allowOutsideCampusMap) ||
        (session && session.visitor && session.visitor.allow_outside_access)
    );
  }

  function applyGpsPosition(latitude, longitude) {
    const cfg = activeCampusMap ? activeCampusMap.config : campus.DEFAULT_CONFIG;
    const pt = campus.gpsToMap(latitude, longitude, cfg);
    currentCoords = { lat: latitude, lng: longitude, mapX: pt.x, mapY: pt.y, source: 'gps', verified: true };
    const inside = campus.isInsideCampus(pt.x, pt.y, cfg);
    const allowedOutside = isOutsideAllowed();

    if (inside) {
      hideOutsideCampusCenterError();
      const last = visitorTrail[visitorTrail.length - 1];
      if (!last || Math.hypot(pt.x - last.x, pt.y - last.y) >= 6) {
        visitorTrail.push({ x: pt.x, y: pt.y });
        if (visitorTrail.length > 100) visitorTrail.shift();
      }
      setGpsBanner(
        'gps-ok',
        'You Are on Campus',
        `Inside ${cfg.shortName || 'IIT Bombay'} — ready to show your way.`
      );
      btnSubmitCheckin.disabled = false;
      btnSubmitCheckin.textContent = 'Show My Way';
      if (!session && !cameraStream && !selfieDataInput.value && !viewCheckin.hidden) {
        startCameraStream();
      }
    } else if (allowedOutside) {
      hideOutsideCampusCenterError();
      setGpsBanner(
        'gps-ok',
        'Outside Gate Open (Event Access)',
        `Special event access is active — you can check in from outside ${cfg.shortName || 'IIT Bombay'}.`
      );
      btnSubmitCheckin.disabled = false;
      btnSubmitCheckin.textContent = 'Show My Way';
      if (!session && !cameraStream && !selfieDataInput.value && !viewCheckin.hidden) {
        startCameraStream();
      }
    } else {
      setGpsBanner(
        'gps-out',
        'Outside Campus Right Now',
        `Please step inside the ${cfg.shortName || 'IIT Bombay'} gate to check in.`
      );
      btnSubmitCheckin.disabled = true;
      btnSubmitCheckin.textContent = 'Step Inside Gate to Continue';
      if (!session && !viewCheckin.hidden) {
        showOutsideCampusCenterError(cfg.shortName || 'IIT Bombay');
      }
    }

    if (session && session.visitor) handleVisitorPositionUpdate(inside);
  }

  function requestLiveGps() {
    if (!('geolocation' in navigator)) {
      setGpsBanner('gps-out', 'Location Needed', 'Please turn on location in your phone browser and try again.');
      return;
    }
    setGpsBanner('gps-warn', 'Finding Your Location…', 'Please tap "Allow" when your phone asks for location.');

    navigator.geolocation.getCurrentPosition(
      (pos) => applyGpsPosition(pos.coords.latitude, pos.coords.longitude),
      () => {
        setGpsBanner(
          'gps-warn',
          'Location Needed',
          'Please allow location access on your phone and tap "Allow Location".'
        );
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 4000 }
    );

    if (geoWatchId === null) {
      geoWatchId = navigator.geolocation.watchPosition(
        (pos) => applyGpsPosition(pos.coords.latitude, pos.coords.longitude),
        () => {},
        { enableHighAccuracy: true, maximumAge: 3000 }
      );
    }
  }

  btnRequestGps.addEventListener('click', requestLiveGps);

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
          <div class="shutter-item-meta">${escapeHtml(bldg ? bldg.name : 'Main Building')}</div>
        </div>
        <span class="shutter-cat">Custom</span>
      `;
      customBtn.addEventListener('click', () => {
        selectWorkFromShutter({
          workId: '',
          workTitle: customText,
          buildingName: bldg ? bldg.shortLabel : 'Main Building',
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

  // ---------- CHECK-IN SUBMIT (REQUIRES LIVE GPS + LIVE CAMERA SELFIE) ----------

  checkinForm.addEventListener('submit', async (e) => {
    e.preventDefault();

    let firstInvalid = null;
    if (!currentCoords.verified || currentCoords.lat === null) {
      setGpsBanner('gps-out', 'Location Needed', 'Please tap "Allow Location" before continuing.');
      btnRequestGps.focus();
      return;
    }

    const cfg = activeCampusMap ? activeCampusMap.config : campus.DEFAULT_CONFIG;
    const insideNow = campus.isInsideCampus(currentCoords.mapX, currentCoords.mapY, cfg);
    if (!insideNow && !isOutsideAllowed()) {
      setGpsBanner(
        'gps-out',
        'Outside Campus Right Now',
        `Please step inside the ${cfg.shortName || 'IIT Bombay'} gate to check in.`
      );
      showOutsideCampusCenterError(cfg.shortName || 'IIT Bombay');
      return;
    }

    if (!selfieDataInput.value || selfieFaceVerified.value !== 'true') {
      selfieErrorEl.classList.add('visible');
      if (!firstInvalid) firstInvalid = btnStartCamera;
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

    btnSubmitCheckin.disabled = true;
    btnSubmitCheckin.textContent = 'Opening Map…';

    try {
      const payload = {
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
        locationSource: 'gps',
        entryTime: new Date().toISOString(),
        selfieData: selfieDataInput.value,
        faceVerified: selfieFaceVerified.value === 'true',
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
      btnSubmitCheckin.textContent = 'Show My Way';
    }
  });

  // ---------- MAP VIEW ----------

  function buildDirectionsAndFloors(route, targetBuilding, work) {
    directionsList.innerHTML = '';
    const facultyText = session.visitor.faculty_name ? ` • Meeting: ${session.visitor.faculty_name}` : '';
    workRoomDetail.textContent = `${targetBuilding.name} • ${work.room}${facultyText}`;

    const steps = [
      `Follow the blue route tail (${route.distanceMeters} m, ~${route.walkMinutes} min walk) to ${targetBuilding.shortLabel}.`,
    ];
    if (targetBuilding.hasDeadZone) {
      steps.push(`Low-signal zone inside ${targetBuilding.shortLabel}: your map & route remain available offline.`);
    }
    steps.push(`After completing your work, tap "I Finished This Work — Pick Next Work".`);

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
    let startX = typeof currentCoords.mapX === 'number' ? currentCoords.mapX : session.visitor.last_map_x;
    let startY = typeof currentCoords.mapY === 'number' ? currentCoords.mapY : session.visitor.last_map_y;

    // If visitor is accessing from far outside campus (allowed by admin), anchor route cleanly at Main Gate
    if (!campus.isInsideCampus(startX, startY, activeCampusMap.config)) {
      const gate = (activeCampusMap.graphNodes && activeCampusMap.graphNodes.main_gate) || { x: 500, y: 615 };
      startX = gate.x;
      startY = gate.y;
    }

    const route = campus.computeRoute(startX, startY, targetBuildingId, activeCampusMap);
    session.route = route;

    hudDestination.textContent = targetBuilding.shortLabel;
    hudDistance.textContent = `${route.distanceMeters} m`;
    hudEta.textContent = `${route.walkMinutes} min walk`;
    buildDirectionsAndFloors(route, targetBuilding, session.work);

    const mapState = {
      campusMap: activeCampusMap,
      visitorX: startX,
      visitorY: startY,
      visitorTrail,
      targetBuildingId,
      routePoints: route.points,
      workRangeRadius: session.work.workRangeRadius || 105,
      workTitle: session.work.title,
      visitorName: session.visitor.name,
      distanceMeters: route.distanceMeters,
      walkMinutes: route.walkMinutes,
      showWorkMask: true,
    };

    if (!interactiveMap) {
      interactiveMap = new mapEngine.InteractiveCampusMap(canvasEl);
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
    if (checkAndEnforceOfficeHoursExpiry()) return;

    showView('map');

    const v = session.visitor;
    passVisitorName.textContent = `${v.name} (${v.origin_from})`;
    passVisitorMeta.textContent = `${v.current_work}${v.faculty_name ? ' • ' + v.faculty_name : ''} • In: ${v.entry_time_local}`;
    if (v.selfie_data) {
      passSelfieThumb.src = v.selfie_data;
      passSelfieThumb.hidden = false;
    }

    const px = typeof currentCoords.mapX === 'number' ? currentCoords.mapX : v.last_map_x;
    const py = typeof currentCoords.mapY === 'number' ? currentCoords.mapY : v.last_map_y;
    const inside = campus.isInsideCampus(px, py, activeCampusMap.config);
    const allowedOutside = isOutsideAllowed();

    if ((v.status === 'exited' || !inside) && !allowedOutside) {
      lockMapForExit(v.exit_time_local || new Date().toLocaleString());
      return;
    }

    geofenceLockPanel.hidden = true;
    activeMapContainer.hidden = false;
    campusRangeBadge.textContent = inside ? 'Inside Campus' : 'Outside Campus (Allowed)';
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
    lockTitle.textContent = 'You Have Left the Campus';
    lockDesc.textContent = 'Your exit time has been saved, and the campus map is now closed.';
    exitTimeSummary.textContent = `Exit Time: ${exitTimeLabel}`;
  }

  async function handleVisitorPositionUpdate(inside) {
    if (!session || !session.visitor) return;
    if (checkAndEnforceOfficeHoursExpiry()) return;
    const nowIso = new Date().toISOString();
    const allowedOutside = isOutsideAllowed();

    if (!inside && !allowedOutside) {
      const localExit = new Date(nowIso).toLocaleString('en-IN', {
        timeZone: 'Asia/Kolkata',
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
      } catch {
        enqueueSync({
          url: `/api/visitors/${encodeURIComponent(session.visitor.id)}/exit`,
          visitorToken: session.visitorToken,
          payload: exitPayload,
        });
      }
      return;
    }

    if (session.visitor.status === 'exited' || session.visitor.status === 'expired') return;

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
          locationSource: 'gps',
          timestamp: nowIso,
        }),
      })
        .then(async (r) => {
          if (r.status === 403) {
            const d = await r.json().catch(() => ({}));
            if (d.officeHoursExpired) {
              lockForOfficeHoursExpired();
              return null;
            }
          }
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
            if (activeCampusMap && activeCampusMap.config) {
              activeCampusMap.config.allowOutsideCampusMap = Boolean(data.allowOutsideAccess);
            }
            campusRangeBadge.textContent = data.insideCampus ? 'Inside Campus' : 'Outside Campus (Allowed)';
            campusRangeBadge.className = 'pill pill-online';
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
    if (checkAndEnforceOfficeHoursExpiry()) return;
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
    if (checkAndEnforceOfficeHoursExpiry()) return;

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
      if (res.status === 403 && data.officeHoursExpired) {
        lockForOfficeHoursExpired();
        return;
      }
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
      const startX = typeof currentCoords.mapX === 'number' ? currentCoords.mapX : session.visitor.last_map_x;
      const startY = typeof currentCoords.mapY === 'number' ? currentCoords.mapY : session.visitor.last_map_y;
      const route = campus.computeRoute(startX, startY, resolved.buildingId, activeCampusMap);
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
    checkinForm.reset();
    selectedWorkTitle.value = '';
    selectedWorkId.value = '';
    selectedWorkDisplay.className = 'shutter-placeholder';
    selectedWorkDisplay.textContent = 'Choose Admission, Results, or type your work…';
    btnOpenShutter.classList.remove('has-value');
    selfieDataInput.value = '';
    selfieFaceVerified.value = 'false';
    selfieMeta = null;
    selfieBox.classList.remove('captured');
    selfiePreviewImg.hidden = true;
    selfiePlaceholder.hidden = false;
    btnStartCamera.hidden = false;
    btnCaptureSelfie.hidden = true;
    btnCaptureSelfie.disabled = true;
    btnRetakeSelfie.hidden = true;
    showView('checkin');
    requestLiveGps();
  });

  function escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  (async function init() {
    flushSyncQueue();
    updateNetworkAndOfflineUI();

    // Instant cached boot (zero network waterfall) while refreshing /api/campus in parallel
    try {
      const cached = localStorage.getItem(STORAGE_CAMPUS_CACHE_KEY);
      if (cached) {
        activeCampusMap = JSON.parse(cached);
        applyCollegeBranding(activeCampusMap);
        populateFacultyDropdowns('');
      }
    } catch {
      // Ignore corrupt cache
    }

    const campusFetchPromise = navigator.onLine
      ? fetch('/api/campus', { cache: 'no-store' })
          .then(async (res) => {
            if (!res.ok) return null;
            const data = await res.json();
            activeCampusMap = data;
            localStorage.setItem(STORAGE_CAMPUS_CACHE_KEY, JSON.stringify(data));
            applyCollegeBranding(activeCampusMap);
            populateFacultyDropdowns('');
            if (currentCoords.verified) applyGpsPosition(currentCoords.lat, currentCoords.lng);
            return data;
          })
          .catch(() => null)
      : Promise.resolve(null);

    if (!activeCampusMap) {
      await campusFetchPromise;
    }

    if (!activeCampusMap) {
      activeCampusMap = {
        institution: { name: campus.DEFAULT_CONFIG.name, shortName: campus.DEFAULT_CONFIG.shortName },
        config: campus.DEFAULT_CONFIG,
        buildings: [],
        graphNodes: {},
        graphEdges: [],
        workOptions: [],
        facultyList: [],
      };
      applyCollegeBranding(activeCampusMap);
      populateFacultyDropdowns('');
    }

    const raw = localStorage.getItem(STORAGE_SESSION_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (parsed && parsed.visitor) {
          if (activeCampusMap && campus.isSessionExpiredByOfficeHours(parsed.visitor.entry_time, activeCampusMap.config)) {
            localStorage.removeItem(STORAGE_SESSION_KEY);
            localStorage.removeItem(STORAGE_SNIPPET_KEY);
          } else {
            if (navigator.onLine) {
              try {
                const checkRes = await fetch(`/api/visitors/${encodeURIComponent(parsed.visitor.id)}`, {
                  headers: { 'x-visitor-token': parsed.visitorToken || '' },
                });
                if (!checkRes.ok) {
                  localStorage.removeItem(STORAGE_SESSION_KEY);
                  localStorage.removeItem(STORAGE_SNIPPET_KEY);
                  requestLiveGps();
                  updateNetworkAndOfflineUI();
                  return;
                }
              } catch {
                // Offline fallback continues with cached pass
              }
            }
            session = parsed;
            if (typeof parsed.visitor.last_lat === 'number' && typeof parsed.visitor.last_lng === 'number') {
              currentCoords = {
                lat: parsed.visitor.last_lat,
                lng: parsed.visitor.last_lng,
                mapX: parsed.visitor.last_map_x,
                mapY: parsed.visitor.last_map_y,
                source: 'gps',
                verified: true,
              };
            }
            enterMapView();
            requestLiveGps();
            return;
          }
        }
      } catch {
        localStorage.removeItem(STORAGE_SESSION_KEY);
      }
    }

    requestLiveGps();

    setInterval(async () => {
      if (document.hidden || !navigator.onLine || !currentCoords.verified || viewCheckin.hidden) return;
      try {
        const res = await fetch('/api/campus', { cache: 'no-store' });
        if (!res.ok) return;
        const fresh = await res.json();
        const prevAllowed = Boolean(activeCampusMap?.config?.allowOutsideCampusMap);
        const nextAllowed = Boolean(fresh?.config?.allowOutsideCampusMap);
        activeCampusMap = fresh;
        localStorage.setItem(STORAGE_CAMPUS_CACHE_KEY, JSON.stringify(fresh));
        if (prevAllowed !== nextAllowed) {
          applyGpsPosition(currentCoords.lat, currentCoords.lng);
        }
      } catch {
        // Ignore transient network errors
      }
    }, 6000);
  })();
})();
