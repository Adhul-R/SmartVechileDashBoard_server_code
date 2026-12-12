"use strict";

// All settings come from environment variables, read and checked once at
// start-up. A wrong value stops the server with a clear message instead of
// misbehaving later.

const DEFAULTS = Object.freeze({
    PORT: 3000,
    STALE_AFTER_SECONDS: 30,
    RATE_LIMIT_PER_MINUTE: 120,
    MAX_VEHICLES: 100,
    LOW_PERCENT: 20,
    LOG_LEVEL: "info",
    CORS_ORIGIN: "*",
    DEFAULT_VEHICLE_ID: "Vehicle_01",
});

const LOG_LEVELS = ["error", "warn", "info", "debug"];

function integer(env, name, min, max) {
    const raw = env[name];
    if (raw === undefined || raw === "") return DEFAULTS[name];
    const value = Number(raw);
    if (!Number.isInteger(value) || value < min || value > max) {
        throw new Error(`${name} must be a whole number from ${min} to ${max} (got "${raw}")`);
    }
    return value;
}

function oneOf(env, name, choices) {
    const raw = env[name];
    if (raw === undefined || raw === "") return DEFAULTS[name];
    if (!choices.includes(raw)) {
        throw new Error(`${name} must be one of ${choices.join(", ")} (got "${raw}")`);
    }
    return raw;
}

function loadConfig(env = process.env) {
    const apiKey = (env.API_KEY || "").trim();
    if (apiKey && apiKey.length < 8) {
        throw new Error("API_KEY must be at least 8 characters, or left empty");
    }

    return Object.freeze({
        nodeEnv: env.NODE_ENV || "development",
        port: integer(env, "PORT", 1, 65535),
        apiKey,
        staleAfterMs: integer(env, "STALE_AFTER_SECONDS", 1, 86400) * 1000,
        rateLimitPerMinute: integer(env, "RATE_LIMIT_PER_MINUTE", 1, 100000),
        maxVehicles: integer(env, "MAX_VEHICLES", 1, 100000),
        lowPercent: integer(env, "LOW_PERCENT", 0, 100),
        logLevel: oneOf(env, "LOG_LEVEL", LOG_LEVELS),
        corsOrigin: env.CORS_ORIGIN || DEFAULTS.CORS_ORIGIN,
        defaultVehicleId: DEFAULTS.DEFAULT_VEHICLE_ID,
    });
}

module.exports = { loadConfig, DEFAULTS, LOG_LEVELS };
