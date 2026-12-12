// Smart Vehicle Monitoring server
//
// The health unit (ESP32) sends fuel and battery readings over Bluetooth to
// the Android app, and the app uploads them here. Any phone running the app
// can then read the latest values, even with no Bluetooth connection.
//
//   POST /api/vehicle-data            the app uploads a reading
//   GET  /api/vehicle-data            the latest reading (?vehicleId=...)
//   GET  /api/vehicle-data/history    recent readings, oldest first (?vehicleId=&limit=)
//   GET  /api/vehicles                every vehicle that has sent readings
//   GET  /health                      for the hosting site's health check
//
// Settings, from environment variables (all optional):
//   PORT        the port to listen on; hosting sites set it (default 3000)
//   API_KEY     if set, uploads must send it in the "x-api-key" header
//   STALE_AFTER_SECONDS  readings older than this aren't "live" (default 30)
//
// Readings are kept in memory: a restart starts empty, and the app fills
// it again within a second or two of being connected.

const express = require("express");
const cors = require("cors");

const PORT = Number(process.env.PORT) || 3000;
const API_KEY = process.env.API_KEY || "";
const STALE_AFTER_MS = (Number(process.env.STALE_AFTER_SECONDS) || 30) * 1000;
const HISTORY_SIZE = 720; // at one reading every 5 s: the last hour
const DEFAULT_VEHICLE = "Vehicle_01";
const LOW_PERCENT = 20;

// vehicleId -> { latest, history: [] }
const vehicles = new Map();

// ── Checking an upload ──────────────────────────────────────────────────────

// A number within [min, max], or null if missing. Throws on anything else.
function optionalNumber(body, field, min, max) {
    const v = body[field];
    if (v === undefined || v === null) return null;
    if (typeof v !== "number" || !Number.isFinite(v)) {
        throw new Error(`${field} must be a number`);
    }
    if (v < min || v > max) {
        throw new Error(`${field} must be between ${min} and ${max}`);
    }
    return v;
}

function optionalBoolean(body, field) {
    const v = body[field];
    if (v === undefined || v === null) return null;
    if (typeof v !== "boolean") throw new Error(`${field} must be true or false`);
    return v;
}

function vehicleIdFrom(value) {
    if (value === undefined || value === null || value === "") return DEFAULT_VEHICLE;
    if (typeof value !== "string" || !/^[A-Za-z0-9_-]{1,40}$/.test(value)) {
        throw new Error("vehicleId may only use letters, digits, _ and -, up to 40");
    }
    return value;
}

// From an upload to the reading that's stored and served
function buildReading(body) {
    const vehicleId = vehicleIdFrom(body.vehicleId);

    const fuelPercentage = optionalNumber(body, "fuelPercentage", 0, 100);
    const fuelLitres = optionalNumber(body, "fuelLitres", 0, 10000);
    // The app sends the state of charge as soc; batteryPercentage is the same
    const soc = optionalNumber(body, "soc", 0, 100) ?? optionalNumber(body, "batteryPercentage", 0, 100);
    const soh = optionalNumber(body, "soh", 0, 100);
    const voltage = optionalNumber(body, "voltage", 0, 100);
    const current = optionalNumber(body, "current", -100, 100); // amps, + while discharging
    const minutesLeft = optionalNumber(body, "minutesLeft", -1, 100000);
    const cells = optionalNumber(body, "cells", 1, 12);

    const fuelLowFlag = optionalBoolean(body, "fuelLow");
    const batteryLowFlag = optionalBoolean(body, "batteryLow");

    let chargingStatus = "Unknown";
    if (current !== null) {
        if (current > 0.05) chargingStatus = "Discharging";
        else if (current < -0.05) chargingStatus = "Charging";
        else chargingStatus = "Idle";
    }

    // Low if the health unit says so, or if it's at or below LOW_PERCENT
    const fuelLow = fuelLowFlag === true || (fuelPercentage !== null && fuelPercentage <= LOW_PERCENT);
    const batteryLow = batteryLowFlag === true || (soc !== null && soc <= LOW_PERCENT);

    const round = (v, digits = 0) => (v === null ? null : Number(v.toFixed(digits)));

    return {
        vehicleId,

        batteryPercentage: round(soc),
        soc: round(soc, 1),
        dod: soc === null ? null : round(100 - soc, 1),
        soh: round(soh),
        sohMeasured: optionalBoolean(body, "sohMeasured") ?? false,
        voltage: round(voltage, 2),
        current: round(current, 3),
        cells: round(cells),
        minutesLeft: minutesLeft === null || minutesLeft < 0 ? null : Math.round(minutesLeft),
        chargingStatus,

        fuelPercentage: round(fuelPercentage),
        fuelLitres: round(fuelLitres, 2),

        fuelSensorOk: optionalBoolean(body, "fuelSensorOk"),
        tankCalibrated: optionalBoolean(body, "tankCalibrated"),
        batteryConnected: optionalBoolean(body, "batteryConnected"),
        currentSensorOk: optionalBoolean(body, "currentSensorOk"),

        batteryAlert: soc === null ? "No reading" : batteryLow ? "Low Battery" : "Normal",
        fuelAlert: fuelPercentage === null ? "No reading" : fuelLow ? "Low Fuel" : "Normal",

        dataSource: typeof body.source === "string" && body.source.length <= 80
            ? body.source
            : "Health unit via phone",
        lastUpdated: new Date().toISOString(),
    };
}

// Adds whether the reading is still live, for every reply
function withAge(reading) {
    const ageMs = Date.now() - Date.parse(reading.lastUpdated);
    return { ...reading, ageSeconds: Math.round(ageMs / 1000), isLive: ageMs <= STALE_AFTER_MS };
}

// ── The app ─────────────────────────────────────────────────────────────────

const app = express();
app.use(cors());
app.use(express.json({ limit: "10kb" }));

app.get("/", (req, res) => {
    res.send("Smart Vehicle Monitoring Server is Running!");
});

app.get("/health", (req, res) => {
    res.json({ ok: true, vehicles: vehicles.size, uptimeSeconds: Math.round(process.uptime()) });
});

// The Android app uploads a reading from the health unit
app.post("/api/vehicle-data", (req, res) => {
    if (API_KEY && req.get("x-api-key") !== API_KEY) {
        return res.status(401).json({ success: false, message: "Wrong or missing x-api-key" });
    }

    let reading;
    try {
        reading = buildReading(req.body ?? {});
    } catch (err) {
        return res.status(400).json({ success: false, message: err.message });
    }

    let entry = vehicles.get(reading.vehicleId);
    if (!entry) {
        entry = { latest: null, history: [] };
        vehicles.set(reading.vehicleId, entry);
    }
    entry.latest = reading;
    entry.history.push({
        t: reading.lastUpdated,
        fuelPercentage: reading.fuelPercentage,
        soc: reading.soc,
        voltage: reading.voltage,
        current: reading.current,
    });
    if (entry.history.length > HISTORY_SIZE) entry.history.shift();

    res.status(201).json({ success: true, message: "Reading saved", data: withAge(reading) });
});

// The latest reading, for the Android app
app.get("/api/vehicle-data", (req, res) => {
    const vehicleId = req.query.vehicleId || DEFAULT_VEHICLE;
    const entry = vehicles.get(vehicleId);
    if (!entry || !entry.latest) {
        return res.status(404).json({
            success: false,
            message: "No readings yet: connect the app to the health unit over Bluetooth",
        });
    }
    res.json({ success: true, message: "Vehicle data retrieved successfully", data: withAge(entry.latest) });
});

// Recent readings, oldest first, for charts
app.get("/api/vehicle-data/history", (req, res) => {
    const vehicleId = req.query.vehicleId || DEFAULT_VEHICLE;
    const limit = Math.min(Math.max(Number(req.query.limit) || 100, 1), HISTORY_SIZE);
    const entry = vehicles.get(vehicleId);
    const history = entry ? entry.history.slice(-limit) : [];
    res.json({ success: true, vehicleId, count: history.length, data: history });
});

app.get("/api/vehicles", (req, res) => {
    const list = [...vehicles.entries()].map(([vehicleId, entry]) => ({
        vehicleId,
        lastUpdated: entry.latest?.lastUpdated ?? null,
        isLive: entry.latest ? withAge(entry.latest).isLive : false,
    }));
    res.json({ success: true, data: list });
});

// Bad JSON and anything else unexpected
app.use((err, req, res, next) => {
    if (err.type === "entity.parse.failed") {
        return res.status(400).json({ success: false, message: "The body isn't valid JSON" });
    }
    console.error(err);
    res.status(500).json({ success: false, message: "Server error" });
});

// ── Start ───────────────────────────────────────────────────────────────────

if (require.main === module) {
    app.listen(PORT, "0.0.0.0", () => {
        console.log(`Smart Vehicle Server started on port ${PORT}`);
        console.log(`  http://localhost:${PORT}/api/vehicle-data`);
        if (API_KEY) console.log("  Uploads need the x-api-key header");
    });
}

module.exports = { app, buildReading };
