// Run with: npm test
const { test, before, after } = require("node:test");
const assert = require("node:assert");

let server, base;

before(async () => {
    process.env.API_KEY = "";
    const { app } = require("../server");
    await new Promise((resolve) => {
        server = app.listen(0, () => resolve());
    });
    base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const post = (body, headers = {}) =>
    fetch(`${base}/api/vehicle-data`, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...headers },
        body: typeof body === "string" ? body : JSON.stringify(body),
    });

// What the Android app sends after decoding the health unit's example packet
const example = {
    vehicleId: "Vehicle_01",
    fuelPercentage: 62.5,
    fuelLitres: 0.62,
    soc: 72.4,
    soh: 96,
    sohMeasured: true,
    voltage: 11.86,
    current: 0.42,
    minutesLeft: 330,
    cells: 3,
    fuelSensorOk: true,
    tankCalibrated: true,
    batteryConnected: true,
    currentSensorOk: true,
    fuelLow: false,
    batteryLow: false,
    source: "Health unit via Bluetooth",
};

test("no readings yet gives 404 with a message", async () => {
    const res = await fetch(`${base}/api/vehicle-data?vehicleId=Nobody`);
    assert.strictEqual(res.status, 404);
    const json = await res.json();
    assert.strictEqual(json.success, false);
});

test("an upload is saved and served back", async () => {
    const res = await post(example);
    assert.strictEqual(res.status, 201);

    const json = await (await fetch(`${base}/api/vehicle-data`)).json();
    assert.strictEqual(json.success, true);
    const d = json.data;
    assert.strictEqual(d.batteryPercentage, 72);
    assert.strictEqual(d.soc, 72.4);
    assert.strictEqual(d.dod, 27.6);
    assert.strictEqual(d.soh, 96);
    assert.strictEqual(d.fuelPercentage, 63);
    assert.strictEqual(d.fuelLitres, 0.62);
    assert.strictEqual(d.voltage, 11.86);
    assert.strictEqual(d.current, 0.42);
    assert.strictEqual(d.chargingStatus, "Discharging");
    assert.strictEqual(d.batteryAlert, "Normal");
    assert.strictEqual(d.fuelAlert, "Normal");
    assert.strictEqual(d.isLive, true);
    assert.strictEqual(d.dataSource, "Health unit via Bluetooth");
});

test("charging, low battery and low fuel", async () => {
    await post({ ...example, vehicleId: "Car_B", current: -0.6, soc: 15, fuelPercentage: 10, batteryLow: undefined, fuelLow: undefined });
    const d = (await (await fetch(`${base}/api/vehicle-data?vehicleId=Car_B`)).json()).data;
    assert.strictEqual(d.chargingStatus, "Charging");
    assert.strictEqual(d.batteryAlert, "Low Battery");
    assert.strictEqual(d.fuelAlert, "Low Fuel");
});

test("unknown values stay null, not zero", async () => {
    await post({ vehicleId: "Car_C", voltage: 0 });
    const d = (await (await fetch(`${base}/api/vehicle-data?vehicleId=Car_C`)).json()).data;
    assert.strictEqual(d.soc, null);
    assert.strictEqual(d.fuelPercentage, null);
    assert.strictEqual(d.chargingStatus, "Unknown");
    assert.strictEqual(d.batteryAlert, "No reading");
});

test("bad values are refused", async () => {
    assert.strictEqual((await post({ soc: 150 })).status, 400);
    assert.strictEqual((await post({ soc: "full" })).status, 400);
    assert.strictEqual((await post({ vehicleId: "bad id!" })).status, 400);
    assert.strictEqual((await post("{not json")).status, 400);
});

test("history keeps readings oldest first", async () => {
    await post({ ...example, vehicleId: "Car_D", soc: 80 });
    await post({ ...example, vehicleId: "Car_D", soc: 79 });
    const json = await (await fetch(`${base}/api/vehicle-data/history?vehicleId=Car_D`)).json();
    assert.strictEqual(json.count, 2);
    assert.deepStrictEqual(json.data.map((r) => r.soc), [80, 79]);
});

test("vehicles list and health check", async () => {
    const list = (await (await fetch(`${base}/api/vehicles`)).json()).data;
    assert.ok(list.some((v) => v.vehicleId === "Vehicle_01"));
    const health = await (await fetch(`${base}/health`)).json();
    assert.strictEqual(health.ok, true);
});
