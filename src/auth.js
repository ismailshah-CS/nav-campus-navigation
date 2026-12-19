const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DATA_DIR = process.env.VERCEL ? '/tmp/nav-data' : path.join(__dirname, '..', 'data');
if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

const SECRET_FILE = path.join(DATA_DIR, '.session_secret');
function loadOrCreateSecret() {
  if (process.env.NAV_SESSION_SECRET) return process.env.NAV_SESSION_SECRET;
  if (fs.existsSync(SECRET_FILE)) {
    const val = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (val.length >= 32) return val;
  }
  // If running on Vercel without an explicit NAV_SESSION_SECRET env var, derive a stable
  // deployment-scoped secret so concurrent serverless containers verify the same cookies.
  if (process.env.VERCEL) {
    const seed = process.env.VERCEL_PROJECT_ID || process.env.VERCEL_GIT_REPO_ID || 'nav-iitb-vercel-seed';
    return crypto.createHmac('sha256', 'nav-campus-deployment-key').update(seed).digest('hex');
  }
  const generated = crypto.randomBytes(48).toString('hex');
  fs.writeFileSync(SECRET_FILE, generated, { mode: 0o600 });
  return generated;
}

const SESSION_SECRET = loadOrCreateSecret();
const COOKIE_NAME = 'nav_admin_session';

// Revoked session IDs (on sign-out) & brute-force login tracker
const revokedSessions = new Set();
const loginAttempts = new Map();
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_MS = 15 * 60 * 1000;
const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  const [salt, keyHex] = String(storedHash || '').split(':');
  if (!salt || !keyHex) return false;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

function checkLoginRateLimit(key) {
  const rec = loginAttempts.get(key);
  if (!rec) return { allowed: true };
  if (rec.lockedUntil && Date.now() < rec.lockedUntil) {
    const mins = Math.ceil((rec.lockedUntil - Date.now()) / 60000);
    return { allowed: false, minutesRemaining: mins };
  }
  if (rec.lockedUntil && Date.now() >= rec.lockedUntil) {
    loginAttempts.delete(key);
  }
  return { allowed: true };
}

function recordLoginFailure(key) {
  const rec = loginAttempts.get(key) || { count: 0, lockedUntil: 0 };
  rec.count += 1;
  if (rec.count >= MAX_FAILED_ATTEMPTS) {
    rec.lockedUntil = Date.now() + LOCKOUT_MS;
  }
  loginAttempts.set(key, rec);
  return rec;
}

function clearLoginFailures(key) {
  loginAttempts.delete(key);
}

function signToken(payload) {
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  return `${data}.${sig}`;
}

function verifyToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [data, sig] = parts;
  const expected = crypto.createHmac('sha256', SESSION_SECRET).update(data).digest('base64url');
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (parsed.exp && Date.now() > parsed.exp) return null;
    return parsed;
  } catch {
    return null;
  }
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const pair of header.split(';')) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const k = pair.slice(0, idx).trim();
    const v = pair.slice(idx + 1).trim();
    out[k] = decodeURIComponent(v);
  }
  return out;
}

// Stateless HMAC verification across serverless instances + revocation check on sign-out
function getSessionFromReq(req) {
  const cookies = parseCookies(req);
  const token = cookies[COOKIE_NAME];
  const parsed = verifyToken(token);
  if (!parsed || !parsed.jti) return null;
  if (revokedSessions.has(parsed.jti)) return null;
  if (parsed.role !== 'platform_admin' && parsed.role !== 'college_admin') return null;
  return parsed;
}

function isHttpsReq(req) {
  if (!req) return false;
  return Boolean(req.secure || req.get?.('x-forwarded-proto') === 'https');
}

function setSessionCookie(res, user, req) {
  const jti = crypto.randomBytes(16).toString('hex');
  const csrfToken = crypto.randomBytes(24).toString('hex');
  const exp = Date.now() + SESSION_TTL_MS;

  const token = signToken({
    jti,
    csrfToken,
    userId: user.id,
    email: user.email,
    name: user.name,
    role: user.role,
    institutionId: user.institution_id,
    exp,
  });

  const secureFlag = isHttpsReq(req) ? '; Secure' : '';
  res.setHeader(
    'Set-Cookie',
    `${COOKIE_NAME}=${encodeURIComponent(token)}; HttpOnly; Path=/; SameSite=Strict${secureFlag}; Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`
  );
  return { csrfToken };
}

function clearSessionCookie(req, res) {
  const session = getSessionFromReq(req);
  if (session && session.jti) {
    revokedSessions.add(session.jti);
  }
  const secureFlag = isHttpsReq(req) ? '; Secure' : '';
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; Path=/; SameSite=Strict${secureFlag}; Max-Age=0`);
}

function requireAdmin(req, res, next) {
  const session = getSessionFromReq(req);
  if (!session || (session.role !== 'platform_admin' && session.role !== 'college_admin')) {
    return res.status(401).json({ error: 'Please sign in to access the Admin Dashboard.' });
  }
  req.adminUser = session;
  next();
}

function requireCsrf(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const headerToken = req.get('x-csrf-token') || '';
  if (!req.adminUser || !req.adminUser.csrfToken) {
    return res.status(403).json({ error: 'Missing security session token.' });
  }
  const a = Buffer.from(headerToken);
  const b = Buffer.from(req.adminUser.csrfToken);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return res.status(403).json({ error: 'Invalid CSRF security token. Please refresh and sign in again.' });
  }
  next();
}

function requirePlatformAdmin(req, res, next) {
  requireAdmin(req, res, () => {
    if (req.adminUser.role !== 'platform_admin') {
      return res.status(403).json({ error: 'Platform Administrator role required for this action.' });
    }
    next();
  });
}

function resolveScopedInstitutionId(req, requestedId) {
  if (req.adminUser.role === 'platform_admin') {
    return requestedId || req.adminUser.institutionId;
  }
  if (requestedId && requestedId !== req.adminUser.institutionId) {
    return null;
  }
  return req.adminUser.institutionId;
}

function signVisitorToken(visitorId, institutionId) {
  return signToken({ visitorId, institutionId, scope: 'visitor', exp: Date.now() + 24 * 60 * 60 * 1000 });
}

function verifyVisitorToken(token, expectedVisitorId) {
  const parsed = verifyToken(token);
  if (!parsed || parsed.scope !== 'visitor') return null;
  if (expectedVisitorId && parsed.visitorId !== expectedVisitorId) return null;
  return parsed;
}

function resetRateLimitsForTests() {
  loginAttempts.clear();
}

module.exports = {
  hashPassword,
  verifyPassword,
  checkLoginRateLimit,
  recordLoginFailure,
  clearLoginFailures,
  getSessionFromReq,
  setSessionCookie,
  clearSessionCookie,
  requireAdmin,
  requireCsrf,
  requirePlatformAdmin,
  resolveScopedInstitutionId,
  signVisitorToken,
  verifyVisitorToken,
  resetRateLimitsForTests,
};
