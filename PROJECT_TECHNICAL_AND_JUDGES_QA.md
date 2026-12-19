# NAV — Smart Campus Visitor Navigation System (IIT Bombay)
## Simple Guide: Database, Algorithms, Security & Judges Q&A (Basic Language)

**Live Website:** https://nav-campus-navigation.vercel.app  
**Admin Login Page:** https://nav-campus-navigation.vercel.app/admin/login  
**GitHub Code:** https://github.com/user-9967/nav-campus-navigation  
**Built With:** Node.js `24.x`, Express `^5.3.0`, SQLite 3 (`node:sqlite`), built-in `crypto` & `zlib`, `qrcode`, HTML/CSS/JavaScript, Service Worker, and Esri Campus Map Tiles.

---

## 1. What Is This Project? (In Simple Words)

Think of **NAV** like a smart digital security register + personal campus map for **IIT Bombay**:
1. **Why Google Maps is not enough:** Public map apps show big roads, not small college counters (like which counter handles Science Admissions vs. Commerce Results, or which teacher to meet). They also cannot stop outside strangers from opening internal campus info, and they stop working properly inside basements with no signal.
2. **Two Separate Pages:**
   * **Visitor Page (`/`):** Very simple for guests. It checks that the visitor is near/inside IIT Bombay, asks for a quick live face photo, lets them type or pick their work, draws the shortest walking line on the map, saves a map photo for no-internet areas, and records when they leave.
   * **Admin Page (`/admin`):** Only for college staff. Staff can see who is inside right now, view gate photos, turn ON **Event / Techfest Mode** when crowds are waiting outside the gate, print QR posters, edit the map, and download the visitor list. *(Old `/student` and `/docs` pages are turned off and return `404`.)*

---

## 2. Which Database Did We Use? (Simple Explanation + Theory)

### 2.1 The Main Server Database: **SQLite 3** (`src/db.js`)
We used **SQLite 3** (using Node.js `24.x`'s built-in `node:sqlite` database engine).

* **What is SQLite in simple words?**
  Instead of installing a separate heavy database server, SQLite saves the entire database in **one clean file** right inside the project (`data/nav.db` on your computer, or `/tmp/nav-data/nav.db` on Vercel cloud).
* **Why did we choose SQLite?**
  1. **Fast and Lightweight:** Because it lives in the same app folder, reading campus maps and saving visitor forms takes less than `1 millisecond`.
  2. **Safe Transactions (ACID):** Even if the power goes out while someone submits the form, SQLite never saves half-broken data.
  3. **Write-Ahead Logging (`WAL` mode):** Normally, when one person writes to a file, everyone else has to wait. With `WAL` mode (`nav.db-wal` and `nav.db-shm`), visitors can check in at the gate **at the exact same time** the Admin watches the live dashboard—nobody blocks anybody!
  4. **Linked Tables (`foreign_keys = ON`):** Tables stay connected cleanly—for example, if a visitor is deleted, their work history automatically cleans up too (`ON DELETE CASCADE`).
  5. **Safe Against Database Hacking (`Prepared Statements`):** Every query puts user text into `?` placeholders (`db.prepare(...).run(...)`), so attackers cannot type fake SQL commands into the name or search box (no SQL injection).
  6. **Easy to Upgrade Later:** All database code is kept in one file (`src/db.js`), so later the college can easily switch to a big cloud database like **PostgreSQL + PostGIS** without changing the visitor or admin screens.

### 2.2 The 7 Tables Inside Our SQLite Database

| Table Name | What It Saves (In Simple Words) |
|---|---|
| `institutions` | College name (`IIT Bombay`), office hours (`09:00–18:00`), campus boundary shape, low-signal zones, and the campus map data (both draft and live). |
| `users` | Admin email and scrambled password (`admin@college.edu` / `College@2026` by default). |
| `map_versions` | Old saved copies of the map whenever the Admin publishes a new update. |
| `qr_codes` | Saved QR code posters for different gates (like Main Gate). |
| `visitors` | Every visitor's name, city, phone number, live photo, photo location, entry time, exit time, and whether they are inside or outside. |
| `visit_works` | Every stop a visitor makes during one visit (for example: first *Admission*, then *Library*, then *Main Gate*). |
| `audit_logs` | Automatic diary of important actions (admin login, wrong password lockouts, settings changes). |

### 2.3 Storage on the Visitor's Phone (For Offline / No-Internet Areas)
Even if mobile internet stops working inside a building basement, the phone remembers everything using two browser storages:
1. **`localStorage` (Phone Memory):**
   * `nav_visitor_session_v4`: Keeps the visitor's active pass so refreshing the page doesn't lose it.
   * `nav_campus_map_cache_v4`: Saves the campus map layout and building list.
   * `nav_work_snippet_v4`: Saves a cropped **`760px` PNG map picture** showing only the visitor's path and destination area.
   * `nav_sync_queue_v4`: If internet drops when the visitor leaves campus, it saves the exit time on the phone and sends it to the server as soon as internet comes back.
2. **Service Worker Cache (`public/sw.js`):**
   * `nav-campus-v17`: Saves the website screens so the app opens even offline.
   * `nav-iitb-tiles-v3`: Saves the Esri street map tiles the visitor already viewed so the map background stays visible with no internet.
   * *(Note: Admin pages and API data `/api/*` are never cached offline so they always stay fresh.)*

---

## 3. Algorithms Used (Explained Simply)

### 3.1 Shortest Walking Route Finder — **Dijkstra's Algorithm** (`computeRoute` in `src/campus-data.js`)
* **What it does:** Finds the shortest walking path from where the visitor is standing to their chosen office/building.
* **How it works simply:**
  1. Think of IIT Bombay's footpaths as a connect-the-dots map with **`14` main corners (nodes)** and **`20` footpaths (edges)**.
  2. Each footpath has a weight equal to its straight-line length (`√((x₁ - x₂)² + (y₁ - y₂)²)`).
  3. The algorithm finds the corner closest to the visitor, checks every connected path step by step, always picking the shortest path so far until it reaches the destination building.
  4. Finally, it converts map pixels into real **meters** and estimates **walking minutes** (`distance / 75 meters per min`).
* **Why Dijkstra?** Because it always finds the true shortest path in under `0.1 ms` and stays accurate even if the Admin adds or moves buildings.

### 3.2 Real Map Alignment — **Web Mercator Projection** (`EPSG:3857` at Zoom `16`)
* **What it does:** Matches real phone GPS (`latitude`, `longitude`) accurately onto flat **Esri World Street Map** tiles.
* **How it works simply:** The Earth is round, but phone screens are flat. Web Mercator math stretches coordinates onto a flat grid (`worldPx`) centered on IIT Bombay (`19.1315° N, 72.9146° E`), where `1 pixel ≈ 2.25 meters`. That is why the blue walking line sits directly on real campus roads.

### 3.3 Inside vs. Outside Campus Check — **Ray-Casting Algorithm** (`isInsideCampus`)
* **What it does:** Checks if the visitor is standing inside IIT Bombay's boundary box (`19.1243°–19.1388° N`, `72.9055°–72.9228° E`).
* **How it works simply:** Imagine drawing an imaginary straight line from the visitor's dot all the way to the right edge of the map and counting how many times it crosses IIT Bombay's border fence:
  * **Odd number of crossings (1, 3, ...)** = Visitor is **inside** campus.
  * **Even number of crossings (0, 2, ...)** = Visitor is **outside** campus.
* If outside (and Event Mode is OFF), a centered warning screen blocks check-in and the server rejects the request (`HTTP 403`).

### 3.4 Smart Camera Face Check — **Hybrid Face Detection** (`public/face-detect.js`)
* **What it does:** Makes sure a real person's face is in front of the camera before the **Take Photo** button unlocks (so nobody can submit a blank wall or covered lens).
* **How it works simply:**
  1. **Step 1:** If the phone browser has built-in face detection (`window.FaceDetector`), it uses that first.
  2. **Step 2 (Offline Backup):** On browsers without it, our code checks a small `160×120` sample inside the camera oval every `240 ms`:
     * Is the image bright enough (`mean luminance >= 40`)?
     * Does it have facial details instead of a blank wall (`variation >= 12`)?
     * Does at least `22%` of the center oval match natural skin colors in `YCbCr` color space?
     * Is there natural brightness contrast between the eye/forehead area and the cheeks?
* Everything runs locally on the phone with no external AI server needed.

### 3.5 Smart Work Search & Typo Helper — **Keyword Scoring** (`resolveWorkSelection`)
* **What it does:** Even if a visitor types a custom reason or makes a spelling mistake (like `"addmission"`), NAV still sends them to the right building.
* **How it works simply:** It splits what the visitor typed into words, ignores filler words (`"the"`, `"work"`, `"office"`), and gives points: `+5` if a word matches a building name, `+3` if it matches a work title, and `+2` if it matches keywords—then picks the highest-scoring building.

### 3.6 Automatic Closing Time Reset (`isSessionExpiredByOfficeHours`)
* **What it does:** Checks the current clock in Indian Standard Time (`Asia/Kolkata`). After closing time (`18:00` by default) or on the next day, old visitor passes automatically expire (`HTTP 403`) so visitors must check in fresh at the gate.

### 3.7 Speed & Smooth Map Optimizations (`server.js`, `map-engine.js`, `app.js`, `admin.js`)
* **`gzip` Compression:** The server shrinks HTML, JavaScript, CSS, and JSON files by **~73% to 77%** before sending them, so pages load in ~`200–250 ms`.
* **Parallel Loading:** As soon as the visitor opens the page, cached college branding shows immediately (`0 ms` wait) while GPS and server map updates load side-by-side (`defer` scripts + preconnected map tiles).
* **Smooth 60fps Redraw (`requestAnimationFrame`):** Batches map tile loads and drags so the canvas never flickers or wastes battery.

---

## 4. Passwords & Security (In Simple Words)

| Security Part | How It Works Simply |
|---|---|
| **Admin Login** | Separate `/admin/login` page. Default demo account: `admin@college.edu` / `College@2026` (changeable anytime in **Change Password**). |
| **Password Safety (`scrypt`)** | Passwords are never saved as normal text. Each password gets a random `16`-byte salt and is scrambled with **`scrypt`** (`64`-byte memory-hard lock), checked with `timingSafeEqual` so hackers cannot guess it even if they steal the database. |
| **Wrong Password Lockout** | `5` wrong password tries lock login for **`15 minutes`** (`HTTP 429`). |
| **Protected Login Cookie** | After login, the browser gets a tamper-proof `HMAC-SHA256` `HttpOnly; SameSite=Strict` cookie (valid for `8 hours`) that JavaScript cannot steal. |
| **Request Verification (`CSRF`)** | Every Admin save/edit action sends a secret session token (`x-csrf-token`) so fake external websites cannot trick an Admin's browser into changing settings. |
| **Visitor Pass Lock** | Each visitor gets a `24`-hour signed pass token (`x-visitor-token`) so one visitor cannot view or edit another visitor's visit. |
| **Strict Page Rules (`CSP` & Headers)** | Blocks outside scripts (`script-src 'self'`), blocks embedding inside fake iframes (`X-Frame-Options: DENY`), and disables microphone access (`Permissions-Policy`). |
| **Excel/CSV Safety** | When exporting the visitor list, dangerous formula characters (`=`, `+`, `-`, `@`) get a safe `'` prefix so Excel cannot run hidden commands. |

---

## 5. Quick Answers for Judges

* **Q: Which database did you use and why?**  
  **A:** We used **SQLite 3** (`node:sqlite` in **WAL mode**) with 7 linked tables (`data/nav.db` locally, `/tmp/nav-data/nav.db` on Vercel) because it is fast (`< 1 ms`), ACID-safe, lets visitors check in while Admins view live updates simultaneously, and is cleanly wrapped in `src/db.js` so we can switch to **PostgreSQL + PostGIS** anytime for large multi-campus deployments.
* **Q: What algorithms power NAV?**  
  **A:** **Dijkstra's Algorithm** for shortest walking routes, **Web Mercator (`EPSG:3857`)** for real map alignment, **Ray-Casting Point-in-Polygon** for campus boundary checking, **Hybrid Face Detection (`FaceDetector` + YCbCr color/contrast)** for live selfie checks, and **Weighted Keyword Scoring** for custom work search.
* **Q: What if a visitor is standing outside the campus during a crowded event like Techfest?**  
  **A:** Normally, outside visitors see a centered lock screen and are blocked (`403`). During **Techfest, Mood Indigo, or Convocation**, the Admin flips one toggle switch (**Event / Techfest Mode**) in the Admin header or Overview, and waiting visitors' phones automatically unlock within `6 seconds` without even refreshing.
* **Q: What happens if the visitor walks into a basement with no internet?**  
  **A:** Our **Service Worker** caches the app and street map tiles, while **`localStorage`** keeps a cropped **`760px` PNG map image** of their route and queues any exit/work updates until signal returns.
* **Q: How is the project tested?**  
  **A:** `npm test` (`tests/api.test.js`) automatically checks map math, geofencing, shortest routes, office-hours expiration, 5-attempt login lockout, CSRF protection, outside-campus blocking, face check enforcement, and Techfest toggle overrides.
