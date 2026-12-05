# Authentication & User Management

This document describes the Phase 3 authentication architecture for **AR Treasure Hunt**.

## 1. Authentication Flow

1. **Registration / Login** issues a signed JWT (`sub = user._id`, `role = user.role`, `iss = JWT_ISSUER`, `exp = JWT_EXPIRES_IN`).
2. The JWT is stored in an **HTTP-only cookie** (`COOKIE_NAME`, default `ar_hunt_token`) so client-side JavaScript cannot read it.
3. A companion **CSRF token cookie** (`ar_hunt_csrf`, `httpOnly: false`) is issued alongside the auth cookie.
4. On subsequent requests, `protect` verifies the JWT signature and `issuer`, looks up the user in MongoDB, verifies `status === 'ACTIVE'`, and attaches a sanitized user object to `req.user`.
5. On state-changing cookie-authenticated requests (`POST`, `PUT`, `PATCH`, `DELETE`), `verifyCsrf` checks that `Origin` (when present) matches `CLIENT_URL` and that the `X-CSRF-Token` header matches the `ar_hunt_csrf` cookie.

## 2. Player Registration

- **Endpoint:** `POST /api/auth/register`
- **Body:** `{ name, email, password }`
- **Rules:**
  - `name`: 2–100 characters (trimmed).
  - `email`: normalized (`trim().toLowerCase()`), format validated, unique (`409` on duplicate).
  - `password`: 8–128 characters, must contain uppercase, lowercase, and a number.
  - `role` is **always** forced to `PLAYER`; any client-supplied `role` or `passwordHash` is ignored.
  - Password is hashed with `bcryptjs` (`BCRYPT_SALT_ROUNDS`, default `12`).

## 3. Initial Administrator Creation

Public admin registration does **not** exist. Create the initial admin via the CLI utility:

```bash
cd server
npm run create-admin
```

- Reads `ADMIN_NAME`, `ADMIN_EMAIL`, and `ADMIN_PASSWORD` from environment variables (or prompts interactively in a TTY).
- Refuses to run if credentials are missing or invalid.
- Blocks duplicate administrator accounts (`role: 'ADMIN'`) and duplicate emails.

## 4. JWT & Cookie Configuration

- **JWT Signing & Verification:** `jsonwebtoken` with `JWT_SECRET` (minimum 16 characters), `expiresIn: JWT_EXPIRES_IN`, and `issuer: JWT_ISSUER`.
- **Auth Cookie (`ar_hunt_token`):** `httpOnly: true`, `sameSite: COOKIE_SAME_SITE` (`lax` default), `secure: COOKIE_SECURE` (`true` in production), `path: '/'`.
- **Logout Limitation:** `POST /api/auth/logout` clears both `ar_hunt_token` and `ar_hunt_csrf` cookies using matching options. Clearing a cookie removes it from the browser, **but does not cryptographically revoke a previously copied JWT** before its `exp` timestamp (stateless JWT limitation; a token denylist/session store can be added in a future hardening phase if immediate revocation is required).

## 5. Role-Based Authorization

`server/middleware/authMiddleware.js` exports:
- `protect`: Verifies authentication and attaches `req.user` (`401` on missing, invalid, or expired token).
- `authorizeRoles(...roles)`: Checks `req.user.role` against allowed roles (`403` on insufficient permissions).

## 6. Available Endpoints

| Method | Path | Auth | Middleware | Description |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | `authRateLimiter` | Register a `PLAYER` account & set auth cookies |
| `POST` | `/api/auth/login` | Public | `authRateLimiter` | Authenticate user & set auth cookies |
| `POST` | `/api/auth/logout` | Authenticated | `protect`, `verifyCsrf` | Clear auth and CSRF cookies |
| `GET` | `/api/auth/profile` | Authenticated | `protect` | Return current user's safe profile |

## 7. Environment Variables

See `server/.env.example`:
- `PORT`, `MONGO_URI`, `CLIENT_URL`
- `JWT_SECRET`, `JWT_EXPIRES_IN`, `JWT_ISSUER`
- `COOKIE_NAME`, `COOKIE_SECURE`, `COOKIE_SAME_SITE`
- `BCRYPT_SALT_ROUNDS`

## 8. Running Verification Tests

```bash
cd server
node utils/verifyAuth.js
node utils/verifyModels.js
node utils/verifyDbIntegration.js
```
