const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('./auth');
const { IITB_MAP } = require('./seed-data');

const DATA_DIR = process.env.VERCEL ? '/tmp/nav-data' : path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'nav.db');
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS institutions (
    id TEXT PRIMARY KEY,
    slug TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    short_name TEXT NOT NULL,
    origin_lat REAL NOT NULL,
    origin_lng REAL NOT NULL,
    boundary_polygon_json TEXT NOT NULL,
    dead_zones_json TEXT NOT NULL,
    published_version INTEGER NOT NULL DEFAULT 1,
    draft_map_json TEXT NOT NULL,
    published_map_json TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    institution_id TEXT NOT NULL,
    email TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS map_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    institution_id TEXT NOT NULL,
    version_number INTEGER NOT NULL,
    status TEXT NOT NULL,
    snapshot_json TEXT NOT NULL,
    published_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS qr_codes (
    id TEXT PRIMARY KEY,
    institution_id TEXT NOT NULL,
    label TEXT NOT NULL,
    target_mode TEXT NOT NULL DEFAULT 'visitor',
    target_node TEXT NOT NULL DEFAULT 'main_gate',
    created_at TEXT NOT NULL,
    FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS visitors (
    id TEXT PRIMARY KEY,
    institution_id TEXT NOT NULL,
    name TEXT NOT NULL,
    origin_from TEXT NOT NULL,
    phone TEXT NOT NULL,
    current_work TEXT NOT NULL,
    current_building_id TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'offline_zone' | 'exited' | 'expired'
    entry_time TEXT NOT NULL,
    entry_time_local TEXT NOT NULL,
    exit_time TEXT,
    exit_time_local TEXT,
    last_seen_time TEXT NOT NULL,
    last_lat REAL,
    last_lng REAL,
    last_map_x REAL,
    last_map_y REAL,
    inside_campus INTEGER NOT NULL DEFAULT 1,
    location_source TEXT DEFAULT 'gps',
    selfie_data TEXT,
    selfie_lat REAL,
    selfie_lng REAL,
    selfie_captured_at TEXT,
    faculty_name TEXT,
    allow_outside_access INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS visit_works (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    visitor_id TEXT NOT NULL,
    institution_id TEXT NOT NULL,
    work_title TEXT NOT NULL,
    building_id TEXT NOT NULL,
    faculty_name TEXT,
    is_custom INTEGER NOT NULL DEFAULT 0,
    started_at TEXT NOT NULL,
    started_at_local TEXT NOT NULL,
    FOREIGN KEY (visitor_id) REFERENCES visitors(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS audit_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    institution_id TEXT NOT NULL,
    user_email TEXT NOT NULL,
    user_role TEXT NOT NULL,
    action TEXT NOT NULL,
    details TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
`);

const COLLEGE_ID = 'INST-COLLEGE';

function formatLocalTimestamp(isoString) {
  const date = isoString ? new Date(isoString) : new Date();
  return date.toLocaleString('en-IN', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

function seedSingleCollege() {
  const now = new Date().toISOString();
  const mapJson = JSON.stringify(IITB_MAP);

  db.exec(`
    DELETE FROM visit_works;
    DELETE FROM visitors;
    DELETE FROM qr_codes;
    DELETE FROM map_versions;
    DELETE FROM users;
    DELETE FROM audit_logs;
    DELETE FROM institutions;
  `);

  db.prepare(`
    INSERT INTO institutions (
      id, slug, name, short_name, origin_lat, origin_lng,
      boundary_polygon_json, dead_zones_json, published_version,
      draft_map_json, published_map_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `).run(
    COLLEGE_ID,
    IITB_MAP.config.slug,
    IITB_MAP.config.name,
    IITB_MAP.config.shortName,
    IITB_MAP.config.originLat,
    IITB_MAP.config.originLng,
    JSON.stringify(IITB_MAP.config.boundaryPolygon),
    JSON.stringify(IITB_MAP.config.deadZones || []),
    mapJson,
    mapJson,
    now
  );

  db.prepare(`
    INSERT INTO map_versions (institution_id, version_number, status, snapshot_json, published_by, created_at)
    VALUES (?, 1, 'published', ?, 'admin@college.edu', ?)
  `).run(COLLEGE_ID, mapJson, now);

  db.prepare(`
    INSERT INTO users (id, institution_id, email, name, role, password_hash, created_at)
    VALUES (?, ?, 'admin@college.edu', 'Campus Administrator', 'college_admin', ?, ?)
  `).run(`USR-${crypto.randomBytes(4).toString('hex')}`, COLLEGE_ID, hashPassword('College@2026'), now);

  db.prepare(`
    INSERT INTO qr_codes (id, institution_id, label, target_mode, target_node, created_at)
    VALUES (?, ?, 'Main Gate Visitor QR', 'visitor', 'main_gate', ?)
  `).run(`QR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`, COLLEGE_ID, now);

  db.prepare(`
    INSERT INTO audit_logs (institution_id, user_email, user_role, action, details, created_at)
    VALUES (?, 'system', 'college_admin', 'SYSTEM_INIT', 'Initialized single-college IIT Bombay Campus map (v1).', ?)
  `).run(COLLEGE_ID, now);
}

// Initialize or migrate from old multi-college seed to single-college IITB layout
const instRows = db.prepare('SELECT id, slug FROM institutions').all();
if (instRows.length === 0 || instRows.some((r) => r.id !== COLLEGE_ID)) {
  seedSingleCollege();
} else {
  const visCols = db.prepare('PRAGMA table_info(visitors)').all().map((c) => c.name);
  if (!visCols.includes('allow_outside_access')) {
    db.exec('ALTER TABLE visitors ADD COLUMN allow_outside_access INTEGER NOT NULL DEFAULT 0;');
  }
  const inst = db.prepare('SELECT name, draft_map_json, published_map_json FROM institutions WHERE id = ?').get(COLLEGE_ID);
  if (inst) {
    const dMap = JSON.parse(inst.draft_map_json);
    const pMap = JSON.parse(inst.published_map_json);
    const colorMap = { '#1e4620': '#1e3a8a', '#0f766e': '#0369a1', '#15803d': '#b45309' };
    let changed = inst.name === 'IIT Bombay Campus';
    for (const m of [dMap, pMap]) {
      if (inst.name === 'IIT Bombay Campus') {
        m.config.name = IITB_MAP.config.name;
        if (m.config.welcomeTitle === 'Welcome to Our College') m.config.welcomeTitle = IITB_MAP.config.welcomeTitle;
        if (m.config.welcomeSubtitle && m.config.welcomeSubtitle.includes('live location and camera to click a selfie')) {
          m.config.welcomeSubtitle = IITB_MAP.config.welcomeSubtitle;
        }
        if (m.config.contactInfo && !m.config.contactInfo.includes('IIT Bombay')) m.config.contactInfo = IITB_MAP.config.contactInfo;
      }
      for (const b of m.buildings || []) {
        if (b.id === 'main_gate' && b.color === '#1e4620') {
          b.color = '#0c1b33';
          changed = true;
        } else if (colorMap[b.color]) {
          b.color = colorMap[b.color];
          changed = true;
        }
      }
    }
    if (changed) {
      db.prepare('UPDATE institutions SET name = ?, draft_map_json = ?, published_map_json = ? WHERE id = ?').run(
        pMap.config.name || IITB_MAP.config.name,
        JSON.stringify(dMap),
        JSON.stringify(pMap),
        COLLEGE_ID
      );
    }
  }
}

function getCollege() {
  return db.prepare('SELECT * FROM institutions WHERE id = ?').get(COLLEGE_ID);
}

function getPublishedMap() {
  const inst = getCollege();
  if (!inst) return null;
  return {
    institution: {
      id: inst.id,
      slug: inst.slug,
      name: inst.name,
      shortName: inst.short_name,
      publishedVersion: inst.published_version,
    },
    map: JSON.parse(inst.published_map_json),
  };
}

function getDraftAndPublishedMap() {
  const inst = getCollege();
  if (!inst) return null;
  return {
    institution: {
      id: inst.id,
      slug: inst.slug,
      name: inst.name,
      shortName: inst.short_name,
      publishedVersion: inst.published_version,
    },
    draftMap: JSON.parse(inst.draft_map_json),
    publishedMap: JSON.parse(inst.published_map_json),
    versions: db
      .prepare('SELECT id, version_number, status, published_by, created_at FROM map_versions WHERE institution_id = ? ORDER BY version_number DESC LIMIT 10')
      .all(inst.id),
  };
}

function saveDraftMap(draftMapObj, user) {
  db.prepare('UPDATE institutions SET draft_map_json = ? WHERE id = ?').run(
    JSON.stringify(draftMapObj),
    COLLEGE_ID
  );
  logAudit(COLLEGE_ID, user.email, user.role, 'SAVE_DRAFT_MAP', 'Saved draft map changes.');
  return getDraftAndPublishedMap();
}

function publishMap(draftMapObj, user) {
  const inst = getCollege();
  if (!inst) return null;
  const now = new Date().toISOString();
  const nextVersion = (inst.published_version || 1) + 1;
  const mapObj = draftMapObj || JSON.parse(inst.draft_map_json);
  const mapJson = JSON.stringify(mapObj);

  db.prepare(`
    UPDATE institutions
    SET name = ?, short_name = ?, origin_lat = ?, origin_lng = ?,
        draft_map_json = ?, published_map_json = ?, published_version = ?
    WHERE id = ?
  `).run(
    mapObj.config.name || inst.name,
    mapObj.config.shortName || inst.short_name,
    mapObj.config.originLat || inst.origin_lat,
    mapObj.config.originLng || inst.origin_lng,
    mapJson,
    mapJson,
    nextVersion,
    COLLEGE_ID
  );

  db.prepare(`
    INSERT INTO map_versions (institution_id, version_number, status, snapshot_json, published_by, created_at)
    VALUES (?, ?, 'published', ?, ?, ?)
  `).run(COLLEGE_ID, nextVersion, mapJson, user.email, now);

  logAudit(COLLEGE_ID, user.email, user.role, 'PUBLISH_MAP', `Published campus map v${nextVersion}.`);
  return getDraftAndPublishedMap();
}

function updateCollegeSettings(settings, user) {
  const bundle = getDraftAndPublishedMap();
  const draft = structuredClone(bundle.draftMap);
  const pub = structuredClone(bundle.publishedMap);

  for (const target of [draft.config, pub.config]) {
    if (settings.name) target.name = String(settings.name).trim();
    if (settings.shortName) target.shortName = String(settings.shortName).trim();
    if (settings.welcomeTitle) target.welcomeTitle = String(settings.welcomeTitle).trim();
    if (settings.welcomeSubtitle !== undefined) target.welcomeSubtitle = String(settings.welcomeSubtitle).trim();
    if (settings.contactInfo !== undefined) target.contactInfo = String(settings.contactInfo).trim();
    if (settings.officeStart) target.officeStart = String(settings.officeStart).trim();
    if (settings.officeEnd) target.officeEnd = String(settings.officeEnd).trim();
    if (typeof settings.allowOutsideCampusMap === 'boolean') {
      target.allowOutsideCampusMap = settings.allowOutsideCampusMap;
    }
    if (Number.isFinite(Number(settings.originLat))) target.originLat = Number(settings.originLat);
    if (Number.isFinite(Number(settings.originLng))) target.originLng = Number(settings.originLng);
  }

  db.prepare(`
    UPDATE institutions
    SET name = ?, short_name = ?, origin_lat = ?, origin_lng = ?,
        draft_map_json = ?, published_map_json = ?
    WHERE id = ?
  `).run(
    pub.config.name,
    pub.config.shortName,
    pub.config.originLat,
    pub.config.originLng,
    JSON.stringify(draft),
    JSON.stringify(pub),
    COLLEGE_ID
  );

  logAudit(
    COLLEGE_ID,
    user.email,
    user.role,
    'UPDATE_SETTINGS',
    `Updated college settings (Outside map access: ${pub.config.allowOutsideCampusMap ? 'Allowed' : 'Restricted'}, Hours: ${pub.config.officeStart} - ${pub.config.officeEnd}).`
  );
  return getDraftAndPublishedMap();
}

function setVisitorOutsideAccess(visitorId, allow, user) {
  const existing = getVisitorById(visitorId);
  if (!existing) return null;
  const allowInt = allow ? 1 : 0;
  const nextStatus = allow && existing.status === 'exited' ? 'active' : existing.status;

  db.prepare(`
    UPDATE visitors
    SET allow_outside_access = ?,
        status = ?,
        inside_campus = CASE WHEN ? = 1 THEN 1 ELSE inside_campus END
    WHERE id = ?
  `).run(allowInt, nextStatus, allowInt, visitorId);

  logAudit(
    COLLEGE_ID,
    user.email,
    user.role,
    allow ? 'ALLOW_OUTSIDE_ACCESS' : 'REVOKE_OUTSIDE_ACCESS',
    `${allow ? 'Granted' : 'Revoked'} outside-campus map access for ${existing.name} (${visitorId}).`
  );
  return getVisitorById(visitorId);
}

function getUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim().toLowerCase());
}

function updateUserPassword(userId, newPassword) {
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), userId);
}

function listQrCodes() {
  return db.prepare('SELECT * FROM qr_codes WHERE institution_id = ? ORDER BY created_at DESC').all(COLLEGE_ID);
}

function createQrCode({ label, targetNode }, user) {
  const id = `QR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  db.prepare(
    "INSERT INTO qr_codes (id, institution_id, label, target_mode, target_node, created_at) VALUES (?, ?, ?, 'visitor', ?, ?)"
  ).run(id, COLLEGE_ID, label.trim(), targetNode || 'main_gate', now);
  logAudit(COLLEGE_ID, user.email, user.role, 'CREATE_QR', `Created visitor QR "${label}" at ${targetNode}`);
  return db.prepare('SELECT * FROM qr_codes WHERE id = ?').get(id);
}

function logAudit(institutionId, userEmail, userRole, action, details) {
  db.prepare(
    'INSERT INTO audit_logs (institution_id, user_email, user_role, action, details, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(institutionId || COLLEGE_ID, userEmail, userRole, action, details, new Date().toISOString());
}

function listAuditLogs() {
  return db
    .prepare('SELECT * FROM audit_logs WHERE institution_id = ? ORDER BY id DESC LIMIT 60')
    .all(COLLEGE_ID);
}

function createVisitor({
  id,
  name,
  originFrom,
  phone,
  workTitle,
  buildingId,
  facultyName,
  isCustom,
  lat,
  lng,
  mapX,
  mapY,
  insideCampus,
  allowOutsideAccess,
  locationSource,
  entryTime,
  selfieData,
  selfieLat,
  selfieLng,
  selfieCapturedAt,
}) {
  const nowIso = entryTime || new Date().toISOString();
  const nowLocal = formatLocalTimestamp(nowIso);
  const canAccess = Boolean(insideCampus || allowOutsideAccess);
  const status = canAccess ? 'active' : 'exited';

  db.prepare(`
    INSERT INTO visitors (
      id, institution_id, name, origin_from, phone, current_work, current_building_id,
      status, entry_time, entry_time_local, exit_time, exit_time_local,
      last_seen_time, last_lat, last_lng, last_map_x, last_map_y,
      inside_campus, location_source, selfie_data, selfie_lat, selfie_lng, selfie_captured_at, faculty_name, allow_outside_access
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    COLLEGE_ID,
    name,
    originFrom,
    phone,
    workTitle,
    buildingId,
    status,
    nowIso,
    nowLocal,
    canAccess ? null : nowIso,
    canAccess ? null : nowLocal,
    nowIso,
    lat ?? null,
    lng ?? null,
    mapX ?? null,
    mapY ?? null,
    insideCampus ? 1 : 0,
    locationSource || 'gps',
    selfieData || null,
    selfieLat ?? null,
    selfieLng ?? null,
    selfieCapturedAt || nowIso,
    facultyName || null,
    allowOutsideAccess ? 1 : 0
  );

  db.prepare(`
    INSERT INTO visit_works (visitor_id, institution_id, work_title, building_id, faculty_name, is_custom, started_at, started_at_local)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, COLLEGE_ID, workTitle, buildingId, facultyName || null, isCustom ? 1 : 0, nowIso, nowLocal);

  return getVisitorById(id);
}

function addVisitorWork(visitorId, { workTitle, buildingId, facultyName, isCustom, timestamp }) {
  const nowIso = timestamp || new Date().toISOString();
  const nowLocal = formatLocalTimestamp(nowIso);
  const existing = getVisitorById(visitorId);
  if (!existing) return null;

  db.prepare(`
    UPDATE visitors
    SET current_work = ?, current_building_id = ?, faculty_name = COALESCE(?, faculty_name), last_seen_time = ?
    WHERE id = ?
  `).run(workTitle, buildingId, facultyName || null, nowIso, visitorId);

  db.prepare(`
    INSERT INTO visit_works (visitor_id, institution_id, work_title, building_id, faculty_name, is_custom, started_at, started_at_local)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(visitorId, COLLEGE_ID, workTitle, buildingId, facultyName || null, isCustom ? 1 : 0, nowIso, nowLocal);

  return getVisitorById(visitorId);
}

function updateVisitorLocation(visitorId, { lat, lng, mapX, mapY, insideCampus, allowOutsideAccess, isOfflineZone, timestamp, locationSource }) {
  const nowIso = timestamp || new Date().toISOString();
  const nowLocal = formatLocalTimestamp(nowIso);
  const existing = getVisitorById(visitorId);
  if (!existing) return null;

  const allowedOutside = Boolean(allowOutsideAccess || existing.allow_outside_access);
  if (!insideCampus && !allowedOutside) {
    const exitIso = existing.exit_time || nowIso;
    const exitLocal = existing.exit_time_local || nowLocal;
    db.prepare(`
      UPDATE visitors
      SET status = 'exited',
          inside_campus = 0,
          exit_time = ?,
          exit_time_local = ?,
          last_seen_time = ?,
          last_lat = ?,
          last_lng = ?,
          last_map_x = ?,
          last_map_y = ?,
          location_source = ?
      WHERE id = ?
    `).run(exitIso, exitLocal, nowIso, lat ?? null, lng ?? null, mapX ?? null, mapY ?? null, locationSource || existing.location_source, visitorId);
  } else {
    const locked = existing.status === 'exited' || existing.status === 'expired';
    const nextStatus = locked && !allowedOutside ? existing.status : isOfflineZone ? 'offline_zone' : 'active';
    db.prepare(`
      UPDATE visitors
      SET status = ?,
          inside_campus = ?,
          last_seen_time = ?,
          last_lat = ?,
          last_lng = ?,
          last_map_x = ?,
          last_map_y = ?,
          location_source = ?
      WHERE id = ?
    `).run(
      nextStatus,
      insideCampus ? 1 : 0,
      nowIso,
      lat ?? null,
      lng ?? null,
      mapX ?? null,
      mapY ?? null,
      locationSource || existing.location_source,
      visitorId
    );
  }
  return getVisitorById(visitorId);
}

function markVisitorExpired(visitorId) {
  const nowIso = new Date().toISOString();
  const nowLocal = formatLocalTimestamp(nowIso);
  db.prepare(`
    UPDATE visitors
    SET status = 'expired',
        inside_campus = 0,
        exit_time = COALESCE(exit_time, ?),
        exit_time_local = COALESCE(exit_time_local, ?)
    WHERE id = ?
  `).run(nowIso, nowLocal, visitorId);
  return getVisitorById(visitorId);
}

function recordVisitorExit(visitorId, { lat, lng, mapX, mapY, exitTime }) {
  const nowIso = exitTime || new Date().toISOString();
  const nowLocal = formatLocalTimestamp(nowIso);
  const existing = getVisitorById(visitorId);
  if (!existing) return null;

  const exitIso = existing.exit_time || nowIso;
  const exitLocal = existing.exit_time_local || nowLocal;

  db.prepare(`
    UPDATE visitors
    SET status = 'exited',
        inside_campus = 0,
        exit_time = ?,
        exit_time_local = ?,
        last_seen_time = ?,
        last_lat = COALESCE(?, last_lat),
        last_lng = COALESCE(?, last_lng),
        last_map_x = COALESCE(?, last_map_x),
        last_map_y = COALESCE(?, last_map_y)
    WHERE id = ?
  `).run(exitIso, exitLocal, nowIso, lat ?? null, lng ?? null, mapX ?? null, mapY ?? null, visitorId);

  return getVisitorById(visitorId);
}

function getVisitorById(visitorId) {
  const visitor = db.prepare('SELECT * FROM visitors WHERE id = ?').get(visitorId);
  if (!visitor) return null;
  const works = db.prepare('SELECT * FROM visit_works WHERE visitor_id = ? ORDER BY id ASC').all(visitorId);
  return { ...visitor, works };
}

function listVisitors({ status, search } = {}) {
  let sql = 'SELECT * FROM visitors WHERE institution_id = ?';
  const params = [COLLEGE_ID];

  if (status && status !== 'all') {
    sql += ' AND status = ?';
    params.push(status);
  }
  if (search && search.trim()) {
    sql += ' AND (name LIKE ? OR origin_from LIKE ? OR phone LIKE ? OR current_work LIKE ?)';
    const q = `%${search.trim()}%`;
    params.push(q, q, q, q);
  }
  sql += ' ORDER BY entry_time DESC';

  const visitors = db.prepare(sql).all(...params);
  const allWorks = db.prepare('SELECT * FROM visit_works WHERE institution_id = ? ORDER BY id ASC').all(COLLEGE_ID);
  const worksByVisitor = new Map();
  for (const w of allWorks) {
    if (!worksByVisitor.has(w.visitor_id)) worksByVisitor.set(w.visitor_id, []);
    worksByVisitor.get(w.visitor_id).push(w);
  }
  return visitors.map((v) => ({ ...v, works: worksByVisitor.get(v.id) || [] }));
}

function getStats() {
  const total = db.prepare('SELECT COUNT(*) AS c FROM visitors WHERE institution_id = ?').get(COLLEGE_ID).c;
  const active = db
    .prepare("SELECT COUNT(*) AS c FROM visitors WHERE institution_id = ? AND status IN ('active', 'offline_zone')")
    .get(COLLEGE_ID).c;
  const offlineZone = db
    .prepare("SELECT COUNT(*) AS c FROM visitors WHERE institution_id = ? AND status = 'offline_zone'")
    .get(COLLEGE_ID).c;
  const exited = db
    .prepare("SELECT COUNT(*) AS c FROM visitors WHERE institution_id = ? AND status IN ('exited', 'expired')")
    .get(COLLEGE_ID).c;
  return { total, active, offlineZone, exited };
}

module.exports = {
  db,
  COLLEGE_ID,
  getPublishedMap,
  getDraftAndPublishedMap,
  saveDraftMap,
  publishMap,
  updateCollegeSettings,
  setVisitorOutsideAccess,
  getUserByEmail,
  updateUserPassword,
  listQrCodes,
  createQrCode,
  logAudit,
  listAuditLogs,
  createVisitor,
  addVisitorWork,
  updateVisitorLocation,
  markVisitorExpired,
  recordVisitorExit,
  getVisitorById,
  listVisitors,
  getStats,
  formatLocalTimestamp,
};
