require('dotenv').config();

const assert = require('assert');
const http = require('http');
const express = require('express');
const jwt = require('jsonwebtoken');
const mongoose = require('mongoose');

const { app } = require('../index');
const User = require('../models/User');
const { protect, authorizeRoles } = require('../middleware/authMiddleware');
const errorHandler = require('../middleware/errorMiddleware');
const { createInitialAdmin } = require('./createAdmin');
const { getAuthConfig } = require('./authConfig');
const { createRateLimiter } = require('../middleware/rateLimitMiddleware');

const TEST_MONGO_URI = 'mongodb://127.0.0.1:27017/ar_treasure_hunt_test';

const extractCookieMap = (setCookieHeaders = []) => {
  const map = {};
  for (const header of setCookieHeaders) {
    const [pair] = header.split(';');
    const idx = pair.indexOf('=');
    if (idx > 0) {
      map[pair.slice(0, idx).trim()] = pair.slice(idx + 1).trim();
    }
  }
  return map;
};

const requestJson = async (baseUrl, path, { method = 'GET', body, headers = {} } = {}) => {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const text = await res.text();
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  const setCookies =
    typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];

  return { status: res.status, json, setCookies };
};

const startServerOnEphemeralPort = (expressApp) =>
  new Promise((resolve) => {
    const srv = http.createServer(expressApp);
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      resolve({ server: srv, baseUrl: `http://127.0.0.1:${port}` });
    });
  });

const closeServer = (srv) =>
  new Promise((resolve) => {
    srv.close(() => resolve());
  });

const run = async () => {
  console.log('--- Phase 3: Authentication & Authorization Verification ---');

  await mongoose.connect(TEST_MONGO_URI, { serverSelectionTimeoutMS: 5000 });
  assert.strictEqual(mongoose.connection.name, 'ar_treasure_hunt_test');
  await mongoose.connection.dropDatabase();
  await User.syncIndexes();

  const { cookieName, csrfCookieName, jwtSecret, jwtIssuer } = getAuthConfig();

  // Start main app on ephemeral port
  const mainSrv = await startServerOnEphemeralPort(app);

  // Start minimal RBAC test app using the exact protect & authorizeRoles middleware
  const rbacApp = express();
  rbacApp.get('/rbac/admin', protect, authorizeRoles('ADMIN'), (req, res) =>
    res.json({ success: true, role: req.user.role })
  );
  rbacApp.get('/rbac/player', protect, authorizeRoles('PLAYER'), (req, res) =>
    res.json({ success: true, role: req.user.role })
  );
  rbacApp.use(errorHandler);
  const rbacSrv = await startServerOnEphemeralPort(rbacApp);

  try {
    // 0. Health check still works
    const healthRes = await requestJson(mainSrv.baseUrl, '/api/health');
    assert.strictEqual(healthRes.status, 200);
    assert.strictEqual(healthRes.json.server, 'ok');
    assert.strictEqual(healthRes.json.database.connected, true);
    console.log('[PASS] 0. Existing /api/health endpoint works.');

    // 1 & 5. Player registration succeeds & role escalation is blocked
    const regRes = await requestJson(mainSrv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Alice Player',
        email: '  Alice.Player@Example.COM ',
        password: 'Password123',
        role: 'ADMIN',
      },
    });
    assert.strictEqual(regRes.status, 201);
    assert.strictEqual(regRes.json.user.email, 'alice.player@example.com');
    assert.strictEqual(regRes.json.user.role, 'PLAYER');
    assert.strictEqual(regRes.json.user.password, undefined);
    assert.strictEqual(regRes.json.user.passwordHash, undefined);
    console.log('[PASS] 1,4,5. Player registration succeeds, forces PLAYER role, omits password.');

    // 2. Duplicate registration rejected
    const dupRes = await requestJson(mainSrv.baseUrl, '/api/auth/register', {
      method: 'POST',
      body: {
        name: 'Alice Duplicate',
        email: 'alice.player@example.com',
        password: 'Password123',
      },
    });
    assert.strictEqual(dupRes.status, 409);
    console.log('[PASS] 2. Duplicate registration rejected (409).');

    // 3. Password is stored as bcrypt hash
    const dbPlayer = await User.findById(regRes.json.user.id).select('+passwordHash');
    assert.ok(dbPlayer.passwordHash.startsWith('$2'));
    assert.notStrictEqual(dbPlayer.passwordHash, 'Password123');
    console.log('[PASS] 3. Password stored as bcrypt hash.');

    // 7 & 8. Invalid password & unknown email rejected with generic 401
    const badPwRes = await requestJson(mainSrv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'alice.player@example.com', password: 'WrongPassword1' },
    });
    assert.strictEqual(badPwRes.status, 401);

    const unknownEmailRes = await requestJson(mainSrv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'nobody@example.com', password: 'Password123' },
    });
    assert.strictEqual(unknownEmailRes.status, 401);
    assert.strictEqual(badPwRes.json.message, unknownEmailRes.json.message);
    console.log('[PASS] 7,8. Invalid password & unknown email rejected with generic 401.');

    // 6. Valid login succeeds and sets HTTP-only auth cookie + CSRF cookie
    const loginRes = await requestJson(mainSrv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'alice.player@example.com', password: 'Password123' },
    });
    assert.strictEqual(loginRes.status, 200);
    const cookies = extractCookieMap(loginRes.setCookies);
    assert.ok(cookies[cookieName], 'Auth cookie not set');
    assert.ok(cookies[csrfCookieName], 'CSRF cookie not set');
    const authCookieHeader = `${cookieName}=${cookies[cookieName]}; ${csrfCookieName}=${cookies[csrfCookieName]}`;
    console.log('[PASS] 6. Valid login succeeds and sets auth & CSRF cookies.');

    // 9 & 16. Valid JWT authenticates & profile returns safe user info
    const profileRes = await requestJson(mainSrv.baseUrl, '/api/auth/profile', {
      headers: { Cookie: authCookieHeader },
    });
    assert.strictEqual(profileRes.status, 200);
    assert.strictEqual(profileRes.json.user.id, regRes.json.user.id);
    assert.strictEqual(profileRes.json.user.role, 'PLAYER');
    assert.strictEqual(profileRes.json.user.passwordHash, undefined);
    console.log('[PASS] 9,16. Valid JWT authenticates and profile returns safe user.');

    // 10, 11, 12. Missing, invalid, and expired tokens return 401
    const missingTokenRes = await requestJson(mainSrv.baseUrl, '/api/auth/profile');
    assert.strictEqual(missingTokenRes.status, 401);

    const invalidTokenRes = await requestJson(mainSrv.baseUrl, '/api/auth/profile', {
      headers: { Cookie: `${cookieName}=not.a.valid.jwt` },
    });
    assert.strictEqual(invalidTokenRes.status, 401);

    const expiredToken = jwt.sign(
      { sub: regRes.json.user.id, role: 'PLAYER' },
      jwtSecret,
      { expiresIn: -10, issuer: jwtIssuer }
    );
    const expiredTokenRes = await requestJson(mainSrv.baseUrl, '/api/auth/profile', {
      headers: { Cookie: `${cookieName}=${expiredToken}` },
    });
    assert.strictEqual(expiredTokenRes.status, 401);
    console.log('[PASS] 10,11,12. Missing, invalid, and expired tokens return 401.');

    // 18. Admin creation & duplicate admin rejection
    const admin = await createInitialAdmin({
      name: 'Chief Admin',
      email: 'admin@example.com',
      password: 'AdminPassword123',
    });
    assert.strictEqual(admin.role, 'ADMIN');

    let dupAdminRejected = false;
    try {
      await createInitialAdmin({
        name: 'Second Admin',
        email: 'admin2@example.com',
        password: 'AdminPassword123',
      });
    } catch {
      dupAdminRejected = true;
    }
    assert.strictEqual(dupAdminRejected, true);
    console.log('[PASS] 18. Initial admin creation works & duplicate admin is rejected.');

    // Login as admin
    const adminLoginRes = await requestJson(mainSrv.baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@example.com', password: 'AdminPassword123' },
    });
    assert.strictEqual(adminLoginRes.status, 200);
    const adminCookies = extractCookieMap(adminLoginRes.setCookies);
    const adminCookieHeader = `${cookieName}=${adminCookies[cookieName]}`;

    // 13, 14, 15. RBAC checks
    const adminOnAdminRoute = await requestJson(rbacSrv.baseUrl, '/rbac/admin', {
      headers: { Cookie: adminCookieHeader },
    });
    assert.strictEqual(adminOnAdminRoute.status, 200);

    const playerOnAdminRoute = await requestJson(rbacSrv.baseUrl, '/rbac/admin', {
      headers: { Cookie: authCookieHeader },
    });
    assert.strictEqual(playerOnAdminRoute.status, 403);

    const playerOnPlayerRoute = await requestJson(rbacSrv.baseUrl, '/rbac/player', {
      headers: { Cookie: authCookieHeader },
    });
    assert.strictEqual(playerOnPlayerRoute.status, 200);
    console.log('[PASS] 13,14,15. RBAC: ADMIN->ADMIN (200), PLAYER->ADMIN (403), PLAYER->PLAYER (200).');

    // 17. CSRF check on logout & cookie clearing
    const logoutNoCsrf = await requestJson(mainSrv.baseUrl, '/api/auth/logout', {
      method: 'POST',
      headers: { Cookie: authCookieHeader },
    });
    assert.strictEqual(logoutNoCsrf.status, 403);

    const logoutRes = await requestJson(mainSrv.baseUrl, '/api/auth/logout', {
      method: 'POST',
      headers: {
        Cookie: authCookieHeader,
        'X-CSRF-Token': cookies[csrfCookieName],
      },
    });
    assert.strictEqual(logoutRes.status, 200);
    const clearedCookies = extractCookieMap(logoutRes.setCookies);
    assert.strictEqual(clearedCookies[cookieName], '');
    console.log('[PASS] 17. Logout enforces CSRF and clears auth cookie.');

    // --- Stage 11.8 Security Remediation Regression Tests ---
    // A. JWT algorithm restrictions (HS256 allowed, HS384 / alg:none / invalid sig rejected)
    const hs384Token = jwt.sign(
      { sub: regRes.json.user.id, role: 'PLAYER' },
      jwtSecret,
      { algorithm: 'HS384', issuer: jwtIssuer, expiresIn: '5m' }
    );
    const hs384Res = await requestJson(mainSrv.baseUrl, '/api/auth/profile', {
      headers: { Authorization: `Bearer ${hs384Token}` },
    });
    assert.strictEqual(hs384Res.status, 401);

    const noneHdr = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const nonePay = Buffer.from(JSON.stringify({ sub: regRes.json.user.id, role: 'PLAYER', iss: jwtIssuer })).toString('base64url');
    const noneRes = await requestJson(mainSrv.baseUrl, '/api/auth/profile', {
      headers: { Authorization: `Bearer ${noneHdr}.${nonePay}.` },
    });
    assert.strictEqual(noneRes.status, 401);

    // B. CORS status (approved origin 200, unapproved origin 403, missing origin 200)
    const corsOk = await fetch(`${mainSrv.baseUrl}/api/health`, {
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.strictEqual(corsOk.status, 200);
    assert.strictEqual(corsOk.headers.get('access-control-allow-origin'), 'http://localhost:5173');

    const corsBad = await fetch(`${mainSrv.baseUrl}/api/health`, {
      headers: { Origin: 'https://unapproved.example.com' },
    });
    assert.strictEqual(corsBad.status, 403);

    // C. HTTP Security Headers & X-Powered-By removal
    assert.strictEqual(corsOk.headers.get('x-content-type-options'), 'nosniff');
    assert.strictEqual(corsOk.headers.get('x-frame-options'), 'DENY');
    assert.strictEqual(corsOk.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
    assert.ok(corsOk.headers.get('permissions-policy')?.includes('camera=(self)'));
    assert.ok(corsOk.headers.get('content-security-policy')?.includes("worker-src 'self' blob:"));
    assert.strictEqual(corsOk.headers.get('x-powered-by'), null);

    // D. CSRF timing-safe edge cases (empty, unequal length, invalid same-length)
    for (const badToken of ['', 'short', 'x'.repeat(cookies[csrfCookieName].length)]) {
      const badCsrfRes = await requestJson(mainSrv.baseUrl, '/api/auth/logout', {
        method: 'POST',
        headers: { Cookie: authCookieHeader, 'X-CSRF-Token': badToken },
      });
      assert.strictEqual(badCsrfRes.status, 403);
    }

    // E. Bounded & expiring rate limiter behavior
    const testLimiter = createRateLimiter({ windowMs: 80, max: 2, maxKeys: 3 });
    const fakeRes = () => ({
      headers: {},
      statusCode: 200,
      setHeader(k, v) { this.headers[k] = v; },
      status(c) { this.statusCode = c; return this; },
      json(b) { this.body = b; return this; },
    });
    for (const ip of ['10.0.0.1', '10.0.0.2', '10.0.0.3', '10.0.0.4', undefined]) {
      let called = false;
      testLimiter({ ip, socket: {} }, fakeRes(), () => { called = true; });
      assert.strictEqual(called, true);
    }
    assert.ok(testLimiter._getStoreSize() <= 3, 'Rate limiter must bound stored keys to maxKeys');
    await new Promise((r) => setTimeout(r, 110));
    testLimiter._sweepExpired();
    assert.strictEqual(testLimiter._getStoreSize(), 0, 'Expired rate limiter entries must be swept');

    console.log('[PASS] 19. Stage 11.8 security controls (JWT HS256, CORS 403, security headers, CSRF edge cases, bounded rate limiter) verified.');

    console.log('--- All Phase 3 authentication tests passed! ---');
  } finally {
    await closeServer(mainSrv.server);
    await closeServer(rbacSrv.server);
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
  }
};

run().catch(async (err) => {
  console.error('Auth verification failed:', err);
  if (mongoose.connection.readyState === 1) {
    await mongoose.connection.dropDatabase().catch(() => {});
    await mongoose.disconnect().catch(() => {});
  }
  process.exit(1);
});
