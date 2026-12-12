"use strict";

// Safe defaults for an API that only returns JSON. No extra package needed.
function securityHeaders(req, res, next) {
    res.set({
        "X-Content-Type-Options": "nosniff",
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
        "Cross-Origin-Resource-Policy": "cross-origin",
        // Readings change every few seconds: never serve a cached copy
        "Cache-Control": "no-store",
    });
    next();
}

module.exports = { securityHeaders };
