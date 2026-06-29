/*
 * references.js — a searchable library of common reference quantities for
 * Fermi estimation. The "cheat sheet" you reach for when you need to know
 * how big a marble is or the population of a country.
 *
 * Each entry:
 *   label    : human name, e.g. "Marble (diameter)"
 *   value    : numeric magnitude in the given unit
 *   unit     : unit string understood by units.js (e.g. "cm", "m^3", "people")
 *   category : grouping for the picker
 *   note     : optional clarifying note
 *
 * Values are deliberately round, order-of-magnitude figures — this is for
 * estimation, not engineering.
 */

const REFERENCES = [
  // ---- Everyday object sizes ----
  { label: "Marble (diameter)", value: 1.5, unit: "cm", category: "Object sizes" },
  { label: "Golf ball (diameter)", value: 4.3, unit: "cm", category: "Object sizes" },
  { label: "Ping-pong ball (diameter)", value: 4, unit: "cm", category: "Object sizes" },
  { label: "Tennis ball (diameter)", value: 6.7, unit: "cm", category: "Object sizes" },
  { label: "Baseball (diameter)", value: 7.5, unit: "cm", category: "Object sizes" },
  { label: "Basketball (diameter)", value: 24, unit: "cm", category: "Object sizes" },
  { label: "Grain of rice (length)", value: 7, unit: "mm", category: "Object sizes" },
  { label: "Grain of sand (diameter)", value: 0.5, unit: "mm", category: "Object sizes" },
  { label: "Sugar cube (side)", value: 1.7, unit: "cm", category: "Object sizes" },
  { label: "Coin / quarter (diameter)", value: 2.4, unit: "cm", category: "Object sizes" },
  { label: "Credit card (long side)", value: 8.6, unit: "cm", category: "Object sizes" },
  { label: "Soda can (height)", value: 12, unit: "cm", category: "Object sizes" },
  { label: "Smartphone (length)", value: 15, unit: "cm", category: "Object sizes" },
  { label: "Book (spine thickness)", value: 3, unit: "cm", category: "Object sizes" },
  { label: "Brick (length)", value: 20, unit: "cm", category: "Object sizes" },
  { label: "Sheet of paper (long side)", value: 30, unit: "cm", category: "Object sizes" },

  // ---- Room & building dimensions ----
  { label: "Ceiling height (room)", value: 2.5, unit: "m", category: "Rooms & buildings" },
  { label: "Bedroom (length)", value: 4, unit: "m", category: "Rooms & buildings" },
  { label: "Bedroom (width)", value: 3, unit: "m", category: "Rooms & buildings" },
  { label: "Bedroom (floor area)", value: 12, unit: "m^2", category: "Rooms & buildings" },
  { label: "Living room (floor area)", value: 25, unit: "m^2", category: "Rooms & buildings" },
  { label: "Average house (floor area)", value: 150, unit: "m^2", category: "Rooms & buildings" },
  { label: "Door (height)", value: 2, unit: "m", category: "Rooms & buildings" },
  { label: "Door (width)", value: 0.9, unit: "m", category: "Rooms & buildings" },
  { label: "Story / floor (height)", value: 3.5, unit: "m", category: "Rooms & buildings" },
  { label: "Classroom (floor area)", value: 60, unit: "m^2", category: "Rooms & buildings" },
  { label: "Basketball court (area)", value: 420, unit: "m^2", category: "Rooms & buildings" },
  { label: "Football field (area)", value: 7140, unit: "m^2", category: "Rooms & buildings" },
  { label: "City block (side)", value: 100, unit: "m", category: "Rooms & buildings" },

  // ---- Vehicles & large objects ----
  { label: "Car (length)", value: 4.5, unit: "m", category: "Vehicles" },
  { label: "Car (interior volume)", value: 3, unit: "m^3", category: "Vehicles" },
  { label: "School bus (interior volume)", value: 60, unit: "m^3", category: "Vehicles" },
  { label: "Shipping container (volume)", value: 38, unit: "m^3", category: "Vehicles" },
  { label: "Bus (length)", value: 12, unit: "m", category: "Vehicles" },
  { label: "Olympic pool (volume)", value: 2500, unit: "m^3", category: "Vehicles" },
  { label: "Bathtub (volume)", value: 150, unit: "L", category: "Vehicles" },

  // ---- Human body ----
  { label: "Adult height", value: 1.7, unit: "m", category: "Human body" },
  { label: "Adult mass", value: 70, unit: "kg", category: "Human body" },
  { label: "Hand width", value: 9, unit: "cm", category: "Human body" },
  { label: "Foot length", value: 28, unit: "cm", category: "Human body" },
  { label: "Resting heart rate", value: 70, unit: "1/min", category: "Human body", note: "beats per minute" },
  { label: "Breathing rate", value: 15, unit: "1/min", category: "Human body", note: "breaths per minute" },
  { label: "Hair density (scalp)", value: 150, unit: "1/cm^2", category: "Human body" },
  { label: "Blood volume", value: 5, unit: "L", category: "Human body" },
  { label: "Lifespan", value: 75, unit: "years", category: "Human body" },

  // ---- Populations ----
  { label: "World population", value: 8e9, unit: "people", category: "Populations" },
  { label: "USA population", value: 3.3e8, unit: "people", category: "Populations" },
  { label: "India population", value: 1.4e9, unit: "people", category: "Populations" },
  { label: "China population", value: 1.4e9, unit: "people", category: "Populations" },
  { label: "EU population", value: 4.5e8, unit: "people", category: "Populations" },
  { label: "Large city population", value: 5e6, unit: "people", category: "Populations" },
  { label: "Mid-size city population", value: 5e5, unit: "people", category: "Populations" },
  { label: "Small town population", value: 2e4, unit: "people", category: "Populations" },
  { label: "People per household", value: 2.5, unit: "people", category: "Populations" },

  // ---- Time ----
  { label: "Seconds in a year", value: 3.15e7, unit: "s", category: "Time", note: "≈ π × 10^7" },
  { label: "Hours in a year", value: 8760, unit: "h", category: "Time" },
  { label: "Days in a year", value: 365, unit: "days", category: "Time" },
  { label: "Minutes in a day", value: 1440, unit: "min", category: "Time" },
  { label: "Working hours per year", value: 2000, unit: "h", category: "Time", note: "~40 h/wk × 50 wk" },
  { label: "Working days per year", value: 250, unit: "days", category: "Time" },
  { label: "Waking hours per day", value: 16, unit: "h", category: "Time" },

  // ---- Speeds & rates ----
  { label: "Walking speed", value: 5, unit: "km/h", category: "Speeds & rates" },
  { label: "Running speed", value: 12, unit: "km/h", category: "Speeds & rates" },
  { label: "Car (city) speed", value: 40, unit: "km/h", category: "Speeds & rates" },
  { label: "Car (highway) speed", value: 100, unit: "km/h", category: "Speeds & rates" },
  { label: "Airliner cruise speed", value: 900, unit: "km/h", category: "Speeds & rates" },
  { label: "Speed of sound (air)", value: 340, unit: "m/s", category: "Speeds & rates" },
  { label: "Typing speed", value: 40, unit: "1/min", category: "Speeds & rates", note: "words per minute" },

  // ---- Physics & chemistry constants ----
  { label: "Avogadro's number", value: 6.02e23, unit: "1/mol", category: "Physics & chemistry" },
  { label: "Water density", value: 1000, unit: "kg/m^3", category: "Physics & chemistry" },
  { label: "Air density (sea level)", value: 1.2, unit: "kg/m^3", category: "Physics & chemistry" },
  { label: "Graphite/steel density", value: 2000, unit: "kg/m^3", category: "Physics & chemistry", note: "graphite ~2000, steel ~8000" },
  { label: "Earth radius", value: 6.4e6, unit: "m", category: "Physics & chemistry" },
  { label: "Earth circumference", value: 4e7, unit: "m", category: "Physics & chemistry" },
  { label: "Gravity (g)", value: 9.8, unit: "m/s^2", category: "Physics & chemistry" },
  { label: "Molar mass of carbon", value: 12, unit: "g/mol", category: "Physics & chemistry" },
  { label: "Molar mass of water", value: 18, unit: "g/mol", category: "Physics & chemistry" },

  // ---- Money (rough, USD) ----
  { label: "US median household income / yr", value: 75000, unit: "$", category: "Money" },
  { label: "Minimum wage (hourly, rough)", value: 12, unit: "$", category: "Money" },
  { label: "Cup of coffee (price)", value: 4, unit: "$", category: "Money" },
  { label: "Restaurant meal (price)", value: 20, unit: "$", category: "Money" },
  { label: "New car (price)", value: 35000, unit: "$", category: "Money" },
  { label: "US GDP", value: 2.7e13, unit: "$", category: "Money" },
];

// group helper
function referencesByCategory() {
  const map = {};
  for (const r of REFERENCES) {
    (map[r.category] = map[r.category] || []).push(r);
  }
  return map;
}

// case-insensitive search across label + category + note
function searchReferences(query) {
  const q = (query || "").trim().toLowerCase();
  if (!q) return REFERENCES;
  return REFERENCES.filter((r) =>
    (r.label + " " + r.category + " " + (r.note || "")).toLowerCase().includes(q)
  );
}

const REFLIB = { REFERENCES, referencesByCategory, searchReferences };

if (typeof window !== "undefined") window.REFLIB = REFLIB;
if (typeof module !== "undefined" && module.exports) module.exports = REFLIB;
