
const express = require("express");
const cors = require("cors");

const app = express();

app.use(cors());
app.use(express.json());

// Initial simulated vehicle readings
const vehicleData = {
    vehicleId: "Vehicle_01",

    batteryPercentage: 78,
    fuelPercentage: 60,
    current: 3.5,

    soc: 78,
    dod: 22,

    chargingStatus: "Discharging",

    batteryAlert: "Normal",
    fuelAlert: "Normal",

    dataSource: "Simulated",
    lastUpdated: new Date().toISOString()
};

// Calculate available parameters
function calculateParameters(data) {

    const soc = data.batteryPercentage;
    const dod = 100 - soc;

    let chargingStatus = "Idle";

    if (data.current > 0.05) {
        chargingStatus = "Discharging";
    }
    else if (data.current < -0.05) {
        chargingStatus = "Charging";
    }

    return {
        ...data,
        soc,
        dod,
        chargingStatus,

        batteryAlert:
            soc <= 20 ? "Low Battery" : "Normal",

        fuelAlert:
            data.fuelPercentage <= 20 ? "Low Fuel" : "Normal"
    };
}

// Home route
app.get("/", (req, res) => {
    res.send("Smart Vehicle Monitoring Server is Running!");
});

// API for Android application
app.get("/api/vehicle-data", (req, res) => {

    const result = calculateParameters(vehicleData);

    res.json({
        success: true,
        message: "Vehicle data retrieved successfully",
        data: result
    });

});

// Start server
const PORT = 3000;

app.listen(PORT, "0.0.0.0", () => {
    console.log("Smart Vehicle Server Started");
    console.log("Port: " + PORT);
    console.log("http://localhost:3000/");
    console.log("http://localhost:3000/api/vehicle-data");
});
