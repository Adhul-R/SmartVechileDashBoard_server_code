"use strict";

const { loadConfig } = require("../src/config");
const { createLogger } = require("../src/logger");
const { createApp } = require("../src/app");

// Starts the app on a free port with the given settings; returns helpers.
async function startTestServer(env = {}) {
    const config = loadConfig({ NODE_ENV: "test", ...env });
    const app = createApp({ config, logger: createLogger("error", { silent: true }) });
    const server = await new Promise((resolve) => {
        const s = app.listen(0, "127.0.0.1", () => resolve(s));
    });
    const base = `http://127.0.0.1:${server.address().port}`;

    return {
        app,
        base,
        get: (path, headers = {}) => fetch(base + path, { headers }),
        post: (body, headers = {}) =>
            fetch(`${base}/api/vehicle-data`, {
                method: "POST",
                headers: { "Content-Type": "application/json", ...headers },
                body: typeof body === "string" ? body : JSON.stringify(body),
            }),
        close: () =>
            new Promise((resolve) => {
                app.locals.stop();
                server.close(resolve);
            }),
    };
}

// What the Android app uploads after decoding the health unit's example packet
// (01 1F 71 02 3E 00 54 2E A4 01 D4 02 60 03 4A 01)
const exampleUpload = Object.freeze({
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
});

module.exports = { startTestServer, exampleUpload };
