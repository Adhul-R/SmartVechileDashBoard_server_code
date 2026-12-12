"use strict";

// Turns an upload from the Android app into the reading the server serves.
// Checks every field; collects all the problems so the app sees them at once.
//
// Every value is optional (a sensor may be missing), but an upload must carry
// at least one fuel or battery value. Unknown fields are ignored.

const { HttpError } = require("../utils/httpError");

const VEHICLE_ID_PATTERN = /^[A-Za-z0-9_-]{1,40}$/;
const CHARGE_THRESHOLD_AMPS = 0.05;

// field -> [min, max]
const NUMBER_FIELDS = Object.freeze({
    fuelPercentage: [0, 100],
    fuelLitres: [0, 10000],
    soc: [0, 100],
    batteryPercentage: [0, 100], // older name for soc
    soh: [0, 100],
    voltage: [0, 100],
    current: [-100, 100], // amps, + while discharging, - while charging
    minutesLeft: [-1, 100000], // -1 means unknown
    cells: [1, 12],
});

const BOOLEAN_FIELDS = Object.freeze([
    "sohMeasured",
    "fuelSensorOk",
    "tankCalibrated",
    "batteryConnected",
    "currentSensorOk",
    "fuelLow",
    "batteryLow",
]);

const MEASUREMENT_FIELDS = ["fuelPercentage", "fuelLitres", "soc", "batteryPercentage", "voltage", "current"];

const round = (value, digits = 0) => (value === null ? null : Number(value.toFixed(digits)));

function parseUpload(body, defaultVehicleId) {
    if (body === null || typeof body !== "object" || Array.isArray(body)) {
        throw new HttpError(400, "The body must be a JSON object");
    }

    const errors = [];
    const numbers = {};
    const booleans = {};

    for (const [field, [min, max]] of Object.entries(NUMBER_FIELDS)) {
        const v = body[field];
        if (v === undefined || v === null) {
            numbers[field] = null;
        } else if (typeof v !== "number" || !Number.isFinite(v)) {
            errors.push(`${field} must be a number`);
        } else if (v < min || v > max) {
            errors.push(`${field} must be between ${min} and ${max}`);
        } else {
            numbers[field] = v;
        }
    }

    for (const field of BOOLEAN_FIELDS) {
        const v = body[field];
        if (v === undefined || v === null) booleans[field] = null;
        else if (typeof v !== "boolean") errors.push(`${field} must be true or false`);
        else booleans[field] = v;
    }

    let vehicleId = defaultVehicleId;
    if (body.vehicleId !== undefined && body.vehicleId !== null && body.vehicleId !== "") {
        if (typeof body.vehicleId !== "string" || !VEHICLE_ID_PATTERN.test(body.vehicleId)) {
            errors.push("vehicleId may only use letters, digits, _ and -, up to 40 characters");
        } else {
            vehicleId = body.vehicleId;
        }
    }

    let source = "Health unit via phone";
    if (body.source !== undefined && body.source !== null) {
        if (typeof body.source !== "string" || body.source.length > 80) {
            errors.push("source must be text, up to 80 characters");
        } else if (body.source.trim()) {
            source = body.source.trim();
        }
    }

    if (errors.length > 0) {
        throw new HttpError(400, errors.join("; "), errors);
    }
    if (MEASUREMENT_FIELDS.every((f) => numbers[f] === null)) {
        throw new HttpError(400, "The reading has no fuel or battery values");
    }

    return { vehicleId, numbers, booleans, source };
}

function chargingStatusFor(current) {
    if (current === null) return "Unknown";
    if (current > CHARGE_THRESHOLD_AMPS) return "Discharging";
    if (current < -CHARGE_THRESHOLD_AMPS) return "Charging";
    return "Idle";
}

// Upload (already parsed JSON) -> the reading that's kept and served.
// Throws HttpError(400) when the upload is wrong.
function buildReading(body, { defaultVehicleId = "Vehicle_01", lowPercent = 20, now = new Date() } = {}) {
    const { vehicleId, numbers: n, booleans: b, source } = parseUpload(body, defaultVehicleId);

    const soc = n.soc ?? n.batteryPercentage;
    const fuelLow = b.fuelLow === true || (n.fuelPercentage !== null && n.fuelPercentage <= lowPercent);
    const batteryLow = b.batteryLow === true || (soc !== null && soc <= lowPercent);

    return {
        vehicleId,

        batteryPercentage: round(soc),
        soc: round(soc, 1),
        dod: soc === null ? null : round(100 - soc, 1),
        soh: round(n.soh),
        sohMeasured: b.sohMeasured ?? false,
        voltage: round(n.voltage, 2),
        current: round(n.current, 3),
        cells: round(n.cells),
        minutesLeft: n.minutesLeft === null || n.minutesLeft < 0 ? null : Math.round(n.minutesLeft),
        chargingStatus: chargingStatusFor(n.current),

        fuelPercentage: round(n.fuelPercentage),
        fuelLitres: round(n.fuelLitres, 2),

        fuelSensorOk: b.fuelSensorOk,
        tankCalibrated: b.tankCalibrated,
        batteryConnected: b.batteryConnected,
        currentSensorOk: b.currentSensorOk,

        batteryAlert: soc === null ? "No reading" : batteryLow ? "Low Battery" : "Normal",
        fuelAlert: n.fuelPercentage === null ? "No reading" : fuelLow ? "Low Fuel" : "Normal",

        dataSource: source,
        lastUpdated: now.toISOString(),
    };
}

module.exports = { buildReading, chargingStatusFor, VEHICLE_ID_PATTERN };
