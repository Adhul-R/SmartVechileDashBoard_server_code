"use strict";

// An error with an HTTP status. Throw it anywhere in a request; the error
// handler turns it into { success: false, message } with that status.
class HttpError extends Error {
    constructor(status, message, details) {
        super(message);
        this.name = "HttpError";
        this.status = status;
        if (details !== undefined) this.details = details;
    }
}

module.exports = { HttpError };
