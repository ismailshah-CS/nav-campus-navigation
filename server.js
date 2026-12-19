const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const express = require('express');
const QRCode = require('qrcode');

const campus = require('./src/campus-data');
const db = require('./src/db');
const auth = require('./src/auth');

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));

// Security Head HTTP Hardening Headers
app.use((_req, res, next) => {
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  next();
});

// Serve shared campus geometry module
app.get('/shared/campus-data.js', (_req, res) => {
  res.type('application/javascript');
  res.sendFile(path.join(__dirname, 'src', 'campus-data.js'));
});

// Protect /admin.html from direct unauthenticated static access
app.use((req, res, next) => {
  if (req.path === '/admin.html') {
    const session = auth.getSessionFromReq(req);
    if (!session) return res.redirect('/admin/login');
  }
  next();
});

app.use(express.static(path.join(__dirname, 'public')));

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

// Parse .txt section & faculty lists (e.g. headings like ADMISSION / RESULTS / FACULTY with items underneath)
function parseCampusTxtSections(txt, buildings) {
  const lines = String(txt || '').split(/\r?\n/);
  const addedWorks = [];
  const addedFaculty = [];
  let currentHeading = 'Campus';

  const pickBuilding = (text) => {
    const lower = text.toLowerCase();
    if (lower.includes('result') || lower.includes('exam') || lower.includes('mark')) return 'exam_cell';
    if (lower.includes('lib')) return 'library';
    if (lower.includes('canteen') || lower.includes('food')) return 'canteen';
    if (lower.includes('hostel')) return 'hostel_office';
    if (lower.includes('cs') || lower.includes('computer')) return 'cs_block';
    if (lower.includes('lab') || lower.includes('eng')) return 'eng_block';
    if (lower.includes('sport')) return 'sports';
    if (lower.includes('med')) return 'medical';
    return (buildings.find((b) => b.id === 'admin_block') || buildings[0]).id;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('//') || line.startsWith('#---')) continue;

    // Heading detection: ALL CAPS, ends with ':', or starts with '#'
    const isBullet = /^[-*•]\s+/.test(line);
    const clean = line.replace(/^[-*•#]+\s*/, '').replace(/:$/, '').trim();
    if (!clean) continue;

    if (!isBullet && (line.startsWith('#') || line.endsWith(':') || (clean === clean.toUpperCase() && clean.length <= 32 && !clean.includes('|')))) {
      currentHeading = clean;
      continue;
    }

    // Faculty line detection: "Faculty: Name | Stream" or under FACULTY heading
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

    // Section / Work line
    const title = currentHeading && currentHeading !== 'Campus' && !clean.toLowerCase().includes(currentHeading.toLowerCase())
      ? `${currentHeading} — ${clean}`
      : clean;
    const bldgId = pickBuilding(title);
    addedWorks.push({
      id: `txt-${crypto.randomBytes(3).toString('hex')}`,
      title,
      buildingId: bldgId,
      category: currentHeading,
      room: `${currentHeading} Desk`,
      keywords: `${currentHeading} ${clean}`.toLowerCase(),
      workRangeRadius: 125,
    });
  }

  return { addedWorks, addedFaculty };
}

// ---------- PUBLIC ENDPOINTS ----------

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

app.get('/api/institutions', (_req, res) => {
  res.json({ institutions: db.listInstitutions() });
});

// Serves ONLY the published map & faculty selection list
app.get('/api/campus', (req, res) => {
  const collegeParam = typeof req.query.college === 'string' ? req.query.college : '';
  const data = db.getPublishedMap(collegeParam);
  if (!data) return res.status(404).json({ error: 'Institution not found.' });
  res.json({
    institution: data.institution,
    config: data.map.config,
    buildings: data.map.buildings,
    graphNodes: data.map.graphNodes,
    graphEdges: data.map.graphEdges,
    workOptions: data.map.workOptions,
    facultyList: data.map.facultyList || [],
  });
});

app.get('/api/qr', async (req, res) => {
  try {
    const hostHeader = req.get('host') || `localhost:${PORT}`;
    const college = typeof req.query.college === 'string' && req.query.college ? req.query.college : 'horizon';
    const mode = req.query.mode === 'student' ? 'student' : 'visitor';
    const node = typeof req.query.node === 'string' && req.query.node ? req.query.node : 'main_gate';

    const pathPart =
      mode === 'student'
        ? `/student?college=${encodeURIComponent(college)}&node=${encodeURIComponent(node)}`
        : `/?college=${encodeURIComponent(college)}&node=${encodeURIComponent(node)}&src=qr`;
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

// Visitor Check-In (Live Location + Mandatory Live Geo-Tagged Selfie + Work + Faculty Selection)
app.post('/api/visitors', (req, res) => {
  const {
    college,
    institutionId,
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
    selfieLat,
    selfieLng,
    selfieCapturedAt,
  } = req.body || {};

  const published = db.getPublishedMap(institutionId || college);
  if (!published) return res.status(404).json({ error: 'Selected college not found.' });

  if (!name || !String(name).trim()) {
    return res.status(400).json({ error: 'Please enter your name.' });
  }
  if (!originFrom || !String(originFrom).trim()) {
    return res.status(400).json({ error: 'Please enter where you are coming from.' });
  }
  if (!phone || !String(phone).trim() || String(phone).replace(/\D/g, '').length < 7) {
    return res.status(400).json({ error: 'Please enter a valid mobile number.' });
  }
  if ((!workTitle || !String(workTitle).trim()) && !workId) {
    return res.status(400).json({ error: 'Please choose or type what work brings you here.' });
  }
  if (!selfieData || typeof selfieData !== 'string' || !selfieData.startsWith('data:image/')) {
    return res.status(400).json({ error: 'Please take a quick gate selfie first.' });
  }

  const campusMap = published.map;
  const resolvedWork = campus.resolveWorkSelection(workTitle, workId, campusMap);
  const coords = resolveCoordinates({ lat, lng, mapX, mapY }, campusMap);
  const inside = campus.isInsideCampus(coords.mapX, coords.mapY, campusMap.config);

  const id = `VIS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const visitor = db.createVisitor({
    id,
    institutionId: published.institution.id,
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
    locationSource: locationSource || 'gps',
    entryTime,
    selfieData,
    selfieLat: selfieLat ?? coords.lat,
    selfieLng: selfieLng ?? coords.lng,
    selfieCapturedAt: selfieCapturedAt || new Date().toISOString(),
  });

  const route = campus.computeRoute(coords.mapX, coords.mapY, resolvedWork.buildingId, campusMap);
  const visitorToken = auth.signVisitorToken(id, published.institution.id);

  res.status(201).json({
    institution: published.institution,
    visitor,
    visitorToken,
    work: resolvedWork,
    route,
    insideCampus: inside,
  });
});

app.get('/api/visitors/:id', requireVisitorAccess, (req, res) => {
  const visitor = db.getVisitorById(req.params.id);
  if (!visitor) return res.status(404).json({ error: 'Visitor not found.' });
  const published = db.getPublishedMap(visitor.institution_id);
  const work = campus.resolveWorkSelection(visitor.current_work, null, published.map);
  res.json({ visitor, work, institution: published.institution });
});

app.post('/api/visitors/:id/work', requireVisitorAccess, (req, res) => {
  const existing = db.getVisitorById(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Visitor session not found.' });
  if (existing.status === 'exited') {
    return res.status(403).json({
      error: 'You have left the campus area. Please scan the gate QR code to check in again.',
      visitor: existing,
    });
  }

  const { workTitle, workId, facultyName, mapX, mapY, lat, lng, timestamp } = req.body || {};
  if ((!workTitle || !String(workTitle).trim()) && !workId) {
    return res.status(400).json({ error: 'Please select or type your next work.' });
  }

  const published = db.getPublishedMap(existing.institution_id);
  const campusMap = published.map;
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

  const published = db.getPublishedMap(existing.institution_id);
  const campusMap = published.map;
  const { lat, lng, mapX, mapY, timestamp, locationSource, simulatedOffline } = req.body || {};
  const coords = resolveCoordinates({ lat, lng, mapX, mapY }, campusMap);
  const inside = campus.isInsideCampus(coords.mapX, coords.mapY, campusMap.config);
  const deadZone = campus.getDeadZoneAt(coords.mapX, coords.mapY, campusMap.config);
  const isOfflineZone = Boolean(simulatedOffline || deadZone);

  const visitor = db.updateVisitorLocation(req.params.id, {
    lat: coords.lat,
    lng: coords.lng,
    mapX: coords.mapX,
    mapY: coords.mapY,
    insideCampus: inside,
    isOfflineZone,
    timestamp,
    locationSource,
  });

  res.json({
    visitor,
    insideCampus: inside && visitor.status !== 'exited',
    deadZone,
    mapX: coords.mapX,
    mapY: coords.mapY,
  });
});

app.post('/api/visitors/:id/exit', requireVisitorAccess, (req, res) => {
  const existing = db.getVisitorById(req.params.id);
  if (!existing) return res.status(404).json({ error: 'Visitor not found.' });

  const published = db.getPublishedMap(existing.institution_id);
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

// ---------- SECURE AUTHENTICATION & ADMIN PORTAL ENDPOINTS ----------

app.post('/api/admin/login', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const password = String(req.body?.password || '');
  const rateKey = `${req.ip}:${email}`;
  const gate = auth.checkLoginRateLimit(rateKey);

  if (!gate.allowed) {
    return res.status(429).json({
      error: `Too many failed sign-in attempts. Locked for ${gate.minutesRemaining} minute(s).`,
    });
  }

  const user = db.getUserByEmail(email);
  if (!user || !auth.verifyPassword(password, user.password_hash)) {
    const rec = auth.recordLoginFailure(rateKey);
    const targetInst = user ? user.institution_id : 'INST-HORIZON';
    db.logAudit(
      targetInst,
      email || 'unknown',
      'unauthenticated',
      rec.lockedUntil ? 'LOGIN_LOCKOUT' : 'FAILED_LOGIN',
      `Failed sign-in attempt (${rec.count}/5) from ${req.ip}.`
    );
    return res.status(401).json({ error: 'Invalid email or password.' });
  }

  auth.clearLoginFailures(rateKey);
  const { csrfToken } = auth.setSessionCookie(res, user);
  db.logAudit(user.institution_id, user.email, user.role, 'ADMIN_LOGIN', 'Signed into secured Admin Dashboard.');
  res.json({
    csrfToken,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      institutionId: user.institution_id,
    },
  });
});

app.post('/api/admin/logout', (req, res) => {
  const session = auth.getSessionFromReq(req);
  if (session) {
    db.logAudit(session.institutionId, session.email, session.role, 'ADMIN_LOGOUT', 'Signed out cleanly.');
  }
  auth.clearSessionCookie(req, res);
  res.json({ ok: true });
});

app.get('/api/admin/me', auth.requireAdmin, (req, res) => {
  const allInstitutions = db.listInstitutions();
  const accessible =
    req.adminUser.role === 'platform_admin'
      ? allInstitutions
      : allInstitutions.filter((i) => i.id === req.adminUser.institutionId);
  res.json({
    user: {
      userId: req.adminUser.userId,
      email: req.adminUser.email,
      name: req.adminUser.name,
      role: req.adminUser.role,
      institutionId: req.adminUser.institutionId,
    },
    csrfToken: req.adminUser.csrfToken,
    institutions: accessible,
  });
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
  db.logAudit(user.institution_id, user.email, user.role, 'PASSWORD_CHANGED', 'Updated administrator password.');
  res.json({ ok: true });
});

app.get('/api/admin/map', auth.requireAdmin, (req, res) => {
  const scopedId = auth.resolveScopedInstitutionId(req, req.query.institutionId);
  if (!scopedId) return res.status(403).json({ error: 'Access denied for another college.' });
  const data = db.getDraftAndPublishedMap(scopedId);
  if (!data) return res.status(404).json({ error: 'College not found.' });
  res.json(data);
});

app.put('/api/admin/map/draft', auth.requireAdmin, auth.requireCsrf, (req, res) => {
  const { institutionId, map } = req.body || {};
  const scopedId = auth.resolveScopedInstitutionId(req, institutionId);
  if (!scopedId) return res.status(403).json({ error: 'Access denied for another college.' });
  if (!map || !map.config || !Array.isArray(map.buildings)) {
    return res.status(400).json({ error: 'Invalid map data.' });
  }
  const updated = db.saveDraftMap(scopedId, map, req.adminUser);
  res.json(updated);
});

app.post('/api/admin/map/publish', auth.requireAdmin, auth.requireCsrf, (req, res) => {
  const { institutionId, map } = req.body || {};
  const scopedId = auth.resolveScopedInstitutionId(req, institutionId);
  if (!scopedId) return res.status(403).json({ error: 'Access denied for another college.' });
  const updated = db.publishMap(scopedId, map || null, req.adminUser);
  res.json(updated);
});

// Import campus sections & faculty names from a .txt file
app.post('/api/admin/import-txt', auth.requireAdmin, auth.requireCsrf, (req, res) => {
  const { institutionId, textContent, publishNow } = req.body || {};
  const scopedId = auth.resolveScopedInstitutionId(req, institutionId);
  if (!scopedId) return res.status(403).json({ error: 'Access denied for another college.' });
  if (!textContent || !String(textContent).trim()) {
    return res.status(400).json({ error: 'TXT content is empty.' });
  }

  const bundle = db.getDraftAndPublishedMap(scopedId);
  const draft = structuredClone(bundle.draftMap);
  const { addedWorks, addedFaculty } = parseCampusTxtSections(textContent, draft.buildings);

  draft.workOptions = [...(draft.workOptions || []), ...addedWorks];
  draft.facultyList = [...(draft.facultyList || []), ...addedFaculty];

  let updated;
  if (publishNow) {
    updated = db.publishMap(scopedId, draft, req.adminUser);
  } else {
    updated = db.saveDraftMap(scopedId, draft, req.adminUser);
  }
  db.logAudit(
    scopedId,
    req.adminUser.email,
    req.adminUser.role,
    'IMPORT_TXT_SECTIONS',
    `Imported ${addedWorks.length} section(s) and ${addedFaculty.length} faculty member(s) from TXT.`
  );
  res.json({ addedWorksCount: addedWorks.length, addedFacultyCount: addedFaculty.length, mapBundle: updated });
});

app.get('/api/admin/visitors', auth.requireAdmin, (req, res) => {
  const scopedId = auth.resolveScopedInstitutionId(req, req.query.institutionId);
  if (!scopedId) return res.status(403).json({ error: 'Access denied for another college.' });
  const { status, search } = req.query;
  const visitors = db.listVisitors({ institutionId: scopedId, status, search });
  const stats = db.getStats(scopedId);
  res.json({ stats, visitors });
});

app.get('/api/admin/visitors/export/csv', auth.requireAdmin, (req, res) => {
  const scopedId = auth.resolveScopedInstitutionId(req, req.query.institutionId);
  if (!scopedId) return res.status(403).json({ error: 'Access denied for another college.' });
  const visitors = db.listVisitors({ institutionId: scopedId });

  // Neutralize Excel formula injection + standard CSV escaping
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
    'Duration (Min)',
  ];
  const rows = visitors.map((v) => {
    const endMs = v.exit_time ? new Date(v.exit_time).getTime() : Date.now();
    const durMin = Math.max(0, Math.round((endMs - new Date(v.entry_time).getTime()) / 60000));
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
      durMin,
    ]
      .map(escapeCsv)
      .join(',');
  });

  db.logAudit(scopedId, req.adminUser.email, req.adminUser.role, 'EXPORT_CSV', 'Exported visitor records CSV.');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="nav-campus-visitors.csv"');
  res.send([header.join(','), ...rows].join('\n'));
});

app.get('/api/admin/qr-codes', auth.requireAdmin, (req, res) => {
  const scopedId = auth.resolveScopedInstitutionId(req, req.query.institutionId);
  if (!scopedId) return res.status(403).json({ error: 'Access denied for another college.' });
  res.json({ qrCodes: db.listQrCodes(scopedId) });
});

app.post('/api/admin/qr-codes', auth.requireAdmin, auth.requireCsrf, (req, res) => {
  const { institutionId, label, targetMode, targetNode } = req.body || {};
  const scopedId = auth.resolveScopedInstitutionId(req, institutionId);
  if (!scopedId) return res.status(403).json({ error: 'Access denied for another college.' });
  if (!label || !String(label).trim()) return res.status(400).json({ error: 'QR label is required.' });
  const qr = db.createQrCode(scopedId, { label, targetMode, targetNode }, req.adminUser);
  res.status(201).json({ qr });
});

app.get('/api/admin/audit-logs', auth.requireAdmin, (req, res) => {
  const scopedId = auth.resolveScopedInstitutionId(req, req.query.institutionId);
  if (!scopedId) return res.status(403).json({ error: 'Access denied for another college.' });
  res.json({ logs: db.listAuditLogs(scopedId) });
});

app.get('/api/admin/users', auth.requireAdmin, (req, res) => {
  const scopedId = auth.resolveScopedInstitutionId(req, req.query.institutionId);
  if (!scopedId) return res.status(403).json({ error: 'Access denied for another college.' });
  res.json({ users: db.listUsersByInstitution(scopedId) });
});

app.post('/api/admin/institutions', auth.requirePlatformAdmin, auth.requireCsrf, (req, res) => {
  const { name, shortName, slug, originLat, originLng, adminEmail, adminName, adminPass } = req.body || {};
  if (!name || !slug || !adminEmail || !adminPass) {
    return res.status(400).json({ error: 'Institution name, slug, admin email, and password are required.' });
  }
  try {
    const inst = db.createInstitution(
      { name, shortName, slug, originLat, originLng, adminEmail, adminName, adminPass },
      req.adminUser
    );
    res.status(201).json({ institution: inst });
  } catch (err) {
    res.status(400).json({ error: 'Could not create institution (slug or email may already exist).', detail: err.message });
  }
});

// ---------- SEPARATE FRONTEND PAGES ----------

app.get('/student', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'student.html'));
});

app.get('/docs', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'docs.html'));
});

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
    console.log(`NAV Smart Campus Navigation running at http://localhost:${PORT}`);
    console.log(`Student Map Portal: http://localhost:${PORT}/student`);
    console.log(`Docs & Architecture Flow: http://localhost:${PORT}/docs`);
    console.log(`Admin Portal (Secured): http://localhost:${PORT}/admin/login`);
  });
}

module.exports = app;
