# NAV — Smart Campus Visitor Navigation System (IIT Bombay)
## Complete Technical Reference & Judges Q&A Guide

**Live Production URL:** https://nav-campus-navigation.vercel.app  
**Admin Portal URL:** https://nav-campus-navigation.vercel.app/admin/login  
**GitHub Repository:** https://github.com/user-9967/nav-campus-navigation  
**Runtime:** Node.js `24.x` (`engines.node: "24.x"`), Express `^5.3.0`, Node Built-in `node:sqlite`, `node:crypto`, `qrcode ^1.5.4`

---

## 1. System Architecture & Project Structure

NAV is a **visitor-focused, institution-owned campus navigation web application** built specifically for **Indian Institute of Technology Bombay (IIT Bombay)**. Student and legacy documentation routes (`/student`, `/docs`) are intentionally removed (`404` on Express; unserved in app).

```text
nav/
├── api/index.js                  # Vercel serverless adapter exporting Express app
├── server.js                     # Express API, security headers, cache policy, routing
├── vercel.json                   # Vercel function file includes & URL rewrites
├── package.json                  # Dependencies (express, qrcode) & test/start scripts
├── src/
│   ├── auth.js                   # scrypt password hashing, HMAC-SHA256 sessions, CSRF, rate limit
│   ├── db.js                     # SQLite schema (7 tables), WAL setup, seed/migrations, audit logs
│   ├── campus-data.js            # Shared Web Mercator GIS, geofence, Dijkstra router, office hours
│   └── seed-data.js              # IIT Bombay buildings, dead zones, road graph, works, faculty
├── public/
│   ├── index.html                # Visitor-only check-in, map, and backing interface
│   ├── app.js                    # GPS check, face-gated camera, work shutter, backing, offline queue
│   ├── face-detect.js            # Self-hosted live face detector (FaceDetector API + YCbCr fallback)
│   ├── map-engine.js             # Esri Web Mercator tile renderer, route chevrons, work-range snippet
│   ├── admin-login.html / .js    # Dedicated Admin sign-in portal
│   ├── admin.html / .js          # Admin dashboard, Techfest toggle, live radar, DB, QR, map editor
│   ├── styles.css                # Responsive UI, mobile work shutter, accessible switch controls
│   ├── sw.js                     # PWA Service Worker (app shell + Esri map tile caching)
│   └── manifest.webmanifest      # Web app manifest
└── tests/
    └── api.test.js               # Node test runner: GIS, routing, office hours, security & API tests
```

---

## 2. Storage Architecture (Database, Filesystem, Client & Offline Cache)

### 2.1 Backend Database (`src/db.js`)
* **Engine:** Built-in Node.js SQLite (`node:sqlite` -> `DatabaseSync`) with zero native compilation dependencies.
* **Pragmas Enabled:**
  * `PRAGMA journal_mode = WAL;` (Write-Ahead Logging for concurrent reads + writes).
  * `PRAGMA foreign_keys = ON;` (enforces cascading deletes on visitor works & institution records).
* **Database File Location:**
  * **Local Environment:** `d:\Nav\data\nav.db` (alongside `nav.db-wal` and `nav.db-shm`).
  * **Vercel Serverless (`process.env.VERCEL`):** `/tmp/nav-data/nav.db` — automatically initializes schema and seeds `INST-COLLEGE` (`IIT Bombay`) on container cold start.
  * *(Judge Note on Serverless Ephemerality: On Vercel's stateless lambdas, `/tmp` persists only across warm invocations of a lambda container. For multi-instance permanent cloud persistence across redeployments, the SQLite layer in `src/db.js` is structured as pure repository functions that map cleanly to PostgreSQL/PostGIS or managed LibSQL/Turso.)*

### 2.2 Complete Database Schema (7 Tables)

| Table | Primary Key | Key Columns | Purpose |
|---|---|---|---|
| `institutions` | `id` (`TEXT`, `'INST-COLLEGE'`) | `slug`, `name`, `short_name`, `origin_lat`, `origin_lng`, `boundary_polygon_json`, `dead_zones_json`, `published_version`, `draft_map_json`, `published_map_json`, `created_at` | Stores institution identity, geofence polygon, dead-zone definitions, draft map JSON, and live published map JSON. |
| `users` | `id` (`TEXT`) | `institution_id` (FK), `email` (UNIQUE), `name`, `role`, `password_hash`, `created_at` | Stores administrator accounts (`college_admin`) with salted `scrypt` password hashes. |
| `map_versions` | `id` (`INTEGER AUTO`) | `institution_id` (FK), `version_number`, `status`, `snapshot_json`, `published_by`, `created_at` | Maintains immutable version history of every published campus map snapshot. |
| `qr_codes` | `id` (`TEXT`) | `institution_id` (FK), `label`, `target_mode`, `target_node`, `created_at` | Stores gate/stand QR poster metadata mapped to graph starting nodes (e.g., `main_gate`). |
| `visitors` | `id` (`TEXT`, `VIS-XXXXXXXX`) | `institution_id` (FK), `name`, `origin_from`, `phone`, `current_work`, `current_building_id`, `status` (`active` \| `offline_zone` \| `exited` \| `expired`), `entry_time`, `entry_time_local`, `exit_time`, `exit_time_local`, `last_seen_time`, `last_lat`, `last_lng`, `last_map_x`, `last_map_y`, `inside_campus`, `location_source`, `selfie_data` (base64 JPEG Data URL), `selfie_lat`, `selfie_lng`, `selfie_captured_at`, `faculty_name`, `allow_outside_access` | Complete visitor log: personal details, geo-tagged gate photo, live campus status, IST entry/exit timestamps, and per-visitor outside-campus override flag. |
| `visit_works` | `id` (`INTEGER AUTO`) | `visitor_id` (FK), `institution_id`, `work_title`, `building_id`, `faculty_name`, `is_custom`, `started_at`, `started_at_local` | Tracks multi-stop "Backing" work history within a single campus visit (e.g., Admission -> Central Library -> Main Gate). |
| `audit_logs` | `id` (`INTEGER AUTO`) | `institution_id`, `user_email`, `user_role`, `action`, `details`, `created_at` | Chronological security & admin activity log (returns latest 60 entries in Admin UI). |

### 2.3 Client-Side & Offline Browser Storage

| Storage Layer | Keys / Cache Names | What Is Stored & Why |
|---|---|---|
| **`localStorage`** (`public/app.js`) | `nav_visitor_session_v4` | Active visitor record, `visitorToken`, current work, and computed route so reloads or temporary signal drops preserve the visitor's pass. |
| **`localStorage`** (`public/app.js`) | `nav_campus_map_cache_v4` | Cached published IIT Bombay map config, buildings, walkway graph, work list, and faculty list. |
| **`localStorage`** (`public/app.js`) | `nav_work_snippet_v4` | Pre-rendered `760px`-wide PNG Data URL showing only the visitor's route and work-range circle for zero-internet dead zones. |
| **`localStorage`** (`public/app.js`) | `nav_sync_queue_v4` | Offline retry queue storing exit/location updates recorded while disconnected, automatically flushed (`flushSyncQueue()`) when connectivity returns. |
| **Service Worker (`public/sw.js`)** | `nav-campus-v15` (App Shell) | Caches core frontend shell (`/`, `/index.html`, `/styles.css`, `/face-detect.js`, `/app.js`, `/map-engine.js`, `/shared/campus-data.js`, `/manifest.webmanifest`, `/assets/namaste.jpg`) using network-first + cache fallback. |
| **Service Worker (`public/sw.js`)** | `nav-iitb-tiles-v3` (Map Tiles) | Caches Esri World Street Map & World Topo Map tiles (`arcgisonline.com` / `basemaps.cartocdn.com`) using **cache-first + background refresh** for offline dead zones. |
| **Admin Bypass (`public/sw.js`)** | `/api/*`, `/admin*` | Always routed straight to network (`fetch(request)`), never cached by the Service Worker. |

---

## 3. Passwords, Authentication & Security Model (`src/auth.js`, `server.js`)

### 3.1 Seeded Administrator Account & Rotation
* **Initial Seeded Admin (`src/db.js`):**
  * **Email:** `admin@college.edu`
  * **Default Password:** `College@2026`
  * **Role:** `college_admin` (scoped to `INST-COLLEGE`)
* **Password Rotation (`POST /api/admin/change-password`):**
  * Requires active Admin session + CSRF token, verifies the `currentPassword` against stored `scrypt` hash, enforces minimum `8` characters on `newPassword`, re-hashes with a fresh random salt, and writes `PASSWORD_CHANGED` to `audit_logs`.

### 3.2 Cryptographic Password Hashing (`hashPassword`, `verifyPassword`)
* **Algorithm:** `crypto.scryptSync(password, salt, 64)` (memory-hard key derivation function resistant to GPU/ASIC cracking).
* **Salt:** Unique `16`-byte (`crypto.randomBytes(16).toString('hex')`) per user, stored as `<salt>:<64-byte-hex-key>`.
* **Verification:** Compares derived buffer against stored buffer using `crypto.timingSafeEqual(derived, keyBuf)` after checking equal byte length — prevents timing side-channel leaks.

### 3.3 Session Management & Signing Secret
* **Session Token (`nav_admin_session`):** Stateless HMAC-SHA256 signed token (`<base64urlPayload>.<base64urlHmacSig>`) containing:
  * `jti` (16-byte random token ID for sign-out revocation)
  * `csrfToken` (24-byte random secret bound strictly to this session)
  * `userId`, `email`, `name`, `role`, `institutionId`
  * `exp` (**8-hour TTL**, `8 * 60 * 60 * 1000` ms)
* **Cookie Flags:** `HttpOnly; Path=/; SameSite=Strict` (plus `; Secure` when `req.secure` or `x-forwarded-proto === 'https'`). `HttpOnly` blocks JavaScript (`document.cookie`) from reading the session token even if XSS were attempted; `SameSite=Strict` blocks cross-site cookie transmission.
* **Revocation on Sign-Out (`POST /api/admin/logout`):** Adds the session `jti` to the server-side `revokedSessions` Set and clears the cookie (`Max-Age=0`).
* **Signing Secret Resolution (`loadOrCreateSecret()`):**
  1. Uses `process.env.NAV_SESSION_SECRET` if configured.
  2. Locally, reads or creates `data/.session_secret` (`48` random bytes = `96` hex characters, file permissions `0o600`).
  3. On Vercel (`process.env.VERCEL`) without `NAV_SESSION_SECRET`, derives a deployment-scoped secret via `HMAC-SHA256` from `VERCEL_PROJECT_ID` / `VERCEL_GIT_REPO_ID` so concurrent serverless lambdas validate the same cookies.

### 3.4 CSRF Protection (`requireCsrf`)
* Every mutating Admin request (`POST`, `PUT`) must send `x-csrf-token` matching `req.adminUser.csrfToken` inside the signed `HttpOnly` cookie, verified via `crypto.timingSafeEqual`.
* In `public/admin.js`, `csrfToken` is kept strictly in closure memory (fetched from `/api/admin/me` on boot and never stored in `localStorage`). `adminFetch()` automatically handles `403` by refreshing `/api/admin/me` and retrying once.

### 3.5 Brute-Force Lockout & Rate Limiting
* Login attempts are tracked by `${req.ip}:${email}`.
* **Threshold:** `5` consecutive failed login attempts trigger a **15-minute lockout** (`15 * 60 * 1000` ms), returning HTTP `429` (`Too Many Attempts`) and writing a `LOGIN_LOCKOUT` audit event (`FAILED_LOGIN` for individual failures).
* Successful login clears the failure counter (`clearLoginFailures`).

### 3.6 Visitor Token Scoping (`signVisitorToken`, `verifyVisitorToken`)
* Upon check-in (`POST /api/visitors`), the server issues a 24-hour HMAC-signed `visitorToken` bound to `{ visitorId, institutionId, scope: 'visitor' }`.
* Endpoints `/api/visitors/:id`, `/api/visitors/:id/work`, `/api/visitors/:id/location`, and `/api/visitors/:id/exit` require `x-visitor-token` matching `:id`, preventing visitors from reading or tampering with another visitor's session.

### 3.7 HTTP Security Headers, Cache Control & CSV Sanitization (`server.js`)
* `app.disable('x-powered-by')` (hides Express fingerprint).
* `X-Frame-Options: DENY` and CSP `frame-ancestors 'none'` (blocks clickjacking).
* `X-Content-Type-Options: nosniff` (blocks MIME-type sniffing).
* `Referrer-Policy: no-referrer`.
* `Permissions-Policy: camera=(self), geolocation=(self), microphone=()` (restricts hardware permissions to same-origin only; microphone explicitly disabled).
* **Strict Content-Security-Policy (CSP):**
  * `default-src 'self'`
  * `script-src 'self'` (zero inline `<script>` tags, zero external JS CDNs)
  * `style-src 'self' 'unsafe-inline'`
  * `img-src 'self' https://*.basemaps.cartocdn.com https://server.arcgisonline.com data: blob:`
  * `connect-src 'self' https://*.basemaps.cartocdn.com https://server.arcgisonline.com`
  * `base-uri 'self'; form-action 'self'`
* **Cache Policy:** `Cache-Control: no-store` on `/admin`, `/admin/*`, and `/api/*`; `Cache-Control: no-cache` on `.html`, `.js`, and `.css` static files.
* **CSV Formula Injection Guard (`/api/admin/visitors/export/csv`):** Escapes quotes/newlines and prefixes a single quote (`'`) on any field starting with `=`, `+`, `-`, `@`, `\t`, or `\r` so exported spreadsheets cannot execute formulas in Excel/Sheets.

---

## 4. Core Functional & Engineering Features

### 4.1 Web Mercator GIS, IIT Bombay Mapping & Geofencing (`src/campus-data.js`, `src/seed-data.js`)
* **Projection:** Standard spherical Web Mercator (`worldPx` / `worldPxToLatLng`) at zoom level `16`, centered at **IIT Bombay (`19.1315° N, 72.9146° E`)** on a `1000×700` logical canvas (`1px ≈ 2.25 m` via `metersPerPixel()`).
* **Map Tiles:** Real **Esri World Street Map** (`World_Street_Map`) tiles with automatic fallback to **Esri World Topo Map** (`World_Topo_Map`) and an underlying vector grid fallback if completely offline. Admins can also upload a custom campus map image in the Map Editor.
* **Campus Geofence:** Rectangular Powai perimeter polygon (`19.1243°–19.1388° N`, `72.9055°–72.9228° E`) checked via ray-casting point-in-polygon (`isInsideCampus`).
* **Low-Signal Dead Zones:** Preconfigured circular dead zones (`dz-library` at Central Library Basement radius `56px`, `dz-lhc` at Lecture Hall Lower Wing radius `52px`).

### 4.2 Shortest-Path Routing & Work-Range Spotlight (`computeRoute`, `public/map-engine.js`)
* **Graph:** `14` road/walkway intersection nodes (Main Gate, Gate Junction, South Circle, KReSIT, LHC, Hospital, West Avenue, Convocation, Main Building, Central Corridor, Central Library, VMCC, Gulmohar, SAC) connected by `20` bidirectional edges weighted by Euclidean pixel distance.
* **Algorithm:** **Dijkstra's Shortest Path** (`computeRoute`) snaps the visitor's live coordinates to the nearest walkway node (`getNearestGraphNode`), computes the minimum-distance route to the destination building, and returns walking distance (`distanceMeters`) and ETA (`Math.max(1, Math.round(distanceMeters / 75))` min at ~75 m/min).
* **Work-Range Ring & Offline PNG Snippet:** Highlights the visitor's destination building and `workRangeRadius` (`95–105px`). `generateWorkSnippetImage()` exports a `760px`-wide PNG containing only the cropped route + work zone + visitor summary into `localStorage` (`nav_work_snippet_v4`) for dead-zone use.

### 4.3 Live Face-Detection Gated Camera (`public/face-detect.js`)
* Visitors cannot take a gate photo until `window.NAV_FACE_DETECT.detectFaceInVideo(videoEl)` returns `{ detected: true }` (polling every `180ms`), and the backend rejects `POST /api/visitors` with HTTP `400` unless `faceVerified === true`.
* **Two-Tier Offline Engine:**
  1. **Native Browser API:** Uses Chromium `window.FaceDetector({ fastMode: true, maxDetectedFaces: 2 })` when supported.
  2. **CSP-Safe Offline Fallback:** Automatically switches on unsupported browsers (`NotSupportedError` or missing API) to a `160×120` offscreen canvas analyzer checking:
     * Oval brightness (`meanY >= 40`) to reject covered/dark lenses,
     * Luminance standard deviation (`stdDev >= 12`) to reject blank walls,
     * YCbCr skin-tone coverage inside the central oval (`skinRatio >= 0.22` where `Y > 45`, `77 <= Cb <= 129`, `132 <= Cr <= 176`),
     * Upper-oval (eyes/brows) vs. mid-oval (nose/cheeks) contrast (`|midMean - upperMean| >= 1.5` when `stdDev < 18`).
* Captured photo (`480×360` JPEG @ `0.85` quality) is stamped with IST time & geo-tag and stored alongside `selfie_lat`, `selfie_lng`, and `selfie_captured_at`.

### 4.4 Office-Hours Expiry, Techfest Toggle & Backing Flow
* **Office Hours (`09:00–18:00` `Asia/Kolkata`, configurable by Admin):** `isSessionExpiredByOfficeHours()` expires any pass from a previous calendar day or past closing hours, returning HTTP `403` (`officeHoursExpired: true`) so visitors must re-fill check-in on their next visit.
* **Techfest / Event Gate Toggle (Outside Visitor Access):**
  * By default (`allowOutsideCampusMap: false`), visitors outside the IIT Bombay boundary are blocked at check-in (`403 outsideCampusBlocked: true`).
  * Admins can flip **Techfest / Outside Visitors** ON/OFF in 1 click from the **Admin header pill**, **Overview Event Toggle card**, or **College Settings & Hours** (`PUT /api/admin/settings`), or per-visitor in **Visitors & Photos** (`POST /api/admin/visitors/:id/outside-access`).
  * Waiting visitors on `/` poll `/api/campus` every `6s` and unlock automatically when Event Mode is turned ON.
* **Backing Flow & Auto Exit Logging:**
  * Clicking **Done Here — Pick Next Place** lets visitors choose another work (`POST /api/visitors/:id/work`) without re-entering identity or re-taking a selfie.
  * Stepping outside the campus boundary (when outside access is OFF) records `exit_time` / `exit_time_local` (`POST /api/visitors/:id/exit`, or offline queue) and locks the map.

---

## 5. REST API Reference

| Endpoint | Auth | Purpose |
|---|---|---|
| `GET /api/health` | Public | Health check used by visitor offline detector (`15s` heartbeat). |
| `GET /api/campus` | Public | Published map, buildings, graph, work options, faculty list, office hours status. |
| `GET /api/qr` | Public | Generates SVG & PNG Data URL QR code for a campus entry node. |
| `POST /api/visitors` | Public | Geofenced visitor check-in (requires live coords, JPEG selfie, and `faceVerified === true`). |
| `GET /api/visitors/:id` | Visitor Token | Validates active session & office hours expiry. |
| `POST /api/visitors/:id/work` | Visitor Token | Backing flow: appends next work to `visit_works` & returns updated Dijkstra route. |
| `POST /api/visitors/:id/location` | Visitor Token | Updates live coordinates, dead-zone status (`offline_zone`), or outside exit state. |
| `POST /api/visitors/:id/exit` | Visitor Token | Explicitly logs visitor exit time and closes map session. |
| `POST /api/admin/login` | Public (Rate-limited) | Authenticates Admin (`scrypt`), enforces 5-attempt lockout, issues `HttpOnly` cookie + `csrfToken`. |
| `POST /api/admin/logout` | Cookie | Revokes `jti` and clears session cookie. |
| `GET /api/admin/me` | Admin Cookie | Returns authenticated user info and fresh `csrfToken`. |
| `PUT /api/admin/settings` | Admin + CSRF | Updates college name, greeting, office hours, map center, or global `allowOutsideCampusMap`. |
| `POST /api/admin/change-password` | Admin + CSRF | Verifies current password (`scrypt`) and updates Admin password. |
| `GET /api/admin/map` | Admin Cookie | Returns draft map, published map, and version history. |
| `PUT /api/admin/map/draft` | Admin + CSRF | Saves unpublished campus map draft. |
| `POST /api/admin/map/publish` | Admin + CSRF | Publishes draft map as next version in `map_versions`. |
| `POST /api/admin/import-txt` | Admin + CSRF | Parses structured `.txt` sections & faculty entries and optionally publishes immediately. |
| `GET /api/admin/visitors` | Admin Cookie | Lists visitor records (searchable/filterable by status) and live KPI stats. |
| `POST /api/admin/visitors/:id/outside-access` | Admin + CSRF | Grants or revokes outside-campus map access for a single visitor. |
| `GET /api/admin/visitors/export/csv` | Admin Cookie | Exports formula-sanitized CSV of all visitors, works, selfies geo-tags, and entry/exit times. |
| `GET/POST /api/admin/qr-codes` | Admin (+ CSRF on POST) | Lists and creates custom gate QR posters. |
| `GET /api/admin/audit-logs` | Admin Cookie | Returns latest 60 security & administrative audit events. |

---

## 6. Judges Q&A — Technical & Security Preparation

### Q1. How is data stored, and why did you choose SQLite + `localStorage` + Service Worker?
**Answer:**  
We use a **hybrid edge-resilient storage model**:
1. **Server-Side (`node:sqlite` in WAL mode, 7 relational tables):** Stores institution map configurations, versioned snapshots (`map_versions`), salted `scrypt` admin credentials (`users`), visitor check-ins with geo-tagged photos (`visitors`), multi-stop work logs (`visit_works`), QR posters (`qr_codes`), and security audit trails (`audit_logs`). Using Node 24's built-in `node:sqlite` removes native C++ addon failures while supporting transactions and foreign keys. On Vercel serverless, it runs in `/tmp/nav-data/nav.db`; for persistent multi-region production scaling, the repository layer (`src/db.js`) cleanly swaps to PostgreSQL + PostGIS as specified in our architecture blueprint.
2. **Client-Side (`localStorage` + Service Worker):** Caches the campus JSON map, active pass (`nav_visitor_session_v4`), pre-rendered `760px` PNG work-range snippet (`nav_work_snippet_v4`), offline sync queue (`nav_sync_queue_v4`), and Esri map tiles (`nav-iitb-tiles-v3`) so dead zones never break navigation.

### Q2. How are Admin passwords stored and protected against brute-force or breaches?
**Answer:**  
Passwords are never stored in plaintext or fast hashes like MD5/SHA-256. Each password is hashed with a **unique 16-byte random salt** using Node's **`crypto.scryptSync`** (64-byte key, memory-hard KDF) and verified with **`crypto.timingSafeEqual`** to eliminate timing attacks. Login is protected by **rate limiting (5 failed attempts -> 15-minute `429` lockout per IP+email)** logged to `audit_logs`, and the Admin can rotate passwords anytime from the **Security & Logs** tab.

### Q3. How do you prevent CSRF, XSS, Session Hijacking, and Clickjacking?
**Answer:**  
* **Session Hijacking / XSS Cookie Theft:** Admin sessions use an **`HttpOnly; SameSite=Strict` (+ `Secure` over HTTPS)** cookie signed with **HMAC-SHA256** and an 8-hour expiry (`exp`) + `jti` revocation set on logout. JavaScript cannot read the cookie, and our strict **CSP (`script-src 'self'`)** blocks all inline scripts and unauthorized third-party scripts.
* **CSRF:** Every login mints a 24-byte random `csrfToken` sealed inside the signed session cookie. Every `POST`/`PUT` Admin API call enforces `x-csrf-token` equality via `crypto.timingSafeEqual`.
* **Clickjacking / MIME / Hardware Abuse:** Enforced via `X-Frame-Options: DENY`, CSP `frame-ancestors 'none'`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, and `Permissions-Policy: camera=(self), geolocation=(self), microphone=()`.
* **CSV Injection:** Exported visitor CSVs sanitize leading `=`, `+`, `-`, `@`, `\t`, `\r` characters so Excel cannot run injected formulas.

### Q4. How does the system prevent fake check-ins or outside visitors from exploiting the form, while still handling big events like Techfest?
**Answer:**  
1. **Triple Verification at Check-In (`POST /api/visitors`):** Requires (a) live browser geolocation inside IIT Bombay's Web Mercator geofence polygon (`isInsideCampus`), (b) a live camera frame verified by our **face-detection gate** (`faceVerified === true`), and (c) time-bound visitor session scoping (`visitorToken`). Outside GPS submissions are rejected server-side with HTTP `403` (`outsideCampusBlocked: true`) — not just hidden on the frontend.
2. **Privacy on Landing UI:** Raw decimal latitude/longitude are intentionally **not shown** on the visitor landing page UI (making it simple and non-technical for guests), while geo-tags are securely recorded server-side and in Admin audit/selfie views.
3. **One-Click Techfest / Event Mode Toggle:** During gate rush or Techfest when visitors queue outside campus, the Admin flips the **Techfest / Event Gate Toggle** in the header or Overview. It immediately updates `allowOutsideCampusMap`, and waiting visitors' screens poll `/api/campus` every `6s` to unlock automatically without refreshing. Admins can also grant outside access to an individual visitor.

### Q5. How does face detection work offline and under strict `script-src 'self'` CSP without external ML models?
**Answer:**  
`public/face-detect.js` is 100% self-hosted (0 external CDNs, cached offline by the Service Worker). It uses the browser's hardware-accelerated `window.FaceDetector` API when supported, and falls back seamlessly on browsers without it to a `160×120` offscreen canvas check combining oval luminance (`meanY >= 40`), feature variance (`stdDev >= 12`), YCbCr skin-tone density (`>= 22%`), and upper-to-mid oval contrast (eye/brow band vs. cheek band). The **Take Photo** button remains disabled (`btnCaptureSelfie.disabled = true`) until a face is actively locked in, and the server validates `faceVerified === true`.

### Q6. How do routing and offline dead-zone maps stay accurate with real IIT Bombay geography?
**Answer:**  
`src/campus-data.js` uses exact **Web Mercator (`EPSG:3857`) projection at zoom `16`** centered on IIT Bombay (`19.1315, 72.9146`). Both the Esri slippy map tiles and our `14`-node / `20`-edge campus walkway graph use identical `worldPx()` math, so route polylines align cleanly with actual campus roads (Main Gate, Infinite Corridor, LHC, KReSIT, Central Library, VMCC, Main Building). Routing uses **Dijkstra's Algorithm** scaled by `metersPerPixel(lat, 16)`. In no-internet zones (or pre-mapped basement dead zones), Service Worker cache serves cached tiles alongside a pre-rendered `760px` PNG work-range snippet stored in `localStorage`.

### Q7. Why do visitor passes expire after office hours (`09:00–18:00`)?
**Answer:**  
To enforce campus security across days and prevent stale QR links or old screenshots from remaining valid after closing hours. Both client (`checkAndEnforceOfficeHoursExpiry`) and server (`checkOfficeHoursForVisitor`) evaluate `entry_time` against configurable `officeStart` / `officeEnd` in `Asia/Kolkata`. Any post-closing or prior-day request returns HTTP `403 officeHoursExpired: true`, marks the pass `expired`, and requires a fresh gate check-in.

### Q8. How is the codebase tested?
**Answer:**  
`npm test` executes `tests/api.test.js` using Node's native test runner (`node:test` + `assert/strict`), verifying:
* Real IIT Bombay Web Mercator geofencing (`Main Gate` inside vs. outside Powai), Dijkstra routing distance, and office-hours expiry math (`09:00–18:00 IST`).
* Removal of `/student` and `/docs` (`404`), 5-attempt Admin brute-force lockout (`429`), authenticated CSRF-protected settings & Techfest outside-access toggling (`true` -> `false`), rejection of outside-campus check-in (`403`) and missing GPS/face check-in (`400`), per-visitor outside-access restoration, and post-office-hours session lockout (`403`).
