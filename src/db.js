const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('./auth');
const { HORIZON_MAP, SUMMIT_MAP } = require('./seed-data');

const DATA_DIR = process.env.VERCEL ? '/tmp/nav-data' : path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const DB_PATH = path.join(DATA_DIR, 'nav.db');
const db = new DatabaseSync(DB_PATH);

// Upgrade legacy v1 schema cleanly if institutions table is missing
const hasInstitutions = db
  .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='institutions'")
  .get();

if (!hasInstitutions) {
  db.exec(`
    DROP TABLE IF EXISTS visit_works;
    DROP TABLE IF EXISTS visitors;
  `);
}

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
    role TEXT NOT NULL, -- 'platform_admin' | 'college_admin'
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS map_versions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    institution_id TEXT NOT NULL,
    version_number INTEGER NOT NULL,
    status TEXT NOT NULL, -- 'draft' | 'published'
    snapshot_json TEXT NOT NULL,
    published_by TEXT NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY (institution_id) REFERENCES institutions(id) ON DELETE CASCADE
  );

  CREATE TABLE IF NOT EXISTS qr_codes (
    id TEXT PRIMARY KEY,
    institution_id TEXT NOT NULL,
    label TEXT NOT NULL,
    target_mode TEXT NOT NULL DEFAULT 'visitor', -- 'visitor' | 'student'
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
    status TEXT NOT NULL DEFAULT 'active', -- 'active' | 'offline_zone' | 'exited'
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

function formatLocalTimestamp(isoString) {
  const date = isoString ? new Date(isoString) : new Date();
  return date.toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  });
}

function seedInstitution(instId, mapObj, adminEmail, adminName, adminPass) {
  const now = new Date().toISOString();
  const mapJson = JSON.stringify(mapObj);

  db.prepare(`
    INSERT INTO institutions (
      id, slug, name, short_name, origin_lat, origin_lng,
      boundary_polygon_json, dead_zones_json, published_version,
      draft_map_json, published_map_json, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?)
  `).run(
    instId,
    mapObj.config.slug,
    mapObj.config.name,
    mapObj.config.shortName,
    mapObj.config.originLat,
    mapObj.config.originLng,
    JSON.stringify(mapObj.config.boundaryPolygon),
    JSON.stringify(mapObj.config.deadZones || []),
    mapJson,
    mapJson,
    now
  );

  db.prepare(`
    INSERT INTO map_versions (institution_id, version_number, status, snapshot_json, published_by, created_at)
    VALUES (?, 1, 'published', ?, ?, ?)
  `).run(instId, mapJson, adminEmail, now);

  db.prepare(`
    INSERT INTO users (id, institution_id, email, name, role, password_hash, created_at)
    VALUES (?, ?, ?, ?, 'college_admin', ?, ?)
  `).run(`USR-${crypto.randomBytes(4).toString('hex')}`, instId, adminEmail, adminName, hashPassword(adminPass), now);

  db.prepare(`
    INSERT INTO qr_codes (id, institution_id, label, target_mode, target_node, created_at)
    VALUES (?, ?, ?, 'visitor', 'main_gate', ?)
  `).run(`QR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`, instId, 'Main Entry Gate (Visitor Check-In)', now);

  db.prepare(`
    INSERT INTO qr_codes (id, institution_id, label, target_mode, target_node, created_at)
    VALUES (?, ?, ?, 'student', 'admin_block', ?)
  `).run(`QR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`, instId, 'Admin Block Courtyard (Student Map)', now);
}

// Seed initial multi-college data if empty
const existingCount = db.prepare('SELECT COUNT(*) AS c FROM institutions').get().c;
if (existingCount === 0) {
  seedInstitution('INST-HORIZON', HORIZON_MAP, 'admin@horizon.edu', 'Horizon Campus Admin', 'Horizon@2026');
  seedInstitution('INST-SUMMIT', SUMMIT_MAP, 'admin@summit.edu', 'Summit Campus Admin', 'Summit@2026');

  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO users (id, institution_id, email, name, role, password_hash, created_at)
    VALUES (?, 'INST-HORIZON', 'platform@nav.edu', 'Platform Super Admin', 'platform_admin', ?, ?)
  `).run(`USR-PLATFORM`, hashPassword('Platform@2026'), now);

  db.prepare(`
    INSERT INTO audit_logs (institution_id, user_email, user_role, action, details, created_at)
    VALUES ('INST-HORIZON', 'platform@nav.edu', 'platform_admin', 'SYSTEM_SEED', 'Initialized multi-college platform with Horizon & Summit campuses (v1 published).', ?)
  `).run(now);
} else {
  // Ensure existing DB rows get faculty_name column & facultyList without losing visitor records
  const visCols = db.prepare('PRAGMA table_info(visitors)').all().map((c) => c.name);
  if (!visCols.includes('faculty_name')) {
    db.exec('ALTER TABLE visitors ADD COLUMN faculty_name TEXT;');
  }
  const workCols = db.prepare('PRAGMA table_info(visit_works)').all().map((c) => c.name);
  if (!workCols.includes('faculty_name')) {
    db.exec('ALTER TABLE visit_works ADD COLUMN faculty_name TEXT;');
  }
  const hRow = db.prepare("SELECT published_map_json FROM institutions WHERE id = 'INST-HORIZON'").get();
  if (hRow) {
    const parsed = JSON.parse(hRow.published_map_json);
    if (!parsed.facultyList) {
      const jsonH = JSON.stringify(HORIZON_MAP);
      db.prepare("UPDATE institutions SET draft_map_json = ?, published_map_json = ? WHERE id = 'INST-HORIZON'").run(jsonH, jsonH);
      const jsonS = JSON.stringify(SUMMIT_MAP);
      db.prepare("UPDATE institutions SET draft_map_json = ?, published_map_json = ? WHERE id = 'INST-SUMMIT'").run(jsonS, jsonS);
    }
  }
}

function listInstitutions() {
  return db
    .prepare('SELECT id, slug, name, short_name, origin_lat, origin_lng, published_version, created_at FROM institutions ORDER BY created_at ASC')
    .all();
}

function getInstitutionBySlugOrId(identifier) {
  if (!identifier) {
    return db.prepare('SELECT * FROM institutions ORDER BY created_at ASC LIMIT 1').get();
  }
  return (
    db.prepare('SELECT * FROM institutions WHERE id = ? OR slug = ?').get(identifier, identifier) ||
    null
  );
}

function getPublishedMap(identifier) {
  const inst = getInstitutionBySlugOrId(identifier);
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

function getDraftAndPublishedMap(institutionId) {
  const inst = getInstitutionBySlugOrId(institutionId);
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

function saveDraftMap(institutionId, draftMapObj, user) {
  db.prepare('UPDATE institutions SET draft_map_json = ? WHERE id = ?').run(
    JSON.stringify(draftMapObj),
    institutionId
  );
  logAudit(institutionId, user.email, user.role, 'SAVE_DRAFT_MAP', 'Saved unpublished draft campus map edits.');
  return getDraftAndPublishedMap(institutionId);
}

function publishMap(institutionId, draftMapObj, user) {
  const inst = getInstitutionBySlugOrId(institutionId);
  if (!inst) return null;
  const now = new Date().toISOString();
  const nextVersion = (inst.published_version || 1) + 1;
  const mapToPublish = draftMapObj ? JSON.stringify(draftMapObj) : inst.draft_map_json;

  db.prepare(`
    UPDATE institutions
    SET draft_map_json = ?, published_map_json = ?, published_version = ?
    WHERE id = ?
  `).run(mapToPublish, mapToPublish, nextVersion, institutionId);

  db.prepare(`
    INSERT INTO map_versions (institution_id, version_number, status, snapshot_json, published_by, created_at)
    VALUES (?, ?, 'published', ?, ?, ?)
  `).run(institutionId, nextVersion, mapToPublish, user.email, now);

  logAudit(
    institutionId,
    user.email,
    user.role,
    'PUBLISH_MAP',
    `Published Campus Map v${nextVersion} to students and visitors.`
  );
  return getDraftAndPublishedMap(institutionId);
}

function createInstitution({ name, shortName, slug, originLat, originLng, adminEmail, adminName, adminPass }, actor) {
  const cleanSlug = String(slug).trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-');
  const instId = `INST-${crypto.randomBytes(4).toString('hex').toUpperCase()}`;
  const starterMap = {
    config: {
      slug: cleanSlug,
      name: name.trim(),
      shortName: (shortName || name).trim(),
      mapWidth: 1000,
      mapHeight: 700,
      metersPerUnit: 0.6,
      originLat: Number(originLat) || 12.9716,
      originLng: Number(originLng) || 77.5946,
      boundaryPolygon: [
        { x: 100, y: 70 },
        { x: 900, y: 70 },
        { x: 920, y: 620 },
        { x: 500, y: 660 },
        { x: 80, y: 620 },
      ],
      deadZones: [],
    },
    buildings: [
      { id: 'main_gate', name: 'Main Gate', shortLabel: 'Main Gate', category: 'Entry / Exit', x: 500, y: 615, width: 120, height: 44, color: '#0f766e', description: 'Visitor Check-In Gate', floors: [{ floor: 0, name: 'Gate', rooms: ['Security Desk'] }] },
      { id: 'admin_block', name: 'Administration Block', shortLabel: 'Admin Block', category: 'Administration', x: 500, y: 420, width: 165, height: 80, color: '#1d4ed8', description: 'Admissions & Help Desk', floors: [{ floor: 0, name: 'Ground Floor', rooms: ['Reception'] }] },
    ],
    graphNodes: {
      main_gate: { x: 500, y: 615 },
      admin_block: { x: 500, y: 420 },
    },
    graphEdges: [['main_gate', 'admin_block']],
    workOptions: [
      { id: `${cleanSlug}-adm`, title: 'Admissions / Help Desk', buildingId: 'admin_block', category: 'Administration', room: 'Ground Floor', keywords: 'admission office help desk', workRangeRadius: 125 },
      { id: `${cleanSlug}-exit`, title: 'Exit Campus — Return to Main Gate', buildingId: 'main_gate', category: 'Exit', room: 'Main Gate', keywords: 'exit back gate', workRangeRadius: 110 },
    ],
  };

  seedInstitution(
    instId,
    starterMap,
    adminEmail.trim().toLowerCase(),
    (adminName || `${shortName} Admin`).trim(),
    adminPass
  );
  logAudit(instId, actor.email, actor.role, 'CREATE_INSTITUTION', `Registered institution ${name} (${cleanSlug})`);
  return getInstitutionBySlugOrId(instId);
}

function getUserByEmail(email) {
  return db.prepare('SELECT * FROM users WHERE email = ?').get(String(email || '').trim().toLowerCase());
}

function updateUserPassword(userId, newPassword) {
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(newPassword), userId);
}

function listUsersByInstitution(institutionId) {
  return db
    .prepare('SELECT id, institution_id, email, name, role, created_at FROM users WHERE institution_id = ? ORDER BY created_at ASC')
    .all(institutionId);
}

function listQrCodes(institutionId) {
  return db.prepare('SELECT * FROM qr_codes WHERE institution_id = ? ORDER BY created_at DESC').all(institutionId);
}

function createQrCode(institutionId, { label, targetMode, targetNode }, user) {
  const id = `QR-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;
  const now = new Date().toISOString();
  db.prepare(
    'INSERT INTO qr_codes (id, institution_id, label, target_mode, target_node, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(id, institutionId, label.trim(), targetMode || 'visitor', targetNode || 'main_gate', now);
  logAudit(institutionId, user.email, user.role, 'CREATE_QR', `Created ${targetMode} QR code "${label}" at ${targetNode}`);
  return db.prepare('SELECT * FROM qr_codes WHERE id = ?').get(id);
}

function logAudit(institutionId, userEmail, userRole, action, details) {
  db.prepare(
    'INSERT INTO audit_logs (institution_id, user_email, user_role, action, details, created_at) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(institutionId, userEmail, userRole, action, details, new Date().toISOString());
}

function listAuditLogs(institutionId) {
  return db
    .prepare('SELECT * FROM audit_logs WHERE institution_id = ? ORDER BY id DESC LIMIT 60')
    .all(institutionId);
}

function createVisitor({
  id,
  institutionId,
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
  locationSource,
  entryTime,
  selfieData,
  selfieLat,
  selfieLng,
  selfieCapturedAt,
}) {
  const nowIso = entryTime || new Date().toISOString();
  const nowLocal = formatLocalTimestamp(nowIso);
  const status = insideCampus ? 'active' : 'exited';

  db.prepare(`
    INSERT INTO visitors (
      id, institution_id, name, origin_from, phone, current_work, current_building_id,
      status, entry_time, entry_time_local, exit_time, exit_time_local,
      last_seen_time, last_lat, last_lng, last_map_x, last_map_y,
      inside_campus, location_source, selfie_data, selfie_lat, selfie_lng, selfie_captured_at, faculty_name
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    institutionId,
    name,
    originFrom,
    phone,
    workTitle,
    buildingId,
    status,
    nowIso,
    nowLocal,
    insideCampus ? null : nowIso,
    insideCampus ? null : nowLocal,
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
    facultyName || null
  );

  db.prepare(`
    INSERT INTO visit_works (visitor_id, institution_id, work_title, building_id, faculty_name, is_custom, started_at, started_at_local)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, institutionId, workTitle, buildingId, facultyName || null, isCustom ? 1 : 0, nowIso, nowLocal);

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
  `).run(visitorId, existing.institution_id, workTitle, buildingId, facultyName || null, isCustom ? 1 : 0, nowIso, nowLocal);

  return getVisitorById(visitorId);
}

function updateVisitorLocation(visitorId, { lat, lng, mapX, mapY, insideCampus, isOfflineZone, timestamp, locationSource }) {
  const nowIso = timestamp || new Date().toISOString();
  const nowLocal = formatLocalTimestamp(nowIso);
  const existing = getVisitorById(visitorId);
  if (!existing) return null;

  if (!insideCampus) {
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
    const nextStatus = existing.status === 'exited' ? 'exited' : isOfflineZone ? 'offline_zone' : 'active';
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
      existing.status === 'exited' ? 0 : 1,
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

function listVisitors({ institutionId, status, search } = {}) {
  let sql = 'SELECT * FROM visitors';
  const conditions = [];
  const params = [];

  if (institutionId) {
    conditions.push('institution_id = ?');
    params.push(institutionId);
  }
  if (status && status !== 'all') {
    conditions.push('status = ?');
    params.push(status);
  }
  if (search && search.trim()) {
    conditions.push('(name LIKE ? OR origin_from LIKE ? OR phone LIKE ? OR current_work LIKE ?)');
    const q = `%${search.trim()}%`;
    params.push(q, q, q, q);
  }
  if (conditions.length > 0) {
    sql += ' WHERE ' + conditions.join(' AND ');
  }
  sql += ' ORDER BY entry_time DESC';

  const visitors = db.prepare(sql).all(...params);
  const allWorks = institutionId
    ? db.prepare('SELECT * FROM visit_works WHERE institution_id = ? ORDER BY id ASC').all(institutionId)
    : db.prepare('SELECT * FROM visit_works ORDER BY id ASC').all();

  const worksByVisitor = new Map();
  for (const w of allWorks) {
    if (!worksByVisitor.has(w.visitor_id)) worksByVisitor.set(w.visitor_id, []);
    worksByVisitor.get(w.visitor_id).push(w);
  }
  return visitors.map((v) => ({ ...v, works: worksByVisitor.get(v.id) || [] }));
}

function getStats(institutionId) {
  const where = institutionId ? 'WHERE institution_id = ?' : '';
  const args = institutionId ? [institutionId] : [];
  const total = db.prepare(`SELECT COUNT(*) AS c FROM visitors ${where}`).get(...args).c;
  const active = db
    .prepare(
      `SELECT COUNT(*) AS c FROM visitors ${where ? where + ' AND' : 'WHERE'} status IN ('active', 'offline_zone')`
    )
    .get(...args).c;
  const offlineZone = db
    .prepare(
      `SELECT COUNT(*) AS c FROM visitors ${where ? where + ' AND' : 'WHERE'} status = 'offline_zone'`
    )
    .get(...args).c;
  const exited = db
    .prepare(
      `SELECT COUNT(*) AS c FROM visitors ${where ? where + ' AND' : 'WHERE'} status = 'exited'`
    )
    .get(...args).c;

  const exitedRows = db
    .prepare(
      `SELECT entry_time, exit_time FROM visitors ${where ? where + ' AND' : 'WHERE'} exit_time IS NOT NULL`
    )
    .all(...args);
  let avgMinutes = 0;
  if (exitedRows.length > 0) {
    const sumMs = exitedRows.reduce((acc, r) => {
      const diff = new Date(r.exit_time).getTime() - new Date(r.entry_time).getTime();
      return acc + Math.max(0, diff);
    }, 0);
    avgMinutes = Math.round(sumMs / exitedRows.length / 60000);
  }

  return { total, active, offlineZone, exited, avgMinutes };
}

module.exports = {
  db,
  listInstitutions,
  getInstitutionBySlugOrId,
  getPublishedMap,
  getDraftAndPublishedMap,
  saveDraftMap,
  publishMap,
  createInstitution,
  getUserByEmail,
  updateUserPassword,
  listUsersByInstitution,
  listQrCodes,
  createQrCode,
  logAudit,
  listAuditLogs,
  createVisitor,
  addVisitorWork,
  updateVisitorLocation,
  recordVisitorExit,
  getVisitorById,
  listVisitors,
  getStats,
  formatLocalTimestamp,
};
