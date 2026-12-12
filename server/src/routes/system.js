"use strict";

const express = require("express");
const pkg = require("../../package.json");

// GET /        what this is
// GET /health  for Render's health check (and for you, to see it's up)
function systemRouter({ store, startedAt = new Date() }) {
    const router = express.Router();

    router.get("/", (req, res) => {
        res.json({
            success: true,
            name: "Smart Vehicle Monitoring server",
            version: pkg.version,
            endpoints: [
                "POST /api/vehicle-data",
                "GET /api/vehicle-data?vehicleId=Vehicle_01",
                "GET /api/vehicles",
                "GET /health",
            ],
        });
    });

    router.get("/health", (req, res) => {
        res.json({
            status: "ok",
            version: pkg.version,
            uptimeSeconds: Math.round(process.uptime()),
            startedAt: startedAt.toISOString(),
            vehicles: store.size,
        });
    });

    return router;
}

module.exports = { systemRouter };
