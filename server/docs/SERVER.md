# Smart Vehicle Monitoring server

Receives the health unit's fuel and battery readings from the Android app and serves the latest one back. Only the **latest reading of each vehicle** is kept, **in memory**: no database, nothing written to disk.

```
Health unit ──Bluetooth──▶ Android app ──POST every 5 s──▶ this server ──GET every 3 s──▶ any phone with the app
```

## Code layout

Everything is in the repo's `server/` folder; `render.yaml` stays at the top of the repo.

```
server/
  server.js                       start-up, timeouts, clean shutdown
  src/
    config.js                     settings from environment variables, checked at start-up
    logger.js                     one JSON line per log entry
    app.js                        puts the Express app together
    routes/
      vehicleData.js              POST/GET /api/vehicle-data, GET /api/vehicles
      system.js                   GET /, GET /health
    services/
      readingValidator.js         checks an upload, works out DOD, charging status, alerts
      latestReadings.js           the latest reading per vehicle, in memory
    middleware/
      requestContext.js           a request id for every request, and a log line
      securityHeaders.js          safe headers, no caching
      rateLimit.js                requests per minute per IP address
      auth.js                     x-api-key check, JSON-only uploads
      errors.js                   every error as { success: false, message }
    utils/httpError.js            an error with an HTTP status
  test/                           npm test (34 tests)
  .env.example                    every setting, explained
render.yaml                       Render Blueprint, at the top of the repo
```

Only two packages, both already in the project: `express` and `cors`.

## Run it on your laptop

```
cd server
npm install
npm test
npm start
```
Open http://localhost:3000/health. `npm run dev` restarts it by itself when you change a file.

## Endpoints

| Method and path | Who calls it | Answers |
|---|---|---|
| `POST /api/vehicle-data` | the app, every 5 s while connected to the health unit | `201` with the saved reading |
| `GET /api/vehicle-data?vehicleId=Vehicle_01` | the app, every 3 s | `200` with the latest reading, or `404` "No readings yet…" |
| `GET /api/vehicles` | you | the vehicles that have sent a reading, newest first |
| `GET /health` | Render's health check | `{ "status": "ok", … }` |
| `GET /` | you | what the server is, and its endpoints |

`vehicleId` is optional everywhere (default `Vehicle_01`): letters, digits, `_` and `-`, up to 40.

### Upload

Every field is optional, but at least one fuel or battery value must be there. Unknown fields are ignored.

```json
{
  "vehicleId": "Vehicle_01",
  "fuelPercentage": 62.5,  "fuelLitres": 0.62,
  "soc": 72.4,  "soh": 96,  "sohMeasured": true,
  "voltage": 11.86,  "current": 0.42,  "minutesLeft": 330,  "cells": 3,
  "fuelSensorOk": true,  "tankCalibrated": true,  "batteryConnected": true,  "currentSensorOk": true,
  "fuelLow": false,  "batteryLow": false,
  "source": "Health unit via Bluetooth"
}
```

| Field | Range |
|---|---|
| `fuelPercentage`, `soc`, `soh` | 0 to 100 (`batteryPercentage` is accepted for `soc`) |
| `voltage` | 0 to 100 V |
| `current` | −100 to 100 A, + while discharging |
| `minutesLeft` | −1 (unknown) to 100000 |
| `cells` | 1 to 12 |
| flags | `true` / `false` |

### Reading

```json
{
  "success": true,
  "message": "Vehicle data retrieved successfully",
  "data": {
    "vehicleId": "Vehicle_01",
    "batteryPercentage": 72, "soc": 72.4, "dod": 27.6, "soh": 96, "sohMeasured": true,
    "voltage": 11.86, "current": 0.42, "cells": 3, "minutesLeft": 330,
    "chargingStatus": "Discharging",
    "fuelPercentage": 63, "fuelLitres": 0.62,
    "fuelSensorOk": true, "tankCalibrated": true, "batteryConnected": true, "currentSensorOk": true,
    "batteryAlert": "Normal", "fuelAlert": "Normal",
    "dataSource": "Health unit via Bluetooth",
    "lastUpdated": "2026-12-13T10:00:00.000Z",
    "ageSeconds": 2, "isLive": true
  }
}
```
- A value the health unit doesn't know is `null`, never `0`.
- `chargingStatus`: Discharging above 0.05 A, Charging below −0.05 A, otherwise Idle; Unknown with no current.
- Alerts: Low when the health unit says so, or at or below `LOW_PERCENT`; "No reading" with no value.
- `isLive` is false once the reading is older than `STALE_AFTER_SECONDS`.

### Errors

Always `{ "success": false, "message": "…", "requestId": "…" }`, and `errors: [...]` listing each problem with an upload.

| Status | When |
|---|---|
| 400 | wrong values, broken JSON, no fuel or battery values |
| 401 | `API_KEY` is set and `x-api-key` is missing or wrong |
| 404 | no reading yet for that vehicle, or no such endpoint |
| 413 | body over 10 KB |
| 415 | upload not sent as `application/json` |
| 429 | over `RATE_LIMIT_PER_MINUTE`; `Retry-After` says when to try again |
| 500 | a bug: logged with the request id, no details shown |

## Settings

All optional; see `.env.example`.

| Variable | Default | What it does |
|---|---|---|
| `PORT` | 3000 | Render sets it: don't add it there |
| `API_KEY` | (none) | 8+ characters: uploads must send it as `x-api-key`. Same value in the app's `AppConfig.API_KEY`. Reading needs no key |
| `STALE_AFTER_SECONDS` | 30 | when a reading stops being live |
| `RATE_LIMIT_PER_MINUTE` | 120 | per IP address; the app needs about 32 |
| `MAX_VEHICLES` | 100 | most vehicles kept; the one updated longest ago makes room |
| `LOW_PERCENT` | 20 | the Low alert threshold |
| `LOG_LEVEL` | info | error, warn, info or debug |
| `CORS_ORIGIN` | * | which websites may call it from a browser |

A wrong value stops the server at start-up with a message saying which one.

## Deploy on Render

**Blueprint (easiest):** Render → **New + → Blueprint** → pick this repo → it reads `render.yaml` → enter an `API_KEY` or leave it empty → **Apply**.

**By hand:** **New + → Web Service** → this repo:

| Setting | Value |
|---|---|
| Root Directory | `server` |
| Runtime | Node |
| Build Command | `npm ci --omit=dev` |
| Start Command | `npm start` |
| Health Check Path | `/health` |
| Region | Singapore |
| Environment | `NODE_ENV=production`, and `API_KEY` if you want one |

Check: `https://<name>.onrender.com/health` says `"status":"ok"`. Then put that address in the app's `AppConfig.SERVER_URL`. Every push to `main` redeploys by itself.

### What makes it reliable

- Settings are checked at start-up; a typo fails the deploy instead of breaking later.
- Every upload is fully checked; bad data is refused with a reason and never replaces a good reading.
- Memory can't grow without limit: one reading per vehicle, at most `MAX_VEHICLES`, 10 KB bodies, a rate limit.
- On a deploy, Render sends SIGTERM: the server finishes open requests, then exits (10 s at most).
- Keep-alive timeouts are longer than Render's load balancer's, avoiding random 502 errors.
- An unexpected crash is logged with its request id and the process exits, so Render restarts it cleanly.
- Health checks are never rate limited and aren't logged, so the logs show only real traffic.

### Free plan

The server sleeps after about 15 minutes without requests and takes up to a minute to wake. While the app is open it reads every 3 seconds, which keeps it awake. A restart empties the memory; the app's next upload (within 5 seconds) fills it again.
