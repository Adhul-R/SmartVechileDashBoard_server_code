"use strict";

// The parts on their own: settings, checking uploads, keeping readings.

const { test } = require("node:test");
const assert = require("node:assert/strict");
const { loadConfig } = require("../src/config");
const { buildReading, chargingStatusFor } = require("../src/services/readingValidator");
const { LatestReadings } = require("../src/services/latestReadings");
const { HttpError } = require("../src/utils/httpError");

test("config: defaults with nothing set", () => {
    const c = loadConfig({});
    assert.equal(c.port, 3000);
    assert.equal(c.apiKey, "");
    assert.equal(c.staleAfterMs, 30000);
    assert.equal(c.rateLimitPerMinute, 120);
    assert.ok(Object.isFrozen(c));
});

test("config: Render's PORT is used", () => {
    assert.equal(loadConfig({ PORT: "10000" }).port, 10000);
});

test("config: wrong values stop the server with a clear message", () => {
    assert.throws(() => loadConfig({ PORT: "abc" }), /PORT must be a whole number/);
    assert.throws(() => loadConfig({ STALE_AFTER_SECONDS: "0" }), /STALE_AFTER_SECONDS/);
    assert.throws(() => loadConfig({ API_KEY: "short" }), /at least 8 characters/);
    assert.throws(() => loadConfig({ LOG_LEVEL: "loud" }), /LOG_LEVEL must be one of/);
});

test("reading: charging status from the current", () => {
    assert.equal(chargingStatusFor(null), "Unknown");
    assert.equal(chargingStatusFor(0.42), "Discharging");
    assert.equal(chargingStatusFor(-0.6), "Charging");
    assert.equal(chargingStatusFor(0.01), "Idle");
});

test("reading: older batteryPercentage name still works", () => {
    const r = buildReading({ batteryPercentage: 55 });
    assert.equal(r.soc, 55);
    assert.equal(r.vehicleId, "Vehicle_01");
});

test("reading: the health unit's low flags win even above LOW_PERCENT", () => {
    const r = buildReading({ soc: 50, fuelPercentage: 60, batteryLow: true, fuelLow: true });
    assert.equal(r.batteryAlert, "Low Battery");
    assert.equal(r.fuelAlert, "Low Fuel");
});

test("reading: missing values are null, never 0", () => {
    const r = buildReading({ fuelPercentage: 40 });
    assert.equal(r.soc, null);
    assert.equal(r.batteryPercentage, null);
    assert.equal(r.batteryAlert, "No reading");
    assert.equal(r.minutesLeft, null);
});

test("reading: minutesLeft -1 (unknown from the unit) becomes null", () => {
    assert.equal(buildReading({ soc: 50, minutesLeft: -1 }).minutesLeft, null);
});

test("reading: NaN-like and wrong values are refused", () => {
    assert.throws(() => buildReading({ soc: "50" }), HttpError);
    assert.throws(() => buildReading({ soc: 50, vehicleId: "a b" }), /vehicleId/);
    assert.throws(() => buildReading(null), /JSON object/);
});

test("store: keeps only the latest per vehicle", () => {
    const store = new LatestReadings();
    store.save(buildReading({ soc: 10 }));
    store.save(buildReading({ soc: 20 }));
    assert.equal(store.size, 1);
    assert.equal(store.get("Vehicle_01").soc, 20);
});

test("store: when full, the vehicle updated longest ago makes room", () => {
    const store = new LatestReadings({ maxVehicles: 2 });
    store.save(buildReading({ soc: 1, vehicleId: "A" }));
    store.save(buildReading({ soc: 2, vehicleId: "B" }));
    store.save(buildReading({ soc: 3, vehicleId: "A" })); // A is now the newest
    store.save(buildReading({ soc: 4, vehicleId: "C" })); // B goes
    assert.equal(store.get("B"), null);
    assert.ok(store.get("A") && store.get("C"));
});

test("store: a reading goes stale after STALE_AFTER_SECONDS", () => {
    let now = Date.parse("2026-12-13T00:00:00Z");
    const store = new LatestReadings({ staleAfterMs: 30000, clock: () => now });
    store.save(buildReading({ soc: 50 }, { now: new Date(now) }));
    assert.equal(store.get("Vehicle_01").isLive, true);
    now += 31000;
    const r = store.get("Vehicle_01");
    assert.equal(r.isLive, false);
    assert.equal(r.ageSeconds, 31);
});
