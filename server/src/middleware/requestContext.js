"use strict";

const crypto = require("node:crypto");

// Gives every request an id (sent back as X-Request-Id, and in error replies)
// and logs one line when it finishes. Health checks aren't logged: Render
// calls /health every few seconds.
function requestContext(logger) {
    return (req, res, next) => {
        const incoming = req.get("x-request-id");
        req.id = incoming && /^[\w-]{1,64}$/.test(incoming) ? incoming : crypto.randomUUID();
        res.set("X-Request-Id", req.id);

        const started = process.hrtime.bigint();
        // The full path: inside a router, req.path loses the mount point
        const path = (req.originalUrl || req.url).split("?")[0];
        res.on("finish", () => {
            if (path === "/health") return;
            const ms = Number(process.hrtime.bigint() - started) / 1e6;
            const fields = {
                requestId: req.id,
                method: req.method,
                path,
                status: res.statusCode,
                ms: Math.round(ms * 10) / 10,
                ip: req.ip,
            };
            // Warn only where someone may be misusing the API; a 404 before
            // the first upload or a typo in a reading is normal traffic
            if (res.statusCode >= 500) logger.error("request failed", fields);
            else if ([401, 403, 429].includes(res.statusCode)) logger.warn("request refused", fields);
            else logger.info("request", fields);
        });
        next();
    };
}

module.exports = { requestContext };
