"use strict";

// Smart Vehicle Monitoring server: entry point.
//
// The health unit (ESP32) sends fuel and battery readings over Bluetooth to
// the Android app; the app uploads them here, and any phone can read them back.
// Only the latest reading of each vehicle is kept, in memory.
//
// The code is in src/:
//   config.js       settings from environment variables
//   app.js          the Express app
//   routes/         the endpoints
//   services/       checking uploads, keeping the latest readings
//   middleware/     request ids and logs, security, rate limit, errors

const { loadConfig } = require("./src/config");
const { createLogger } = require("./src/logger");
const { createApp } = require("./src/app");

function start() {
    let config;
    try {
        config = loadConfig();
    } catch (err) {
        console.error(`Configuration error: ${err.message}`);
        process.exit(1);
    }

    const logger = createLogger(config.logLevel);
    const app = createApp({ config, logger });

    const server = app.listen(config.port, "0.0.0.0", () => {
        logger.info("server started", {
            port: config.port,
            env: config.nodeEnv,
            uploadsNeedApiKey: Boolean(config.apiKey),
        });
    });

    // Longer than the load balancer's idle timeout, so it never reuses a
    // connection the server has just closed (which shows up as random 502s)
    server.keepAliveTimeout = 65_000;
    server.headersTimeout = 66_000;
    server.requestTimeout = 30_000;

    server.on("error", (err) => {
        logger.error("server could not start", { error: err.message, code: err.code });
        process.exit(1);
    });

    // Render sends SIGTERM before replacing the server on a deploy: finish
    // the requests in progress, then exit
    let stopping = false;
    function shutdown(signal, exitCode = 0) {
        if (stopping) return;
        stopping = true;
        logger.info("shutting down", { signal });
        app.locals.stop();
        server.close(() => {
            logger.info("stopped");
            process.exit(exitCode);
        });
        server.closeIdleConnections?.();
        setTimeout(() => {
            logger.warn("forced exit: requests still open after 10 s");
            process.exit(1);
        }, 10_000).unref();
    }
    process.on("SIGTERM", () => shutdown("SIGTERM"));
    process.on("SIGINT", () => shutdown("SIGINT"));

    // A bug is logged and the process exits, so the host restarts it cleanly
    // instead of leaving it running in an unknown state
    process.on("unhandledRejection", (reason) => {
        logger.error("unhandled promise rejection", { error: String(reason?.stack || reason) });
        shutdown("unhandledRejection", 1);
    });
    process.on("uncaughtException", (err) => {
        logger.error("uncaught exception", { error: err.message, stack: err.stack });
        shutdown("uncaughtException", 1);
    });

    return server;
}

if (require.main === module) start();

module.exports = { start };
