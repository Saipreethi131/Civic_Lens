# CivicLens

Report a civic problem in under a minute, then watch it get fixed.

Citizens photograph a pothole, garbage pile, broken street light, blocked drain or water leak. The app reads the photo, suggests a category and severity, pins the location on a map and sends the report to the right city department. Officers get a work queue, admins triage, and the citizen who reported the problem confirms the fix.

- **Citizens** need no account. Each browser gets an anonymous device id.
- **Staff** (officers and admins) sign in with email and password.
- **Photo AI** uses Google Gemini, with a keyword fallback that is always labelled as such.

```
client/   React + Vite web app (mobile first)
server/   Express + MongoDB API (ES modules), also serves the built client in production
```

## Features

**For citizens**
- Take or choose a photo; it is compressed to a 1280 px JPEG in the browser.
- AI suggests category, severity, title and description (editable), with its reason and confidence. If photo AI is unavailable it says so and only uses keywords from your note (English, Hindi or Telugu).
- GPS location with a draggable OpenStreetMap pin as fallback.
- Duplicate guard: an open report of the same category within 60 m returns the existing one, so you can add your support instead (or say yours is different).
- Map and list of all reports, filters Open / Fixed / Mine, tracking by ID, status timeline, before and after photos.
- Only the reporter or a supporter can confirm a fix (closes the report) or reopen it.

**For staff**
- **Admin:** counts (open, unassigned, overdue, awaiting citizen), grouped and urgency-sorted list, assign or reassign an officer from the report's department, reject with a reason.
- **Officer:** only their own jobs, most urgent first, directions link, start work, mark as fixed with a required after photo.
- No staff role can close or reopen a report.

## Status flow

```
reported -> assigned -> in_progress -> resolved -> closed
   \           \
    +-----------+--> rejected (admin, with a reason)

resolved -> in_progress   citizen reopens; the same officer gets it back
```

| Transition | Who |
|---|---|
| reported -> assigned, reassign | admin |
| reported / assigned -> rejected | admin (reason required) |
| assigned -> in_progress | the assigned officer |
| in_progress -> resolved | the assigned officer (after photo required) |
| resolved -> closed, resolved -> in_progress | the reporter or a supporter |

The category decides the department. The category and severity decide the target date:

| Category | Department | Base hours |
|---|---|---|
| pothole | Roads & Transport | 96 |
| garbage | Sanitation | 48 |
| streetlight | Electrical | 72 |
| drainage | Drainage & Sewerage | 72 |
| water | Water Supply | 48 |
| other | General Administration | 120 |

Severity multiplies the base: low x2, medium x1, high x0.5, critical x0.25.

## Quick start

Requirements: **Node.js 22** and a **MongoDB** database (local, or a free Atlas cluster).

```bash
# 1. Install and build everything
npm run build

# 2. Configure the server
cp server/.env.example server/.env      # then edit server/.env (see below)

# 3. Load sample data: 1 admin, 6 officers, 12 Hyderabad reports
cd server && npm run seed && cd ..

# 4. Run
npm start                                # http://localhost:4000 (API + built client)
```

For development with hot reload, run the API and the client separately:

```bash
cd server && npm run dev                 # API on :4000
cd client && npm run dev                 # web app on :5173, proxies /api to :4000
```

### Sample accounts

Created by `npm run seed`. Passwords come from `SEED_ADMIN_PASSWORD` and `SEED_OFFICER_PASSWORD` in `server/.env`.

| Role | Email |
|---|---|
| Admin | `admin@civiclens.local` |
| Officer, Roads & Transport | `officer.pothole@civiclens.local` |
| Officer, Sanitation | `officer.garbage@civiclens.local` |
| Officer, Electrical | `officer.streetlight@civiclens.local` |
| Officer, Drainage & Sewerage | `officer.drainage@civiclens.local` |
| Officer, Water Supply | `officer.water@civiclens.local` |
| Officer, General Administration | `officer.other@civiclens.local` |

Re-running the seed replaces only sample data (rows marked `isSample`); real reports and real staff are never touched. It refuses to run with `NODE_ENV=production` unless you pass `--allow-production`, and it stops if a real account already uses a sample email. There is no public staff sign-up: create real staff directly in the database.

## Configuration (`server/.env`)

| Variable | Required | Description |
|---|---|---|
| `JWT_SECRET` | yes | Signs staff tokens and hashes device ids. 16+ characters; **32+ in production**. The server will not start without it. |
| `MONGODB_URI` | yes | App database, e.g. `mongodb://127.0.0.1:27017/civiclens` or an Atlas `mongodb+srv://` URI. |
| `MONGODB_URI_TEST` | for tests | Test database. **The database name must end in `_test`**; the tests wipe it and refuse to run otherwise. |
| `GEMINI_API_KEY` | no | Enables photo AI. Without it, analysis uses keywords only and says so. Sent in a header, never in a URL. |
| `GEMINI_MODEL` | no | Default `gemini-flash-latest`. |
| `GEMINI_FALLBACK_MODEL` | no | Tried when the main model answers 503, 429, 404 or times out. Default `gemini-flash-latest`. |
| `GEMINI_TIMEOUT_MS`, `GEMINI_TOTAL_MS` | no | Per attempt (20000) and all attempts together (24000, always under 25 s). |
| `ANALYSE_RATE_LIMIT` | no | Photo analyses per IP per minute. Default 10. |
| `LOGIN_RATE_LIMIT` | no | Login attempts per IP per 15 minutes. Default 10. |
| `SEED_ADMIN_PASSWORD`, `SEED_OFFICER_PASSWORD` | for seeding | 8+ characters. Used only by `npm run seed`. |
| `PORT` | no | Default 4000. |
| `NODE_ENV` | no | Set `production` when deployed. |
| `CORS_ORIGIN` | no | Comma-separated allowed origins for cross-origin use. Not needed when the API serves the client. |
| `CLIENT_DIST` | no | Path of the built client. Default `../client/dist`. |

Never commit `server/.env`; it is git-ignored.

## Scripts

Root:

| Command | What it does |
|---|---|
| `npm run build` | Installs server and client dependencies (client with dev dependencies) and builds the client. |
| `npm start` | Starts the server, which also serves `client/dist`. |
| `npm test` | Runs the server tests. |

Server (`server/`): `npm start`, `npm run dev`, `npm test`, `npm run seed`.
Client (`client/`): `npm run dev`, `npm run build`, `npm run preview`.

## API

All routes are under `/api`. Citizen routes send an anonymous `x-device-id` header (8 to 128 characters of `A-Z a-z 0-9 _ -`). Staff routes send `Authorization: Bearer <token>`. Errors are JSON: `{ "error": "message" }`.

| Method and path | Who | Purpose |
|---|---|---|
| `GET /health` | anyone | Liveness check. |
| `POST /analyse` | anyone, rate limited | Multipart `image` (JPEG or PNG) and optional `note`. Returns `analysisId`, `source` (`gemini` or `keywords`), `category`, `severity`, `confidence`, `title`, `description`, `reason`, `isCivicIssue`. |
| `GET /reports` | anyone | Public list. Filters: `status`, `category`, `severity`, `lat`, `lng`, `radius`, `page`, `limit`. |
| `GET /reports/:id` | anyone | One report with its timeline. |
| `POST /reports` | citizen | Multipart: `title`, `description`, `category`, `severity`, `lat`, `lng`, optional `address`, `photo`, `analysisId`, `notDuplicate`. A nearby duplicate returns **409** with the existing report; `notDuplicate=true` skips that check. |
| `POST /reports/:id/support` | citizen | Support an open report, once per device. |
| `POST /reports/:id/confirm` | reporter or supporter | Close a resolved report. |
| `POST /reports/:id/reopen` | reporter or supporter | Send a resolved report back to in progress. |
| `GET /photos/:id` | anyone | Photo bytes with the right content type, `nosniff` and long-lived cache headers. |
| `POST /auth/login` | staff | `{ email, password }` returns a 12 hour token. Rate limited. |
| `GET /auth/me` | staff | The signed-in person. |
| `GET /staff/reports` | admin, officer | Admin sees all; an officer sees only their own jobs. |
| `GET /staff/officers`, `GET /staff/stats` | admin | Officer list and the four counts. |
| `POST /reports/:id/assign`, `/reject` | admin | Assign an officer from the report's department; reject with a reason. |
| `POST /reports/:id/start`, `/resolve` | assigned officer | Start work; resolve with a `resolutionPhoto` upload. |

Anything else under `/api` returns a JSON 404.

## Privacy and security

- Device ids are never stored or returned; the server keeps only a keyed hash, and responses show just `viewer: { isReporter, hasSupported }`.
- Public responses show staff only as a role and department. Names and the assigned officer appear only to admins and to the officer a report is assigned to.
- Photos live in MongoDB (max 2 MB, type checked from the file's own bytes, served with `nosniff`).
- AI results are kept on the server for 30 minutes under an `analysisId`, single use. A report stores the AI category, severity, confidence and source from that record, so a client cannot fake them. The citizen's own choices are stored separately.
- The citizen's note is passed to the model as data, never as instructions.
- Passwords are bcrypt hashed. Staff tokens are checked against the database on every request, so deactivating an account takes effect at once.
- Helmet with a content security policy that allows only OpenStreetMap tiles and Nominatim beyond the app's own origin.

## Testing

```bash
cd server
npm test
```

Needs `MONGODB_URI_TEST` in `server/.env` pointing at a database whose name ends in `_test`. If it is missing, the tests stop with a clear message. Two groups need no database and run anywhere: `node --test test/analyse.test.js test/serve.test.js` (Gemini behaviour against a mock HTTP server, and static serving).

The suite covers the full citizen flow, duplicate handling, supporting, every role being refused what it should not do, photo storage, the AI fallback chain and seeding.

CI (`.github/workflows/ci.yml`) runs the server tests against a MongoDB service container and builds the client on every push and pull request.

## Deploying (for example on Render)

One web service runs everything; Express serves the built client and the API on the same origin.

- **Build command:** `npm run build`
- **Start command:** `npm start`
- **Node version:** 22
- **Environment:** `NODE_ENV=production`, `MONGODB_URI`, `JWT_SECRET` (32+ characters), and optionally `GEMINI_API_KEY`.
- The app trusts one proxy hop, so rate limits see the real client IP.
- Load sample data once with `cd server && npm run seed -- --allow-production` (optional; it only adds sample rows).

## Troubleshooting

- **`querySrv ETIMEOUT` when using an Atlas `mongodb+srv://` URI:** your DNS resolver is not answering SRV lookups. Switch to another DNS server (for example 8.8.8.8), or use Atlas's non-SRV connection string.
- **Could not connect to any servers / connection timeout:** the app waits up to 30 seconds. Check your Atlas Network Access allow-list includes your IP.
- **Photo AI says it is unavailable:** check `GEMINI_API_KEY`. Google retires model names over time; set `GEMINI_MODEL` to a current one. The keyword fallback is labelled `source: "keywords"` and never presented as AI.
- **Old photos show as broken:** reports created before photos moved into MongoDB point at the retired `/uploads` path. Re-run the seed for sample data; real photos from that period cannot be recovered.

## Tech

React 18, React Router, Leaflet and OpenStreetMap, lucide-react, Vite; Express 5, Mongoose, Zod, Multer, Helmet, bcryptjs, jsonwebtoken; Google Gemini; Overpass type (Fontsource).
