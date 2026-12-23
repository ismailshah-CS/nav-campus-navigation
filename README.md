# NAV — Smart Campus Navigation & Visitor Check-In

**Top 6 Finalist — Timeverse Hackathon (Tantra Utsav 2026-27)**  
Built by **Team Nexus (`TH_02`)** — **Ismail Shah** & **Vishal Pandey** at Bunts Sangha Mumbai's Anna Leela College for **PS-01: Smart Campus Navigation**.

NAV is a Progressive Web App (PWA) for visitor gate check-in and campus wayfinding. It verifies gate location, checks for a live face before capturing the gate check-in photo, calculates the shortest walking path on real campus tiles, and saves an offline route map for low/no-signal zones — paired with a dedicated Admin dashboard for campus staff.

## Key Features

- **Gate Location & Live Face Check-In (`public/face-detect.js`):** Verifies the visitor's gate location and confirms a live face before capturing the gate photo.
- **Shortest Walking Path & Real Campus Tiles (`public/map-engine.js`, `src/campus-data.js`):** Computes walking routes across campus locations on real map tiles.
- **Offline Route Map (PWA — `public/sw.js`, `public/manifest.webmanifest`):** Caches route maps so visitors can navigate even in no-signal areas.
- **Shareable Student & Visitor Routes (`/student`, `/shared/*`):** Generates quick QR-code route links (`qrcode`).
- **Staff Admin Dashboard (`/admin`, `public/admin.html`, `src/auth.js`):** Authenticated staff dashboard for managing campus data, routes, and check-ins.
- **Express REST API & Tests (`server.js`, `api/index.js`, `tests/api.test.js`):** Node.js/Express 5 backend configured for both local execution and Vercel serverless deployment (`vercel.json`).

## Tech Stack

- **Backend & Runtime:** Node.js (`24.x`), Express (`5.x`)
- **Frontend & PWA:** HTML5, CSS3, Vanilla JavaScript, Service Worker, Web App Manifest
- **Utilities & Hosting:** `qrcode`, Vercel Serverless Functions

## Project Structure

```text
├── api/index.js          # Vercel serverless API entry point
├── public/               # Visitor check-in UI, map engine, face detection, admin UI & PWA files
├── src/                  # Authentication, database layer, campus & seed data
├── tests/api.test.js     # Automated API tests
├── server.js             # Local Express server
└── vercel.json           # Vercel routing & function configuration
```

## Getting Started

```bash
npm install
npm start
```

Run the API tests:

```bash
npm test
```
