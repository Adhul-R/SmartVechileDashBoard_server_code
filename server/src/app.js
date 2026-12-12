"use strict";

const express = require("express");
const cors = require("cors");

const { LatestReadings } = require("./services/latestReadings");
const { createLogger } = require("./logger");
const { requestContext } = require("./middleware/requestContext");
const { securityHeaders } = require("./middleware/securityHeaders");
const { rateLimit } = require("./middleware/rateLimit");
const { notFound, errorHandler } = require("./middleware/errors");
const { systemRouter } = require("./routes/system");
const { vehicleDataRouter } = require("./routes/vehicleData");

// Builds the Express app. Everything it needs is passed in, so the tests can
// make one with their own settings.
function createApp({ config, logger = createLogger(config.logLevel), store } = {}) {
    if (!config) throw new Error("createApp needs a config (see src/config.js)");
    const readings = store || new LatestReadings({
        maxVehicles: config.maxVehicles,
        staleAfterMs: config.staleAfterMs,
    });

    const app = express();

    app.disable("x-powered-by");
    // Render (and most hosts) sit behind one proxy: trust it for the client's IP
    app.set("trust proxy", 1);

    app.use(requestContext(logger));
    app.use(securityHeaders);
    app.use(cors({ origin: config.corsOrigin, methods: ["GET", "POST"] }));
    app.use(express.json({ limit: "10kb", strict: true }));

    // Health checks first, and never rate limited
    app.use(systemRouter({ store: readings }));

    const limiter = rateLimit({ perMinute: config.rateLimitPerMinute });
    app.use("/api", limiter, vehicleDataRouter({ config, store: readings }));

    app.use(notFound);
    app.use(errorHandler(logger));

    app.locals.store = readings;
    app.locals.stop = () => limiter.stop();
    return app;
}

module.exports = { createApp };
