const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const express = require('express');
const QRCode = require('qrcode');

const campus = require('./src/campus-data');
const db = require('./src/db');
const auth = require('./src/auth');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');
app.use((req, res, next) => {
  const accept = String(req.headers['accept-encoding'] || '');
  if (!accept.includes('gzip') || req.method === 'HEAD') return next();
  const origWrite = res.write.bind(res);
  const origEnd = res.end.bind(res);
  const chunks = [];
  let skipCompression = false;

  res.write = (chunk, encoding, cb) => {
    if (skipCompression) return origWrite(chunk, encoding, cb);
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
    if (typeof cb === 'function') cb();
    return true;
  };

  res.end = (chunk, encoding, cb) => {
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
    const ct = String(res.getHeader('Content-Type') || '');
    const compressible = /json|text\/|javascript|svg\+xml/i.test(ct);
    const body = chunks.length ? Buffer.concat(chunks) : Buffer.alloc(0);
    if (
      skipCompression ||
      res.statusCode === 204 ||
      res.statusCode === 304 ||
      res.getHeader('Content-Encoding') ||
      !compressible ||
      body.length < 1024 ||
      res.headersSent
    ) {
      if (body.length) origWrite(body);
      return origEnd(null, encoding, cb);
    }
    zlib.gzip(body, { level: 6 }, (err, gz) => {
      if (err) {
        origWrite(body);
        return origEnd(null, encoding, cb);
      }
      res.removeHeader('Content-Length');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', gz.length);
      origWrite(gz);
      origEnd(null, null, cb);
    });
  };
  next();
});
app.use(express.json({ limit: '5mb' }));

// Security Headers (allowing real OSM / Carto map tiles for IIT Bombay & caching)
app.use((_req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' https://*.basemaps.cartocdn.com https://server.arcgisonline.com data: blob:; connect-src 'self' https://*.basemaps.cartocdn.com https://server.arcgisonline.com; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  next();
});

app.get('/favicon.ico', (_req, res) => res.status(204).end());

app.get('/shared/campus-data.js', (_req, res) => {
  res.type('application/javascript');
  res.sendFile(path.join(__dirname, 'src', 'campus-data.js'));
});

app.use((req, res, next) => {
  if (req.path === '/admin' || req.path.startsWith('/admin/') || req.path.startsWith('/api/')) {
    res.setHeader('Cache-Control', 'no-store');
  }
  if (req.path === '/admin.html') {
    const session = auth.getSessionFromReq(req);
    if (!session) return res.redirect('/admin/login');
  }
  next();
});

app.use(
  express.static(path.join(__dirname, 'public'), {
    setHeaders(res, filePath) {
      if (/[/\\]assets[/\\]/i.test(filePath)) {
        res.setHeader('Cache-Control', 'public, max-age=86400');
      } else if (/\.(html|js|css)$/i.test(filePath)) {
        res.setHeader('Cache-Control', 'no-cache');
      }
    },
  })
);

function getNetworkUrls(port) {
  const urls = [`http://localhost:${port}`];
  const nets = os.networkInterfaces();
  for (const iface of Object.values(nets)) {
    if (!iface) continue;
    for (const info of iface) {
      if (info.family === 'IPv4' && !info.internal) {
        urls.push(`http://${info.address}:${port}`);
      }
    }
  }
  return urls;
}

function resolveCoordinates({ lat, lng, mapX, mapY }, campusMap) {
  const config = campusMap.config;
  if (typeof mapX === 'number' && typeof mapY === 'number' && Number.isFinite(mapX) && Number.isFinite(mapY)) {
    const gps = campus.mapToGps(mapX, mapY, config);
    return { mapX, mapY, lat: gps.lat, lng: gps.lng };
  }
  if (typeof lat === 'number' && typeof lng === 'number' && Number.isFinite(lat) && Number.isFinite(lng)) {
    const pt = campus.gpsToMap(lat, lng, config);
    return { mapX: pt.x, mapY: pt.y, lat, lng };
  }
  const gate = (campusMap.graphNodes && campusMap.graphNodes.main_gate) || { x: 500, y: 615 };
  const gps = campus.mapToGps(gate.x, gate.y, config);
  return { mapX: gate.x, mapY: gate.y, lat: gps.lat, lng: gps.lng };
}

function requireVisitorAccess(req, res, next) {
  const token = req.get('x-visitor-token') || req.query.vt || '';
  const verified = auth.verifyVisitorToken(token, req.params.id);
  if (!verified) {
    return res.status(401).json({ error: 'Visitor session verification required.' });
  }
  next();
}

function parseCampusTxtSections(txt, buildings) {
  const lines = String(txt || '').split(/\r?\n/);
  const addedWorks = [];
  const addedFaculty = [];
  let currentHeading = 'Campus';

  const pickBuilding = (text) => {
    const lower = text.toLowerCase();
    if (lower.includes('lib')) return 'central_library';
    if (lower.includes('vmcc') || lower.includes('conference')) return 'vmcc';
    if (lower.includes('kresit') || lower.includes('cse') || lower.includes('computer')) return 'kresit';
    if (lower.includes('lhc') || lower.includes('lecture')) return 'lhc';
    if (lower.includes('convocation')) return 'convocation';
    if (lower.includes('gulmohar') || lower.includes('canteen') || lower.includes('food')) return 'gulmohar';
    if (lower.includes('hospital') || lower.includes('med')) return 'hospital';
    if (lower.includes('sac') || lower.includes('sport')) return 'sac';
    return (buildings.find((b) => b.id === 'main_building') || buildings[0]).id;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//') || line.startsWith('#---')) continue;

    const isBullet = /^[-*•]\s+/.test(line);
    const clean = line.replace(/^[-*•#]+\s*/, '').replace(/:$/, '').trim();
    if (!clean) continue;

    if (!isBullet && (line.startsWith('#') || line.endsWith(':') || (clean === clean.toUpperCase() && clean.length <= 32 && !clean.includes('|')))) {
      currentHeading = clean;
      continue;
    }

    if (/^faculty\b/i.test(currentHeading) || /faculty\s*:/i.test(line) || /^(dr\.|prof\.|mr\.|ms\.|mrs\.)/i.test(clean)) {
      const parts = clean.replace(/^faculty\s*:/i, '').split('|').map((s) => s.trim());
      const name = parts[0];
      const stream = parts[1] || 'General';
      const role = parts[2] || `${stream} Faculty`;
      if (name.length >= 2) {
        addedFaculty.push({
          id: `fac-txt-${crypto.randomBytes(3).toString('hex')}`,
          name,
          stream,
          role,
          buildingId: pickBuilding(`${stream} ${role}`),
        });
      }
      continue;
    }

    const title = currentHeading && currentHeading !== 'Campus' && !clean.toLowerCase().includes(currentHeading.toLowerCase())
      ? `${currentHeading} — ${clean}`
      : clean;
    addedWorks.push({
      id: `txt-${crypto.randomBytes(3).toString('hex')}`,
      title,
      buildingId: pickBuilding(title),
      category: currentHeading,
      room: `${currentHeading} Desk`,
      keywords: `${currentHeading} ${clean}`.toLowerCase(),
      workRangeRadius: 105,
    });
  }
  return { addedWorks, addedFaculty };
}

// ---------- VISITOR-ONLY PUBLIC ENDPOINTS ----------

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.get('/api/campus', (_req, res) => {
  const data = db.getPublishedMap();
  if (!data) return res.status(404).json({ error: 'Campus map not initialized.' });
  const officeStatus = campus.isWithinOfficeHours(data.map.config);
  res.json({
    institution: data.institution,
    config: data.map.config,
    buildings: data.map.buildings,
    graphNodes: data.map.graphNodes,
    graphEdges: data.map.graphEdges,
    workOptions: data.map.workOptions,
    facultyList: data.map.facultyList || [],
    officeStatus,
  });
});

app.get('/api/qr', async (req, res) => {
  try {
    const hostHeader = req.get('host') || `localhost:${PORT}`;
    const node = typeof req.query.node === 'string' && req.query.node ? req.query.node : 'main_gate';
    const pathPart = `/?node=${encodeURIComponent(node)}&src=qr`;
    const defaultUrl = `${req.protocol}://${hostHeader}${pathPart}`;
    const targetUrl =
      typeof req.query.url === 'string' && req.query.url.trim() ? req.query.url.trim() : defaultUrl;

    const svg = await QRCode.toString(targetUrl, {
      type: 'svg',
      margin: 2,
      width: 260,
      color: { dark: '#0f172a', light: '#ffffff' },
    });
    const dataUrl = await QRCode.toDataURL(targetUrl, {
      margin: 2,
      width: 340,
      color: { dark: '#0f172a', light: '#ffffff' },
    });

    res.json({
      targetUrl,
      networkUrls: getNetworkUrls(PORT).map((u) => `${u}${pathPart}`),
      svg,
      dataUrl,
    });
  } catch (err) {
    res.status(500).json({ error: 'Failed to generate QR code', detail: err.message });
  }
});

app.post('/api/visitors', (req, res) => {
  const {
    name,
    originFrom,
    phone,
    workTitle,
    workId,
    facultyName,
    lat,
    lng,
    mapX,
    mapY,
    locationSource,
    entryTime,
    selfieData,
    faceVerified,
    selfieLat,
    selfieLng,
    selfieCapturedAt,
  } = req.body || {};

  const published = db.getPublishedMap();
  const campusMap = published.map;

  if (typeof lat !== 'number' && typeof mapX !== 'number') {
    return res.status(400).json({ error: 'Live location access is required.' });
  }

  const coords = resolveCoordinates({ lat, lng, mapX, mapY }, campusMap);
  const inside = campus.isInsideCampus(coords.mapX, coords.mapY, campusMap.config);
  const allowOutsideAccess = Boolean(campusMap.config.allowOutsideCampusMap);

  // Reject form completely when visitor is outside campus unless Admin allowed outside access
  if (!inside && !allowOutsideAccess) {
    return res.status(403).json({
      error: 'You are outside the campus boundary. Visitor form cannot be validated outside campus.',
      outsideCampusBlocked: true,
    });
  }

  if (!name || !String(name).trim()) return res.status(400).json({ error: 'Please enter your name.' });
  if (!originFrom || !String(originFrom).trim()) return res.status(400).json({ error: 'Please enter where you are coming from.' });
  if (!phone || !String(phone).trim() || String(phone).replace(/\D/g, '').length < 7) {
    return res.status(400).json({ error: 'Please enter a valid mobile number.' });
  }
  if ((!workTitle || !String(workTitle).trim()) && !workId) {
    return res.status(400).json({ error: 'Please choose or type your work.' });
  }
  if (!selfieData || typeof selfieData !== 'string' || !selfieData.startsWith('data:image/')) {
    return res.status(400).json({ error: 'Camera selfie is required before check-in.' });
  }
  if (faceVerified !== true) {
    return res.status(400).json({ error: 'Live face detection is required before capturing the selfie.' });
  }

  const resolvedWork = campus.resolveWorkSelection(workTitle, workId, campusMap);

  const id = `VIS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const visitor = db.createVisitor({
    id,
    name: String(name).trim(),
    originFrom: String(originFrom).trim(),
    phone: String(phone).trim(),
    workTitle: resolvedWork.title,
    buildingId: resolvedWork.buildingId,
    facultyName: facultyName ? String(facultyName).trim() : null,
    isCustom: resolvedWork.isCustom,
    lat: coords.lat,
    lng: coords.lng,
    mapX: coords.mapX,
    mapY: coords.mapY,
    insideCampus: inside,
    allowOutsideAccess,
    locationSource: locationSource || 'gps',
    entryTime,
    selfieData,
    selfieLat: selfieLat ?? coords.lat,
    selfieLng: selfieLng ?? coords.lng,
    selfieCapturedAt: selfieCapturedAt || new Date().toISOString(),
  });

  const route = campus.computeRoute(coords.mapX, coords.mapY, resolvedWork.buildingId, campusMap);
  const visitorToken = auth.signVisitorToken(id, db.COLLEGE_ID);

  res.status(201).json({
    institution: published.institution,
    visitor,
    visitorToken,
    work: resolvedWork,
    route,
    insideCampus: inside,
    allowOutsideAccess,
    officeStatus: campus.isWithinOfficeHours(campusMap.config),
  });
});

function checkOfficeHoursForVisitor(visitor, campusMap) {
  if (!visitor) return { expired: true };
  if (visitor.status === 'expired') return { expired: true };
  const expired = campus.isSessionExpiredByOfficeHours(visitor.entry_time, campusMap.config);
  if (expired) {
    db.markVisitorExpired(visitor.id);
    return { expired: true };
  }
  return { expired: false };
}

app.get('/api/visitors/:id', requireVisitorAccess, (req, res) => {
  const visitor = db.getVisitorById(req.params.id);
  if (!visitor) return res.status(404).json({ error: 'Visitor not found.' });
  const published = db.getPublishedMap();
  const oh = checkOfficeHoursForVisitor(visitor, published.map);
  if (oh.expired) {
    return res.status(403).json({
      error: 'Office hours have ended. Please re-fill the visitor form.',
      officeHoursExpired: true,
    });
  }
  const work = campus.resolveWorkSelection(visitor.current_work, null, published.map);
  res.json({ visitor, work, institution: published.institution });
});

app.post('/api/visitors/:id/work', requireVisitorAccess, (req, res) => {
  const existing = db.getVisitorById(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Visitor session not found.' });

  const published = db.getPublishedMap();
  const campusMap = published.map;
  const oh = checkOfficeHoursForVisitor(existing, campusMap);
  if (oh.expired) {
    return res.status(403).json({
      error: 'Office hours have ended. Please re-fill the visitor form.',
      officeHoursExpired: true,
    });
  }
  if (existing.status === 'exited' && !campusMap.config.allowOutsideCampusMap && !existing.allow_outside_access) {
    return res.status(403).json({
      error: 'You left the campus boundary. Please re-fill the form at the gate.',
      visitor: existing,
    });
  }

  const { workTitle, workId, facultyName, mapX, mapY, lat, lng, timestamp } = req.body || {};
  if ((!workTitle || !String(workTitle).trim()) && !workId) {
    return res.status(400).json({ error: 'Please select or type your next work.' });
  }

  const resolvedWork = campus.resolveWorkSelection(workTitle, workId, campusMap);
  const updated = db.addVisitorWork(req.params.id, {
    workTitle: resolvedWork.title,
    buildingId: resolvedWork.buildingId,
    facultyName: facultyName ? String(facultyName).trim() : null,
    isCustom: resolvedWork.isCustom,
    timestamp,
  });

  const coords = resolveCoordinates(
    {
      lat: lat ?? updated.last_lat,
      lng: lng ?? updated.last_lng,
      mapX: mapX ?? updated.last_map_x,
      mapY: mapY ?? updated.last_map_y,
    },
    campusMap
  );
  const route = campus.computeRoute(coords.mapX, coords.mapY, resolvedWork.buildingId, campusMap);
  res.json({ visitor: updated, work: resolvedWork, route });
});

app.post('/api/visitors/:id/location', requireVisitorAccess, (req, res) => {
  const existing = db.getVisitorById(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Visitor not found.' });

  const published = db.getPublishedMap();
  const campusMap = published.map;
  const oh = checkOfficeHoursForVisitor(existing, campusMap);
  if (oh.expired) {
    return res.status(403).json({
      error: 'Office hours have ended. Please re-fill the visitor form.',
      officeHoursExpired: true,
    });
  }

  const { lat, lng, mapX, mapY, timestamp, locationSource, simulatedOffline } = req.body || {};
  const coords = resolveCoordinates({ lat, lng, mapX, mapY }, campusMap);
  const inside = campus.isInsideCampus(coords.mapX, coords.mapY, campusMap.config);
  const deadZone = campus.getDeadZoneAt(coords.mapX, coords.mapY, campusMap.config);
  const isOfflineZone = Boolean(simulatedOffline || deadZone);
  const allowOutsideAccess = Boolean(campusMap.config.allowOutsideCampusMap || existing.allow_outside_access);

  const visitor = db.updateVisitorLocation(req.params.id, {
    lat: coords.lat,
    lng: coords.lng,
    mapX: coords.mapX,
    mapY: coords.mapY,
    insideCampus: inside,
    allowOutsideAccess,
    isOfflineZone,
    timestamp,
    locationSource,
  });

  res.json({
    visitor,
    insideCampus: inside,
    canAccessMap: (inside || allowOutsideAccess) && visitor.status !== 'expired',
    allowOutsideAccess,
    deadZone,
    mapX: coords.mapX,
    mapY: coords.mapY,
  });
});

app.post('/api/visitors/:id/exit', requireVisitorAccess, (req, res) => {
  const existing = db.getVisitorById(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Visitor not found.' });

  const published = db.getPublishedMap();
  const campusMap = published.map;
  const { lat, lng, mapX, mapY, exitTime } = req.body || {};
  const coords =
    mapX !== undefined || lat !== undefined
      ? resolveCoordinates({ lat, lng, mapX, mapY }, campusMap)
      : { mapX: existing.last_map_x, mapY: existing.last_map_y, lat: existing.last_lat, lng: existing.last_lng };

  const visitor = db.recordVisitorExit(req.params.id, {
    lat: coords.lat,
    lng: coords.lng,
    mapX: coords.mapX,
    mapY: coords.mapY,
    exitTime,
  });
  res.json({ visitor, exited: true });
});

// ---------- SEPARATE SECURE & CUSTOMIZABLE ADMIN PANEL ----------

app.post('/api/admin/login', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const rateKey = `${req.ip}:${email}`;
  const gate = auth.checkLoginRateLimit(rateKey);

  if (!gate.allowed) {
    return res.status(429).json({
      error: `Too many failed attempts. Locked for ${gate.minutesRemaining} minute(s).`,
    });
  }

  const user = db.getUserByEmail(email);
  if (!user || !auth.verifyPassword(password, user.password_hash)) {
    const rec = auth.recordLoginFailure(rateKey);
    db.logAudit(
      db.COLLEGE_ID,
      email || 'unknown',
      'unauthenticated',
      rec.lockedUntil ? 'LOGIN_LOCKOUT' : 'FAILED_LOGIN',
      `Failed sign-in (${rec.count}/5) from ${req.ip}.`
    );
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  auth.clearLoginFailures(rateKey);
  const { csrfToken } = auth.setSessionCookie(res, user, req);
  db.logAudit(db.COLLEGE_ID, user.email, user.role, 'ADMIN_LOGIN', 'Signed into Admin Panel.');
  res.json({
    csrfToken,
    user: { id: user.id, email: user.email, name: user.name, role: user.role },
  });
});

app.post('/api/admin/logout', (req, res) => {
  const session = auth.getSessionFromReq(req);
  if (session) db.logAudit(db.COLLEGE_ID, session.email, session.role, 'ADMIN_LOGOUT', 'Signed out.');
  auth.clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/admin/me', auth.requireAdmin, (req, res) => {
  const published = db.getPublishedMap();
  res.json({
    user: {
      userId: req.adminUser.userId,
      email: req.adminUser.email,
      name: req.adminUser.name,
      role: req.adminUser.role,
    },
    csrfToken: req.adminUser.csrfToken,
    college: published.institution,
  });
});

app.put('/api/admin/settings', auth.requireAdmin, auth.requireCsrf, (req, res) => {
  const updated = db.updateCollegeSettings(req.body || {}, req.adminUser);
  res.json(updated);
});

app.post('/api/admin/change-password', auth.requireAdmin, auth.requireCsrf, (req, res) => {
  const { currentPassword, newPassword } = req.body || {};
  if (!newPassword || String(newPassword).length < 8) {
    return res.status(400).json({ error: 'New password must be at least 8 characters.' });
  }
  const user = db.getUserByEmail(req.adminUser.email);
  if (!user || !auth.verifyPassword(String(currentPassword || ''), user.password_hash)) {
    return res.status(400).json({ error: 'Current password is incorrect.' });
  }
  db.updateUserPassword(user.id, String(newPassword));
  db.logAudit(db.COLLEGE_ID, user.email, user.role, 'PASSWORD_CHANGED', 'Updated administrator password.');
  res.json({ ok: true });
});

app.get('/api/admin/map', auth.requireAdmin, (_req, res) => {
  res.json(db.getDraftAndPublishedMap());
});

app.put('/api/admin/map/draft', auth.requireAdmin, auth.requireCsrf, (req, res) => {
  const { map } = req.body || {};
  if (!map || !map.config || !Array.isArray(map.buildings)) {
    return res.status(400).json({ error: 'Invalid map data.' });
  }
  res.json(db.saveDraftMap(map, req.adminUser));
});

app.post('/api/admin/map/publish', auth.requireAdmin, auth.requireCsrf, (req, res) => {
  const { map } = req.body || {};
  res.json(db.publishMap(map || null, req.adminUser));
});

app.post('/api/admin/import-txt', auth.requireAdmin, auth.requireCsrf, (req, res) => {
  const { textContent, publishNow } = req.body || {};
  if (!textContent || !String(textContent).trim()) {
    return res.status(400).json({ error: 'TXT content is empty.' });
  }
  const bundle = db.getDraftAndPublishedMap();
  const draft = structuredClone(bundle.draftMap);
  const { addedWorks, addedFaculty } = parseCampusTxtSections(textContent, draft.buildings);
  draft.workOptions = [...(draft.workOptions || []), ...addedWorks];
  draft.facultyList = [...(draft.facultyList || []), ...addedFaculty];

  const updated = publishNow
    ? db.publishMap(draft, req.adminUser)
    : db.saveDraftMap(draft, req.adminUser);
  db.logAudit(
    db.COLLEGE_ID,
    req.adminUser.email,
    req.adminUser.role,
    'IMPORT_TXT_SECTIONS',
    `Imported ${addedWorks.length} section(s) and ${addedFaculty.length} faculty member(s).`
  );
  res.json({ addedWorksCount: addedWorks.length, addedFacultyCount: addedFaculty.length, mapBundle: updated });
});

app.get('/api/admin/visitors', auth.requireAdmin, (req, res) => {
  const { status, search } = req.query;
  res.json({ stats: db.getStats(), visitors: db.listVisitors({ status, search }) });
});

app.post('/api/admin/visitors/:id/outside-access', auth.requireAdmin, auth.requireCsrf, (req, res) => {
  const allow = Boolean(req.body && req.body.allow);
  const updated = db.setVisitorOutsideAccess(req.params.id, allow, req.adminUser);
  if (!updated) return res.status(404).json({ error: 'Visitor not found.' });
  res.json({ visitor: updated });
});

app.get('/api/admin/visitors/export/csv', auth.requireAdmin, (req, res) => {
  const visitors = db.listVisitors({});
  const escapeCsv = (val) => {
    let str = String(val ?? '');
    if (/^[=+\-@\t\r]/.test(str)) str = `'${str}`;
    if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  };
  const header = [
    'Visitor ID',
    'Name',
    'Where From',
    'Phone',
    'Selected Work',
    'Faculty Selected',
    'Work History',
    'Selfie Geo-Tag Lat',
    'Selfie Geo-Tag Lng',
    'Status',
    'Entry Time',
    'Exit Time',
  ];
  const rows = visitors.map((v) => {
    const history = (v.works || []).map((w) => w.work_title).join(' -> ');
    return [
      v.id,
      v.name,
      v.origin_from,
      v.phone,
      v.current_work,
      v.faculty_name || '',
      history,
      v.selfie_lat ?? '',
      v.selfie_lng ?? '',
      v.status,
      v.entry_time_local,
      v.exit_time_local || '',
    ]
      .map(escapeCsv)
      .join(',');
  });
  db.logAudit(db.COLLEGE_ID, req.adminUser.email, req.adminUser.role, 'EXPORT_CSV', 'Exported visitor CSV.');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="campus-visitors.csv"');
  res.send([header.join(','), ...rows].join('\n'));
});

app.get('/api/admin/qr-codes', auth.requireAdmin, (_req, res) => {
  res.json({ qrCodes: db.listQrCodes() });
});

app.post('/api/admin/qr-codes', auth.requireAdmin, auth.requireCsrf, (req, res) => {
  const { label, targetNode } = req.body || {};
  if (!label || !String(label).trim()) return res.status(400).json({ error: 'QR label is required.' });
  const qr = db.createQrCode({ label, targetNode }, req.adminUser);
  res.status(201).json({ qr });
});

app.get('/api/admin/audit-logs', auth.requireAdmin, (_req, res) => {
  res.json({ logs: db.listAuditLogs() });
});

// ---------- SEPARATE ADMIN PAGES (NO STUDENT / NO FLOW PAGES) ----------

app.get('/admin/login', (req, res) => {
  const session = auth.getSessionFromReq(req);
  if (session) return res.redirect('/admin');
  res.sendFile(path.join(__dirname, 'public', 'admin-login.html'));
});

app.get('/admin', (req, res) => {
  const session = auth.getSessionFromReq(req);
  if (!session) return res.redirect('/admin/login');
  res.sendFile(path.join(__dirname, 'public', 'admin.html'));
});

if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`NAV Visitor Campus Guide running at http://localhost:${PORT}`);
    console.log(`Separate Admin Portal: http://localhost:${PORT}/admin/login`);
  });
}

module.exports = app;
