"use strict";

// The endpoints, as the Android app and Render use them. Run: npm test

const { describe, test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { startTestServer, exampleUpload } = require("./helpers");

describe("reading and uploading", () => {
    let srv;
    before(async () => { srv = await startTestServer(); });
    after(() => srv.close());

    test("before any upload, the app gets 404 with a 'No readings yet' message", async () => {
        const res = await srv.get("/api/vehicle-data");
        assert.equal(res.status, 404);
        const body = await res.json();
        assert.equal(body.success, false);
        assert.match(body.message, /^No readings yet/); // the app checks this start
    });

    test("an upload is saved and worked out like the app does", async () => {
        const res = await srv.post(exampleUpload);
        assert.equal(res.status, 201);
        const { success, data } = await res.json();
        assert.equal(success, true);
        assert.equal(data.batteryPercentage, 72);
        assert.equal(data.soc, 72.4);
        assert.equal(data.dod, 27.6);
        assert.equal(data.fuelPercentage, 63);
        assert.equal(data.fuelLitres, 0.62);
        assert.equal(data.chargingStatus, "Discharging");
        assert.equal(data.batteryAlert, "Normal");
        assert.equal(data.fuelAlert, "Normal");
        assert.equal(data.isLive, true);
    });

    test("the app reads back the latest reading", async () => {
        await srv.post({ ...exampleUpload, soc: 15, fuelPercentage: 50 });
        const res = await srv.get("/api/vehicle-data?vehicleId=Vehicle_01");
        assert.equal(res.status, 200);
        const { data } = await res.json();
        assert.equal(data.batteryPercentage, 15);
        assert.equal(data.batteryAlert, "Low Battery");
        assert.equal(data.dataSource, "Health unit via Bluetooth");
        assert.equal(typeof data.ageSeconds, "number");
    });

    test("without vehicleId, the default Vehicle_01 is used both ways", async () => {
        const { vehicleId, ...noId } = exampleUpload;
        assert.equal(vehicleId, "Vehicle_01");
        assert.equal((await srv.post(noId)).status, 201);
        assert.equal((await srv.get("/api/vehicle-data")).status, 200);
    });

    test("vehicles are kept apart, and listed", async () => {
        await srv.post({ ...exampleUpload, vehicleId: "Bike_2", soc: 90 });
        const bike = await (await srv.get("/api/vehicle-data?vehicleId=Bike_2")).json();
        assert.equal(bike.data.batteryPercentage, 90);
        const list = await (await srv.get("/api/vehicles")).json();
        assert.deepEqual(list.data.map((v) => v.vehicleId).sort(), ["Bike_2", "Vehicle_01"]);
    });

    test("a strange vehicleId in a read is refused", async () => {
        assert.equal((await srv.get("/api/vehicle-data?vehicleId=..%2Fetc")).status, 400);
    });
});

describe("refusing bad uploads", () => {
    let srv;
    before(async () => { srv = await startTestServer(); });
    after(() => srv.close());

    test("wrong types and out-of-range values: 400, listing every problem", async () => {
        const res = await srv.post({ fuelPercentage: "full", soc: 150, fuelLow: "yes" });
        assert.equal(res.status, 400);
        const body = await res.json();
        assert.equal(body.success, false);
        assert.equal(body.errors.length, 3);
        assert.ok(body.requestId);
    });

    test("a reading with no fuel or battery values: 400", async () => {
        const res = await srv.post({ vehicleId: "Vehicle_01", cells: 3 });
        assert.equal(res.status, 400);
        assert.match((await res.json()).message, /no fuel or battery values/);
    });

    test("broken JSON: 400", async () => {
        assert.equal((await srv.post("{not json")).status, 400);
    });

    test("not a JSON object: 400", async () => {
        assert.equal((await srv.post("[1,2]")).status, 400);
    });

    test("not sent as JSON: 415", async () => {
        const res = await fetch(`${srv.base}/api/vehicle-data`, { method: "POST", body: "soc=50" });
        assert.equal(res.status, 415);
    });

    test("too large: 413", async () => {
        const res = await srv.post({ soc: 50, padding: "x".repeat(20_000) });
        assert.equal(res.status, 413);
    });

    test("nothing was saved by the refused uploads", async () => {
        assert.equal((await srv.get("/api/vehicle-data")).status, 404);
    });

    test("unknown endpoint: 404 JSON", async () => {
        const res = await srv.get("/api/nothing-here");
        assert.equal(res.status, 404);
        assert.equal((await res.json()).success, false);
    });
});

describe("API key", () => {
    let srv;
    before(async () => { srv = await startTestServer({ API_KEY: "test-secret-123" }); });
    after(() => srv.close());

    test("uploads without it, or with the wrong one, are refused", async () => {
        assert.equal((await srv.post(exampleUpload)).status, 401);
        assert.equal((await srv.post(exampleUpload, { "x-api-key": "wrong" })).status, 401);
    });

    test("uploads with it are saved; reading needs no key", async () => {
        assert.equal((await srv.post(exampleUpload, { "x-api-key": "test-secret-123" })).status, 201);
        assert.equal((await srv.get("/api/vehicle-data")).status, 200);
    });
});

describe("rate limit", () => {
    let srv;
    before(async () => { srv = await startTestServer({ RATE_LIMIT_PER_MINUTE: "5" }); });
    after(() => srv.close());

    test("over the limit gives 429 with Retry-After; health checks aren't limited", async () => {
        for (let i = 0; i < 5; i++) await srv.get("/api/vehicles");
        const res = await srv.get("/api/vehicles");
        assert.equal(res.status, 429);
        assert.ok(Number(res.headers.get("retry-after")) > 0);
        assert.equal((await srv.get("/health")).status, 200);
    });
});

describe("health and headers", () => {
    let srv;
    before(async () => { srv = await startTestServer(); });
    after(() => srv.close());

    test("/health answers ok", async () => {
        const res = await srv.get("/health");
        assert.equal(res.status, 200);
        const body = await res.json();
        assert.equal(body.status, "ok");
        assert.equal(typeof body.uptimeSeconds, "number");
    });

    test("/ lists the endpoints", async () => {
        const body = await (await srv.get("/")).json();
        assert.ok(body.endpoints.includes("POST /api/vehicle-data"));
    });

    test("security headers, no caching, a request id, no X-Powered-By", async () => {
        const res = await srv.get("/api/vehicles");
        assert.equal(res.headers.get("x-content-type-options"), "nosniff");
        assert.equal(res.headers.get("cache-control"), "no-store");
        assert.ok(res.headers.get("x-request-id"));
        assert.equal(res.headers.get("x-powered-by"), null);
    });

    test("a caller's own request id is kept", async () => {
        const res = await srv.get("/health", { "x-request-id": "phone-123" });
        assert.equal(res.headers.get("x-request-id"), "phone-123");
    });
});
