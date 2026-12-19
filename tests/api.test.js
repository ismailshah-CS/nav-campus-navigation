const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const campus = require('../src/campus-data');
const { IITB_MAP } = require('../src/seed-data');
const app = require('../server');
const auth = require('../src/auth');
const { db } = require('../src/db');

let server;
let baseUrl;

test.before(async () => {
  auth.resetRateLimitsForTests();
  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
});

test('IIT Bombay Web Mercator GIS, geofence, routing, and office-hours expiry', () => {
  // Real IIT Bombay Main Gate (Powai) must be inside boundary
  const gatePt = campus.gpsToMap(19.1253, 72.9175, IITB_MAP.config);
  assert.equal(campus.isInsideCampus(gatePt.x, gatePt.y, IITB_MAP.config), true);

  // Outside Powai south boundary
  const outPt = campus.gpsToMap(19.1180, 72.9175, IITB_MAP.config);
  assert.equal(campus.isInsideCampus(outPt.x, outPt.y, IITB_MAP.config), false);

  const route = campus.computeRoute(gatePt.x, gatePt.y, 'main_building', IITB_MAP);
  assert.ok(route.points.length >= 4);
  assert.ok(route.distanceMeters > 400);

  // Office hours expiry checks
  const cfg = { officeStart: '09:00', officeEnd: '18:00', timezone: 'Asia/Kolkata' };
  const midDay = new Date('2026-12-19T06:00:00Z'); // 11:30 AM IST
  const afterClose = new Date('2026-12-19T13:00:00Z'); // 18:30 PM IST
  assert.equal(campus.isSessionExpiredByOfficeHours('2026-12-19T04:30:00Z', cfg, midDay), false);
  assert.equal(campus.isSessionExpiredByOfficeHours('2026-12-19T04:30:00Z', cfg, afterClose), true);
  assert.equal(campus.isSessionExpiredByOfficeHours('2026-12-18T05:00:00Z', cfg, midDay), true);
});

test('visitor-only routes, customizable admin settings, office-hours lockout, and security', async () => {
  // 1. Student & flow pages must be removed (404)
  assert.equal((await fetch(`${baseUrl}/student`)).status, 404);
  assert.equal((await fetch(`${baseUrl}/docs`)).status, 404);

  // 2. Brute-force lockout on Admin login
  for (let i = 0; i < 5; i++) {
    const bad = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@college.edu', password: 'wrong' }),
    });
    assert.equal(bad.status, 401);
  }
  const locked = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@college.edu', password: 'College@2026' }),
  });
  assert.equal(locked.status, 429);
  auth.resetRateLimitsForTests();

  // 3. Valid Admin Login + CSRF + Customizable College Settings
  const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@college.edu', password: 'College@2026' }),
  });
  assert.equal(loginRes.status, 200);
  const { csrfToken } = await loginRes.json();
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];

  const setRes = await fetch(`${baseUrl}/api/admin/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookie, 'x-csrf-token': csrfToken },
    body: JSON.stringify({
      name: 'IIT Bombay Campus',
      shortName: 'IIT Bombay',
      officeStart: '09:00',
      officeEnd: '18:00',
    }),
  });
  assert.equal(setRes.status, 200);

  // 4. Visitor Check-In requires live GPS, rejects outside-campus form (403) when disabled, and requires camera selfie
  const outsideRejected = await fetch(`${baseUrl}/api/visitors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Outside Visitor',
      originFrom: 'Mumbai',
      phone: '9876543210',
      workTitle: 'Admission — Science Stream',
      lat: 19.1180,
      lng: 72.9175,
      selfieData: 'data:image/jpeg;base64,/9j/',
    }),
  });
  assert.equal(outsideRejected.status, 403);
  const outsideRejectedBody = await outsideRejected.json();
  assert.equal(outsideRejectedBody.outsideCampusBlocked, true);

  const noGps = await fetch(`${baseUrl}/api/visitors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Test Visitor',
      originFrom: 'Mumbai',
      phone: '9876543210',
      workTitle: 'Admission — Science Stream',
      selfieData: 'data:image/jpeg;base64,/9j/',
    }),
  });
  assert.equal(noGps.status, 400);

  // Reject selfie without faceVerified === true
  const noFaceRes = await fetch(`${baseUrl}/api/visitors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'No Face Visitor',
      originFrom: 'Pune',
      phone: '9876543210',
      workTitle: 'Admission — Commerce Stream',
      lat: 19.1253,
      lng: 72.9175,
      selfieData: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/',
      faceVerified: false,
    }),
  });
  assert.equal(noFaceRes.status, 400);

  const okRes = await fetch(`${baseUrl}/api/visitors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Test IITB Visitor',
      originFrom: 'Pune',
      phone: '9876543210',
      workTitle: 'Admission — Commerce Stream',
      workId: 'work-adm-commerce',
      facultyName: 'Prof. R. Kulkarni (Commerce)',
      lat: 19.1253,
      lng: 72.9175,
      selfieData: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/',
      faceVerified: true,
      entryTime: new Date().toISOString(),
    }),
  });
  assert.equal(okRes.status, 201);
  const okData = await okRes.json();
  const vid = okData.visitor.id;
  const vToken = okData.visitorToken;
  assert.equal(okData.insideCampus, true);

  // 5. Test Admin Outside-Campus Access Override (per-visitor & college-wide)
  // Step outside campus -> exits
  const exitLocRes = await fetch(`${baseUrl}/api/visitors/${vid}/location`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-visitor-token': vToken },
    body: JSON.stringify({ lat: 19.1180, lng: 72.9175 }),
  });
  assert.equal(exitLocRes.status, 200);
  const exitLocData = await exitLocRes.json();
  assert.equal(exitLocData.canAccessMap, false);
  assert.equal(exitLocData.visitor.status, 'exited');

  // Admin grants outside-campus map access to this visitor -> restores active map access
  const grantRes = await fetch(`${baseUrl}/api/admin/visitors/${vid}/outside-access`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie, 'x-csrf-token': csrfToken },
    body: JSON.stringify({ allow: true }),
  });
  assert.equal(grantRes.status, 200);
  const grantData = await grantRes.json();
  assert.equal(grantData.visitor.allow_outside_access, 1);
  assert.equal(grantData.visitor.status, 'active');

  // Visitor outside campus can now update location & keep map access
  const outsideOkRes = await fetch(`${baseUrl}/api/visitors/${vid}/location`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-visitor-token': vToken },
    body: JSON.stringify({ lat: 19.1180, lng: 72.9175 }),
  });
  assert.equal(outsideOkRes.status, 200);
  const outsideOkData = await outsideOkRes.json();
  assert.equal(outsideOkData.canAccessMap, true);
  assert.equal(outsideOkData.allowOutsideAccess, true);

  // College-wide setting allowOutsideCampusMap = true (quick Techfest / event toggle)
  const setAllowRes = await fetch(`${baseUrl}/api/admin/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookie, 'x-csrf-token': csrfToken },
    body: JSON.stringify({ allowOutsideCampusMap: true }),
  });
  assert.equal(setAllowRes.status, 200);
  const campusCfg = await (await fetch(`${baseUrl}/api/campus`)).json();
  assert.equal(campusCfg.config.allowOutsideCampusMap, true);
  assert.equal(campusCfg.config.shortName, 'IIT Bombay');

  // Toggle back OFF cleanly preserves college config
  const setDisallowRes = await fetch(`${baseUrl}/api/admin/settings`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Cookie: cookie, 'x-csrf-token': csrfToken },
    body: JSON.stringify({ allowOutsideCampusMap: false }),
  });
  assert.equal(setDisallowRes.status, 200);
  const campusCfgOff = await (await fetch(`${baseUrl}/api/campus`)).json();
  assert.equal(campusCfgOff.config.allowOutsideCampusMap, false);
  assert.equal(campusCfgOff.config.shortName, 'IIT Bombay');

  // 6. Force entry_time to yesterday -> server must reject with 403 officeHoursExpired
  db.prepare('UPDATE visitors SET entry_time = ? WHERE id = ?').run('2026-12-18T05:00:00.000Z', vid);
  const expiredRes = await fetch(`${baseUrl}/api/visitors/${vid}/work`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-visitor-token': vToken },
    body: JSON.stringify({ workTitle: 'Central Library Visit' }),
  });
  assert.equal(expiredRes.status, 403);
  const expiredBody = await expiredRes.json();
  assert.equal(expiredBody.officeHoursExpired, true);

  // Cleanup
  db.prepare('DELETE FROM visitors WHERE id = ?').run(vid);
});
