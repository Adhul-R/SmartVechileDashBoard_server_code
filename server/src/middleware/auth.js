"use strict";

const crypto = require("node:crypto");
const { HttpError } = require("../utils/httpError");

// When API_KEY is set, the request must send it in the x-api-key header.
// Compared in constant time so the key can't be guessed from response times.
function requireApiKey(apiKey) {
    if (!apiKey) return (req, res, next) => next();

    const expected = crypto.createHash("sha256").update(apiKey).digest();
    return (req, res, next) => {
        const sent = req.get("x-api-key") || "";
        const actual = crypto.createHash("sha256").update(sent).digest();
        if (!crypto.timingSafeEqual(expected, actual)) {
            return next(new HttpError(401, "Wrong or missing x-api-key"));
        }
        next();
    };
}

// Uploads must say they're JSON
function requireJson(req, res, next) {
    if (!req.is("application/json")) {
        return next(new HttpError(415, "Send the reading as JSON (Content-Type: application/json)"));
    }
    next();
}

module.exports = { requireApiKey, requireJson };
