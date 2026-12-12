"use strict";

const express = require("express");
const { buildReading, VEHICLE_ID_PATTERN } = require("../services/readingValidator");
const { requireApiKey, requireJson } = require("../middleware/auth");
const { HttpError } = require("../utils/httpError");

// /api/vehicle-data and /api/vehicles
//
//   POST /api/vehicle-data                 the app uploads the health unit's reading
//   GET  /api/vehicle-data?vehicleId=...   the latest reading of one vehicle
//   GET  /api/vehicles                     the vehicles that have sent a reading
function vehicleDataRouter({ config, store }) {
    const router = express.Router();

    router.post("/vehicle-data", requireApiKey(config.apiKey), requireJson, (req, res) => {
        const reading = buildReading(req.body, {
            defaultVehicleId: config.defaultVehicleId,
            lowPercent: config.lowPercent,
        });
        const saved = store.save(reading);
        res.status(201).json({ success: true, message: "Reading saved", data: saved });
    });

    router.get("/vehicle-data", (req, res) => {
        const vehicleId = typeof req.query.vehicleId === "string" && req.query.vehicleId
            ? req.query.vehicleId
            : config.defaultVehicleId;
        if (!VEHICLE_ID_PATTERN.test(vehicleId)) {
            throw new HttpError(400, "vehicleId may only use letters, digits, _ and -, up to 40 characters");
        }

        const reading = store.get(vehicleId);
        if (!reading) {
            // The app shows this text as it is, so keep the "No readings yet" start
            throw new HttpError(404, "No readings yet: connect the app to the health unit over Bluetooth");
        }
        res.json({ success: true, message: "Vehicle data retrieved successfully", data: reading });
    });

    router.get("/vehicles", (req, res) => {
        res.json({ success: true, data: store.list() });
    });

    return router;
}

module.exports = { vehicleDataRouter };
