const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const campus = require('../src/campus-data');
const { HORIZON_MAP } = require('../src/seed-data');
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

test('campus geofence, Admission/Results sections, faculty directory, and routing', () => {
  assert.equal(campus.isInsideCampus(500, 615, HORIZON_MAP.config), true);
  assert.equal(campus.isInsideCampus(500, 690, HORIZON_MAP.config), false);

  assert.ok(HORIZON_MAP.workOptions.some((w) => w.title.includes('Admission — Commerce')));
  assert.ok(HORIZON_MAP.workOptions.some((w) => w.title.includes('Admission — Science')));
  assert.ok(HORIZON_MAP.workOptions.some((w) => w.title.includes('Results — Commerce')));
  assert.ok(HORIZON_MAP.workOptions.some((w) => w.title.includes('Results — Science')));
  assert.ok(HORIZON_MAP.facultyList.length >= 5);

  const route = campus.computeRoute(500, 615, 'exam_cell', HORIZON_MAP);
  assert.ok(route.points.length >= 3);
});

test('security hardening: brute-force lockout, CSRF enforcement, RBAC, TXT import & visitor tokens', async () => {
  // 1. Brute-force lockout after 5 wrong passwords
  for (let i = 0; i < 5; i++) {
    const badRes = await fetch(`${baseUrl}/api/admin/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'admin@summit.edu', password: 'wrong-password' }),
    });
    assert.equal(badRes.status, 401);
  }
  const lockedRes = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@summit.edu', password: 'Summit@2026' }),
  });
  assert.equal(lockedRes.status, 429, 'Account/IP must be locked after 5 failed attempts');
  auth.resetRateLimitsForTests();

  // 2. Security Headers & Unauthenticated Redirect
  const unauthPage = await fetch(`${baseUrl}/admin`, { redirect: 'manual' });
  assert.equal(unauthPage.status, 302);
  assert.equal(unauthPage.headers.get('x-frame-options'), 'DENY');
  assert.equal(unauthPage.headers.get('x-content-type-options'), 'nosniff');

  // 3. Valid College Admin Sign-In -> retrieves cookie + CSRF token
  const loginRes = await fetch(`${baseUrl}/api/admin/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@horizon.edu', password: 'Horizon@2026' }),
  });
  assert.equal(loginRes.status, 200);
  const loginData = await loginRes.json();
  const cookie = loginRes.headers.get('set-cookie').split(';')[0];
  const csrfToken = loginData.csrfToken;
  assert.ok(csrfToken);

  // 4. CSRF check blocks admin mutations without x-csrf-token
  const noCsrfRes = await fetch(`${baseUrl}/api/admin/import-txt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie },
    body: JSON.stringify({ institutionId: 'INST-HORIZON', textContent: 'ADMISSION:\n- Arts' }),
  });
  assert.equal(noCsrfRes.status, 403);

  // 5. TXT Import with valid CSRF token adds sections & faculty
  const mapBefore = await (await fetch(`${baseUrl}/api/admin/map`, { headers: { Cookie: cookie } })).json();
  const initialVersion = mapBefore.institution.publishedVersion;

  const txtRes = await fetch(`${baseUrl}/api/admin/import-txt`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie, 'x-csrf-token': csrfToken },
    body: JSON.stringify({
      institutionId: 'INST-HORIZON',
      textContent: 'ADMISSION:\n- Arts Stream\n\nFACULTY:\n- Prof. K. Mehta | Arts | Admissions',
      publishNow: true,
    }),
  });
  assert.equal(txtRes.status, 200);
  const txtData = await txtRes.json();
  assert.equal(txtData.addedWorksCount, 1);
  assert.equal(txtData.addedFacultyCount, 1);

  // Restore clean seed map
  await fetch(`${baseUrl}/api/admin/map/publish`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookie, 'x-csrf-token': csrfToken },
    body: JSON.stringify({ institutionId: 'INST-HORIZON', map: HORIZON_MAP }),
  });
  db.prepare('UPDATE institutions SET published_version = ? WHERE id = ?').run(initialVersion, 'INST-HORIZON');
  db.prepare('DELETE FROM map_versions WHERE institution_id = ? AND version_number > ?').run('INST-HORIZON', initialVersion);

  // 6. Visitor Check-In with Faculty selection & Geo-Tagged Selfie -> enforces visitorToken
  const checkInRes = await fetch(`${baseUrl}/api/visitors`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      college: 'horizon',
      name: 'Test Visitor Meera',
      originFrom: 'Pune',
      phone: '+91 9876543210',
      workTitle: 'Admission — Commerce Stream',
      workId: 'work-adm-commerce',
      facultyName: 'Prof. R. Kulkarni (Commerce)',
      mapX: 500,
      mapY: 615,
      locationSource: 'simulator',
      selfieData: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/',
      selfieLat: 12.9701,
      selfieLng: 77.5946,
    }),
  });
  assert.equal(checkInRes.status, 201);
  const checkInData = await checkInRes.json();
  const visitorId = checkInData.visitor.id;
  const visitorToken = checkInData.visitorToken;
  assert.ok(visitorToken);
  assert.equal(checkInData.visitor.faculty_name, 'Prof. R. Kulkarni (Commerce)');

  // Accessing visitor endpoint without signed visitorToken must be rejected (401)
  const hijackAttempt = await fetch(`${baseUrl}/api/visitors/${visitorId}`);
  assert.equal(hijackAttempt.status, 401);

  // With valid visitorToken -> Backing work-only update succeeds
  const backingRes = await fetch(`${baseUrl}/api/visitors/${visitorId}/work`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-visitor-token': visitorToken },
    body: JSON.stringify({
      workTitle: 'Results — Science Stream',
      workId: 'work-res-science',
      facultyName: 'Dr. K. Iyer (Science)',
    }),
  });
  assert.equal(backingRes.status, 200);
  const backingData = await backingRes.json();
  assert.equal(backingData.visitor.works.length, 2);

  // Cleanup test record
  db.prepare('DELETE FROM visitors WHERE id = ?').run(visitorId);
});
