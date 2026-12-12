"use strict";

// One JSON object per line: easy to read in Render's log viewer and easy to
// search. Errors go to stderr, everything else to stdout.

const LEVELS = { error: 0, warn: 1, info: 2, debug: 3 };

function createLogger(level = "info", { silent = false } = {}) {
    const threshold = LEVELS[level] ?? LEVELS.info;

    function write(lvl, message, fields) {
        if (silent || LEVELS[lvl] > threshold) return;
        const line = JSON.stringify({ time: new Date().toISOString(), level: lvl, message, ...fields });
        (lvl === "error" ? process.stderr : process.stdout).write(line + "\n");
    }

    return {
        error: (message, fields = {}) => write("error", message, fields),
        warn: (message, fields = {}) => write("warn", message, fields),
        info: (message, fields = {}) => write("info", message, fields),
        debug: (message, fields = {}) => write("debug", message, fields),
    };
}

module.exports = { createLogger };
