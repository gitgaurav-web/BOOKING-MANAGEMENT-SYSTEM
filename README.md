# SSCE Central Facility, Seminar Hall & Transport (CTVRP) Booking Management System

A full-stack, role-based campus resource reservation portal built for **Sri Sairam College of Engineering, Bengaluru**, unifying two core institutional systems:

1. **Seminar Hall & AV Hall Booking System**
   - Whole-hall and time-slot reservations for **Leo Muthu Central Seminar Hall** and **Sir M. Visvesvaraya AV Hall**.
   - Month, Week, and List Availability Calendar with strict double-booking prevention.
   - Holiday, maintenance, and blocked-date scheduling.
   - QR-verified printable confirmation slips and automated email notifications with PDF gate passes.
2. **Central Transport & Vehicle Reservation Portal (CTVRP)**
   - Institutional fleet reservations for Campus Buses, Executive Staff Cars, and Project Vans.
   - Passenger capacity validation, itinerary management, and atomic collision checks.
   - Driver allocation, Admin fleet management desk, and printable QR-coded trip passes.

---

## 🌟 Key Features & Security Hardening

- **Role-Based Access Control (RBAC):** `SUPER_ADMIN`, `ADMIN`, `FACULTY`, and `USER` roles with strict `@sairamce.edu.in` institutional verification and optional Google Workspace SSO.
- **Security Controls:**
  - Strict production CORS origin allowlisting, Helmet security headers, and multi-tier rate limiting.
  - Cryptographic JWT verification against active database accounts and timing-safe bcrypt password hashing.
  - Magic-byte file signature validation and owner/department-authorized downloads with persistent PostgreSQL `UploadedFile` storage support.
  - CSV formula-injection sanitization in administrative exports and complete audit logging (`ActivityLog`).
- **Dual Database Compatibility:** Automatic Prisma datasource synchronization (`server/scripts/sync-prisma-provider.js`) supporting **PostgreSQL** (Neon / Supabase / VPS) in production and **SQLite** for local development.
- **Modern UI:** React 19 + TypeScript + Vite + Tailwind CSS v4 + Recharts + Dark/Light theme.

---

## 🚀 Quick Start & Production Deployment

### Prerequisites
- Node.js (v18+) & npm

### Local Development
```bash
# 1. Install dependencies
npm install

# 2. Setup database & seed local development accounts
cd server
npx prisma db push
npm run seed

# 3. Start backend (http://localhost:5000) & frontend (http://localhost:5173)
cd ..
npm run dev:server
npm run dev:client
```

### Production Build & Start (Single-Host Bundle)
```bash
npm install
npm run build
npm start
```
In production, the compiled React frontend (`client/dist`) is bundled into `server/dist/public` and served directly by the Express backend.

> [!CAUTION]
> **Production Security Note:** Never deploy with default fallback passwords. Configure strong `JWT_SECRET`, `SEED_ADMIN_PASSWORD`, `SEED_SUPERADMIN_PASSWORD`, and `SEED_FACULTY_PASSWORD` environment variables before starting in production.

---

## 🛠️ Core API Endpoints

- `POST /api/auth/login`, `POST /api/auth/register`, `POST /api/auth/google` — Authentication & SSO
- `GET /api/halls`, `GET /api/availability`, `GET /api/bookings` — Seminar/AV Hall availability & bookings
- `PATCH /api/bookings/:id/approve`, `/reject`, `/cancel` — Booking approval workflow
- `GET /api/vehicles`, `POST /api/vehicles/bookings`, `PATCH /api/vehicles/bookings/:id/status` — Transport (CTVRP) fleet & trip workflow
- `POST /api/upload`, `GET /uploads/:filename` — Verified & authorized document handling
- `GET /api/reports/summary`, `GET /api/reports/export-csv` — Analytics & CSV export
- `GET /api/settings`, `PUT /api/settings`, `GET /api/activity-logs` — Institutional configuration & audit trail

---

## 👨‍💻 Author & Repository Attribution

- **Developed by:** **Gaurav Kumar** (Department of Computer Science & Engineering, Sri Sairam College of Engineering, Bengaluru)
- **Primary Author Repository:** https://github.com/gitgaurav-web/BOOKING-MANAGEMENT-SYSTEM
- **Cloud Production Portal:** https://ssce-facility-portal.onrender.com (Custom domain target: `venues.sairamce.edu.in`)
