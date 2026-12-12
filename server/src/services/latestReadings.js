"use strict";

// The latest reading of each vehicle, in memory only. Nothing is written to
// disk: a restart starts empty, and the app fills it again with its next
// upload (every 5 seconds while it's connected to the health unit).
//
// At most maxVehicles are kept; when full, the one that was updated longest
// ago makes room, so the server's memory can't grow without limit.

class LatestReadings {
    constructor({ maxVehicles = 100, staleAfterMs = 30000, clock = () => Date.now() } = {}) {
        this.maxVehicles = maxVehicles;
        this.staleAfterMs = staleAfterMs;
        this.clock = clock;
        this.byVehicle = new Map(); // insertion order = least recently updated first
    }

    save(reading) {
        // Delete first so the vehicle moves to the end (most recently updated)
        this.byVehicle.delete(reading.vehicleId);
        this.byVehicle.set(reading.vehicleId, reading);
        while (this.byVehicle.size > this.maxVehicles) {
            const oldest = this.byVehicle.keys().next().value;
            this.byVehicle.delete(oldest);
        }
        return this.withAge(reading);
    }

    get(vehicleId) {
        const reading = this.byVehicle.get(vehicleId);
        return reading ? this.withAge(reading) : null;
    }

    list() {
        return [...this.byVehicle.values()].reverse().map((r) => {
            const { vehicleId, lastUpdated, ageSeconds, isLive } = this.withAge(r);
            return { vehicleId, lastUpdated, ageSeconds, isLive };
        });
    }

    get size() {
        return this.byVehicle.size;
    }

    // How old the reading is, and whether it's recent enough to call live
    withAge(reading) {
        const ageMs = Math.max(0, this.clock() - Date.parse(reading.lastUpdated));
        return { ...reading, ageSeconds: Math.round(ageMs / 1000), isLive: ageMs <= this.staleAfterMs };
    }
}

module.exports = { LatestReadings };
