// Tests for the unit engine, unit-aware calculator, and grouped chain scoring.
// Run: node test_units.js
const U = require("./units.js");
const E = require("./engine.js");
const PROBLEMS = require("./problems.js");

let pass = 0,
  fail = 0;
function ok(name, cond) {
  if (cond) pass++;
  else {
    fail++;
    console.log("FAIL  " + name);
  }
}
function approx(a, b, rel = 1e-3) {
  if (a == null || b == null) return false;
  return Math.abs(a - b) <= rel * Math.max(1, Math.abs(a), Math.abs(b));
}

// ---- unit parsing ----
ok("parse m", U.parseUnit("m").ok && U.parseUnit("m").dim[0] === 1);
ok("parse m^3 dim", U.parseUnit("m^3").dim[0] === 3);
ok("parse km/h dims", (() => {
  const p = U.parseUnit("km/h");
  return p.dim[0] === 1 && p.dim[2] === -1;
})());
ok("parse kg*m/s^2 (force)", (() => {
  const p = U.parseUnit("kg*m/s^2");
  return p.dim[0] === 1 && p.dim[1] === 1 && p.dim[2] === -2;
})());
ok("parse dimensionless tag people", (() => {
  const p = U.parseUnit("people");
  return p.ok && p.tag === "people" && U.dimString(p.dim) === "dimensionless";
})());
ok("unknown unit flagged", U.parseUnit("zorkmids^2").ok === true); // treated as tag
ok("blank unit ok", U.parseUnit("").ok && U.dimString(U.parseUnit("").dim) === "dimensionless");

// ---- conversions ----
ok("12 ft -> m", approx(U.convert(12, "ft", "m").value, 3.6576));
ok("2.5 cm -> m", approx(U.convert(2.5, "cm", "m").value, 0.025));
ok("1 mile -> km", approx(U.convert(1, "mi", "km").value, 1.60934));
ok("1 m^3 -> L", approx(U.convert(1, "m^3", "L").value, 1000));
ok("1 hr -> s", approx(U.convert(1, "hr", "s").value, 3600));
ok("1 kg -> lb", approx(U.convert(1, "kg", "lb").value, 2.2046));
ok("incompatible m -> kg fails", U.convert(1, "m", "kg").ok === false);

// ---- quantity math ----
ok("qMul areas", (() => {
  const a = U.quantity(3, "m");
  const b = U.quantity(4, "m");
  const c = U.qMul(a, b);
  return approx(c.value, 12) && c.dim[0] === 2; // 12 m^2
})());
ok("qAddSub same dim ok", (() => {
  const r = U.qAddSub(U.quantity(2, "m"), U.quantity(3, "m"), false);
  return r.ok && approx(r.q.value, 5);
})());
ok("qAddSub diff dim warns", (() => {
  const r = U.qAddSub(U.quantity(2, "m"), U.quantity(3, "s"), false);
  return r.ok === false && r.warning != null;
})());

// ---- evalCalc: plain ----
ok("calc plain arithmetic", approx(E.evalCalc("3e6 / 24 * 0.05").value, 6250));
// ---- evalCalc: conversion ----
ok("calc '12 ft to m'", approx(E.evalCalc("12 ft to m").value, 3.6576));
ok("calc '3 m^3 in L'", approx(E.evalCalc("3 m^3 in L").value, 3000));
ok("calc '100 km/h to m/s'", approx(E.evalCalc("100 km/h to m/s").value, 27.78, 1e-2));
ok("calc convert reports unit", E.evalCalc("12 ft to m").unitStr === "m");
ok("calc incompatible convert errors", E.evalCalc("5 kg to m").error != null);
// ---- evalCalc: unit-carrying product ----
ok("calc '12 ft * 8 ft * 9 ft' volume", (() => {
  const r = E.evalCalc("12 ft * 8 ft * 9 ft");
  // 12*8*9 ft^3 = 864 ft^3 = 24.47 m^3 (SI base)
  return approx(r.value, 24.466, 1e-2);
})());
ok("calc unit product keeps dim string", E.evalCalc("3 m * 4 m").unitStr === "m^2");

// ---- grouped, unit-aware chain scoring ----
// Reproduce golf-balls-in-a-bus using a GROUP for the bus volume:
//   group (mul): 12 m * 2.5 m * 2 m  = 60 m^3
//   then / (golf ball volume) and * packing factor.
const golf = PROBLEMS.find((p) => p.id === "golf-balls-bus");
const rows = [
  {
    kind: "group",
    label: "Bus volume",
    op: "mul",
    groupOp: "mul",
    rows: [
      { label: "length", value: 12, unit: "m", op: "mul" },
      { label: "width", value: 2.5, unit: "m", op: "mul" },
      { label: "height", value: 2, unit: "m", op: "mul" },
    ],
  },
  { label: "golf ball volume", value: 6.4e-5, unit: "m^3", op: "div" },
  { label: "packing factor", value: 0.55, unit: "", op: "mul" },
];
const evalRes = E.evalWorksheet(rows);
ok("worksheet group evaluates", !evalRes.empty);
// 60 / 6.4e-5 * 0.55 ≈ 5.16e5 (dimensionless count)
ok("grouped chain value ~5e5", approx(evalRes.value, 515625, 0.05));
ok("grouped chain dimensionless", U.dimString(evalRes.quantity.dim) === "dimensionless");

const sc = E.scoreChainV2(rows, golf);
ok("scoreChainV2 not empty", sc.empty !== true);
ok("scoreChainV2 within tolerance", sc.ordersOff <= (golf.tolerance ?? 1));
ok("scoreChainV2 verdict good/excellent", ["good", "excellent"].includes(sc.verdict));
ok("scoreChainV2 produces diagnostics", Array.isArray(sc.diagnostics) && sc.diagnostics.length >= 1);

// A chain whose units combine wrong should warn but still score.
const wrongUnits = [
  { label: "pop", value: 3e6, unit: "people", op: "mul" },
  { label: "length", value: 5, unit: "m", op: "mul" },
];
const scWrong = E.scoreChainV2(wrongUnits, { answer: 1e6, unit: "people", tolerance: 1 });
ok("wrong-unit chain still returns", scWrong.empty !== true);

// physical-answer problem: lifetime walking distance (answer in 'laps', dimensionless),
// but check a physical one — library shelf length answer is in km.
const lib = PROBLEMS.find((p) => p.id === "library-books-shelf-length");
const libRows = [
  { label: "books", value: 1e6, unit: "books", op: "mul" },
  { label: "spine thickness", value: 3, unit: "cm", op: "mul" },
];
// 1e6 * 3 cm = 3e6 cm = 3e4 m = 30 km. answerUnit should convert.
const libScore = E.scoreChainV2(libRows, { ...lib, answerUnit: "km" });
ok("physical-answer chain converts to km", approx(libScore.product, 30, 0.2));
ok("physical-answer chain scores well", libScore.ordersOff <= 1);

// ---- references library ----
const REF = require("./references.js");
ok("references search marble", REF.searchReferences("marble").length >= 1);
ok("references search empty returns all", REF.searchReferences("").length === REF.REFERENCES.length);
ok("references grouped", Object.keys(REF.referencesByCategory()).length >= 5);
ok("every reference has a known unit or tag", REF.REFERENCES.every((r) => U.unitKnown(r.unit)));

// ---- diagnosis: magnitude scaling + smart alignment (regression) ----
// The "20 million" / NYC-shoes bugs: leaves must be UNIT-SCALED, and factors
// must align by best-fit (label + value), not by raw index.
const shoeProblem = {
  answer: 5e3,
  unit: "km",
  tolerance: 1,
  steps: [
    { label: "Population of New York City", value: 8.3e6, unit: "people", op: "mul" },
    { label: "Items per person", value: 2, unit: "", op: "mul" },
    { label: "Number of items", value: 1.7e7, unit: "items", op: "sub" },
    { label: "Length per item", value: 0.28, unit: "m", op: "mul" },
    { label: "Total length", value: 4.6e6, unit: "m", op: "sub" },
    { label: "Meters per km", value: 1000, unit: "m/km", op: "div" },
    { label: "Length in km", value: 5e3, unit: "km", op: "sub" },
  ],
};
const shoeRows = [
  { label: "New York Population", value: 10, unit: "million", op: "mul" },
  { label: "Shoe size", value: 1, unit: "ft", op: "mul" },
];
const leaves = E.worksheetLeaves(shoeRows);
ok("leaf value is unit-scaled (10 million -> 1e7)", approx(leaves[0].value, 1e7, 0.01));
ok("leaf value is unit-scaled (1 ft -> 0.3048 m)", approx(leaves[1].value, 0.3048, 0.01));
const shoeScore = E.scoreChainV2(shoeRows, shoeProblem);
const byUser = {};
shoeScore.diagnostics.forEach((d) => {
  if (d.userLabel) byUser[d.userLabel] = d;
});
ok(
  "population factor aligns to NYC population (not items/person)",
  byUser["New York Population"] &&
    /population/i.test(byUser["New York Population"].refLabel || "")
);
ok(
  "population diagnosis is within ~0.5 OOM (magnitude applied)",
  byUser["New York Population"] && byUser["New York Population"].ordersOff <= 0.5
);
ok(
  "shoe size aligns to length-per-item (not items/person)",
  byUser["Shoe size"] && /length/i.test(byUser["Shoe size"].refLabel || "")
);
ok(
  "skipped reference factors flagged as missing",
  shoeScore.diagnostics.some((d) => d.status === "missing" && /items per person/i.test(d.refLabel || ""))
);
ok("final estimate still excellent", shoeScore.ordersOff <= 0.6);

// running estimate (answerView) must agree with the scored estimate, even when
// the SI base differs from the answer unit (e.g. m^3 base vs L answer).
const waterProblem = { answer: 8e6, unit: "L", tolerance: 1, steps: [] };
const waterRows = [
  { label: "population of LA", value: 1, unit: "million", op: "mul" }, // 1e6
  { label: "water drunk", value: 1, unit: "L", op: "mul" }, // 1 L
];
const wsRes = E.evalWorksheet(waterRows);
const view = E.answerView(wsRes.value, wsRes.quantity, waterProblem);
const waterScore = E.scoreChainV2(waterRows, waterProblem);
ok("running estimate shown in answer unit (L not m^3)", view.unitLabel === "L");
ok("running estimate value matches scored value", approx(view.value, waterScore.product, 1e-6));
ok("running estimate value is 1e6 L", approx(view.value, 1e6, 1e-6));

// capital-L volume units must be real units (regression: mL was a dead tag)
ok("mL is a known volume unit", approx(U.quantity(1, "mL").value, 1e-6, 1e-9));
ok("cL/dL/kL known", U.unitKnown("cL") && U.unitKnown("dL") && U.unitKnown("kL"));
const chatgpt = PROBLEMS.find((p) => p.id === "chatgpt-water-day");
ok("topical ChatGPT-water problem exists", !!chatgpt);
const cgScore = E.scoreChainV2(
  [
    { label: "queries/day", value: 1, unit: "billion", op: "mul" },
    { label: "water/query", value: 0.5, unit: "mL", op: "mul" },
  ],
  chatgpt
);
ok("ChatGPT-water chain scores excellent", cgScore.ordersOff <= 0.3);

// label-mismatched but numerically-aligned still pairs (fallback path)
const genericRows = [
  { label: "a", value: 8e6, unit: "", op: "mul" },
  { label: "b", value: 0.3, unit: "", op: "mul" },
];
const genScore = E.scoreChainV2(genericRows, shoeProblem);
ok(
  "unlabelled factors still get a comparison",
  genScore.diagnostics.some((d) => d.userLabel && d.ordersOff != null)
);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
