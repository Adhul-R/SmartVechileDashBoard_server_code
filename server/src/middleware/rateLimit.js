"use strict";

const { HttpError } = require("../utils/httpError");

// Limits each client (by IP address) to `perMinute` requests per minute.
// The app needs about 32 a minute (an upload every 5 s, a read every 3 s),
// so the default of 120 leaves plenty of room while stopping floods.
//
// Counts are kept in memory and cleared every minute.
function rateLimit({ perMinute, windowMs = 60_000, clock = () => Date.now() }) {
    const hits = new Map(); // ip -> { count, windowStart }

    const sweep = setInterval(() => {
        const now = clock();
        for (const [ip, entry] of hits) {
            if (now - entry.windowStart >= windowMs) hits.delete(ip);
        }
    }, windowMs);
    sweep.unref(); // never keeps the process alive on its own

    const middleware = (req, res, next) => {
        const now = clock();
        const ip = req.ip || "unknown";
        let entry = hits.get(ip);
        if (!entry || now - entry.windowStart >= windowMs) {
            entry = { count: 0, windowStart: now };
            hits.set(ip, entry);
        }
        entry.count += 1;

        const remaining = Math.max(0, perMinute - entry.count);
        const resetSeconds = Math.ceil((entry.windowStart + windowMs - now) / 1000);
        res.set("RateLimit-Limit", String(perMinute));
        res.set("RateLimit-Remaining", String(remaining));
        res.set("RateLimit-Reset", String(resetSeconds));

        if (entry.count > perMinute) {
            res.set("Retry-After", String(resetSeconds));
            return next(new HttpError(429, "Too many requests: try again in a minute"));
        }
        next();
    };

    middleware.stop = () => clearInterval(sweep);
    return middleware;
}

module.exports = { rateLimit };
