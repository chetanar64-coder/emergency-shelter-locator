# 🚨 Emergency Shelter & Resource Locator — Bengaluru

An offline-capable full-stack web application built for rapid disaster response in **Bengaluru** (aligned with **UN SDG 11: Sustainable Cities & Communities**). It connects citizens to open emergency shelters with live bed, food, and water availability, while equipping relief coordinators with a real-time Admin Command Center and an online-only multimodal AI Advisor.

---

## ✨ Key Features

### 1. Citizen Shelter Map & Instant Reservations (`Frontend/index.html`)
- **Live Interactive Map:** Color-coded Leaflet markers (**Green** = Open beds available, **Red** = Full / 0 beds) with filters for available beds and food/water stock.
- **Road Route Navigation:** GPS / map-click origin pin with OSRM road distance and drive-time estimation to any shelter.
- **Instant Bed & Resource Booking:** Reserve beds, food packets, and drinking water in a single atomic MySQL transaction (`POST /reservations`) and receive a **6-digit Admission OTP**.
- **My Booking / OTP Lookup:** Look up active reservations by phone number or 6-digit OTP (`GET /reservations/lookup`).

### 2. Offline-Capable PWA & Background Sync (`Frontend/sw.js`, `Frontend/offline-sync.js`)
- **Zero External CDN Dependencies:** Leaflet `1.9.4` CSS, JS, and marker assets are bundled locally in `Frontend/vendor/leaflet/`.
- **Offline Bengaluru Map Tiles:** Pre-downloaded OpenStreetMap tiles (`Frontend/tiles/{z}/{x}/{y}.png`, zoom `11–14`) via `scripts/download_tiles.py`.
- **Service Worker (`sw.js`) & IndexedDB (`offline-sync.js`):**
  - Caches the app shell, local Leaflet files, and map tiles for offline loading.
  - Uses a **Network-First** strategy for `GET` requests, caching shelter/admin data in IndexedDB (`apiCache`).
  - Queues offline reservations and updates in IndexedDB (`syncQueue`), decrements local shelter capacity immediately with a provisional offline OTP, and replays queued requests automatically when connectivity returns (protected by Web Locks and `BroadcastChannel` across tabs).
- **Network Status Badge:** Live header indicator switching between **Online** and **Offline Mode – Using Cached Data**.

### 3. Admin Command Center & Post-Disaster AI Advisor (`Frontend/admin.html`)
- **JWT-Protected Admin Portal:** Sign in at `Frontend/admin-login.html` (`POST /admin/login`) to manage shelters, bed capacities, food/water stock, active/inactive status, and citizen OTP verification.
- **Online-Only Post-Disaster AI Advisor (`POST /api/admin/disaster-chat`):**
  - Multimodal chat supporting disaster photo uploads (`JPG`, `PNG`, `WEBP`) and live MySQL shelter inventory injection.
  - Uses **OpenRouter Free Tier** as primary provider with automatic **Google Gemini** fallback, structured into Hazard Type & Severity, Immediate Admin Action Checklist, and Shelter & Resource Allocation Advice.
  - Enforces an online-only guardrail when `navigator.onLine` is `false` without disrupting offline bed booking/sync.

---

## 🛠️ Tech Stack

- **Frontend:** HTML5, CSS3, Vanilla JavaScript, Leaflet `1.9.4` (bundled locally), Service Worker + IndexedDB PWA
- **Backend:** Python, FastAPI, Uvicorn, Pydantic, `mysql-connector-python`, `bcrypt`, `python-jose`, `httpx`, `google-genai`
- **Database:** MySQL (local MySQL or TiDB Cloud MySQL with TLS/SSL)

---

## 📁 Project Structure

```text
emergency-shelter-locator/
├── Frontend/
│   ├── index.html            # Public map, navigation & citizen reservation modal
│   ├── admin-login.html      # Admin authentication page
│   ├── admin.html            # Admin dashboard & Post-Disaster AI Advisor UI
│   ├── config.js             # Environment-aware API_BASE_URL (local vs. Render)
│   ├── offline-sync.js       # IndexedDB cache, syncQueue & online/offline badge
│   ├── sw.js                 # Service Worker (app shell & local tile caching)
│   ├── manifest.json         # PWA manifest
│   ├── vercel.json           # Vercel headers for sw.js, manifest.json & config.js
│   ├── script.js / admin.js  # Citizen map & Admin dashboard logic
│   ├── style.css / admin.css # Stylesheets
│   ├── icons/                # PWA icons (192x192, 512x512)
│   └── vendor/leaflet/       # Local Leaflet 1.9.4 assets
├── backend/
│   ├── main.py               # FastAPI app, REST endpoints & static mount (/app)
│   ├── database.py           # MySQL / TiDB Cloud SSL connection helper
│   ├── init_db.py            # Schema verification & initial seed script
│   ├── requirements.txt      # Python dependencies
│   └── .env.example          # Environment variable template
├── database/
│   └── schema.sql            # Reference SQL schema
├── scripts/
│   └── download_tiles.py     # Offline Bengaluru OSM tile downloader
└── start_backend.bat         # Windows quick-start launcher for FastAPI
```

---

## 💻 Local Setup & Running

### 1. Prerequisites
- Python `3.10+`
- MySQL Server running locally (or a TiDB Cloud cluster)

### 2. Configure Environment Variables
Copy `backend/.env.example` to `backend/.env` and fill in your credentials (never commit `.env`):
```env
DB_HOST=localhost
DB_PORT=3306
DB_USER=root
DB_PASSWORD=your_mysql_password
DB_NAME=emergency_shelter
DB_SSL=false
GEMINI_API_KEY=your_google_ai_studio_key
OPENROUTER_API_KEY=your_openrouter_key
```

### 3. Install Dependencies & Initialize Database
```bash
cd backend
pip install -r requirements.txt
python init_db.py
```

### 4. (Optional) Download Offline Bengaluru Map Tiles
Run once while online to populate `Frontend/tiles/{z}/{x}/{y}.png` (zoom levels `11–14`):
```bash
python scripts/download_tiles.py
```

### 5. Start the Backend & Open the App
```bash
cd backend
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```
- **Citizen Map:** Open `http://127.0.0.1:8000/app/index.html` (or serve `Frontend/` with Live Server on port `5500` — `Frontend/config.js` automatically targets `http://127.0.0.1:8000` on `localhost`/`127.0.0.1`).
- **Admin Portal:** Open `http://127.0.0.1:8000/app/admin-login.html`.

---

## ☁️ Cloud Deployment

- **Frontend (Vercel):** Deploy the `Frontend/` directory. `Frontend/vercel.json` configures Service Worker and manifest headers, and `Frontend/config.js` automatically switches `window.API_BASE_URL` to the production backend URL on HTTPS domains.
- **Backend (Render):** Deploy the `backend/` directory with start command:
  ```bash
  uvicorn main:app --host 0.0.0.0 --port $PORT
  ```
- **Database (TiDB Cloud MySQL):** Set `DB_SSL=true`, `DB_PORT=4000`, and your TiDB Cloud `DB_HOST`, `DB_USER`, `DB_PASSWORD`, and `DB_NAME` environment variables on Render. `backend/database.py` automatically enables TLS verification using `certifi`.

---

## 🔌 Key API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| `GET` | `/shelters/all` | Fetch all shelters for the public map |
| `POST` | `/reservations` | Reserve beds/food/water atomically & issue Admission OTP |
| `GET` | `/reservations/lookup` | Look up reservation by phone or 6-digit OTP |
| `POST` | `/admin/login` | Authenticate administrator & issue JWT token |
| `GET` | `/admin/stats` | Citywide shelter & reservation KPI summary |
| `GET/POST/PUT/DELETE` | `/admin/shelters` | Protected shelter CRUD operations |
| `PATCH` | `/admin/shelters/{id}/availability` | Update live beds, food packets, and water stock |
| `POST` | `/reservations/verify-otp` | Verify citizen Admission OTP at shelter check-in |
| `POST` | `/api/admin/disaster-chat` | Multimodal Post-Disaster AI Advisor (online-only) |
