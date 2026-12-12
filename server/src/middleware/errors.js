"use strict";

const { HttpError } = require("../utils/httpError");

function notFound(req, res, next) {
    next(new HttpError(404, `No such endpoint: ${req.method} ${req.path}`));
}

// Every error becomes { success: false, message, requestId }. Unexpected
// errors are logged in full but never shown to the caller.
function errorHandler(logger) {
    // Express knows this is an error handler because it takes four arguments
    // eslint-disable-next-line no-unused-vars
    return (err, req, res, next) => {
        let status = 500;
        let message = "Server error";
        let details;

        if (err instanceof HttpError) {
            status = err.status;
            message = err.message;
            details = err.details;
        } else if (err.type === "entity.parse.failed") {
            status = 400;
            message = "The body isn't valid JSON";
        } else if (err.type === "entity.too.large") {
            status = 413;
            message = "The body is too large";
        } else if (Number.isInteger(err.status) && err.status >= 400 && err.status < 500) {
            status = err.status;
            message = err.expose ? err.message : "Bad request";
        }

        if (status >= 500) {
            logger.error("unexpected error", { requestId: req.id, error: err.message, stack: err.stack });
        }
        if (res.headersSent) return;

        const body = { success: false, message, requestId: req.id };
        if (details) body.errors = details;
        res.status(status).json(body);
    };
}

module.exports = { notFound, errorHandler };
