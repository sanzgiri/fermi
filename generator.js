/*
 * Procedural Fermi problem generator
 * ----------------------------------
 * Produces an effectively unlimited stream of Fermi problems from
 * parameterized templates. Each generated problem has the SAME shape as the
 * static ones in problems.js (id, question, unit, category, difficulty,
 * answer, tolerance, hints, steps, sources), so the rest of the app treats
 * them identically.
 *
 * A seedable PRNG makes generation reproducible — this is what powers the
 * "Daily Fermi": everyone with the same date sees the same generated problem.
 */

// ---- Seedable PRNG (mulberry32) --------------------------------------------
function makeRng(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hashStr(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// pick a random element + return it
function pick(rng, arr) {
  return arr[Math.floor(rng() * arr.length)];
}

// round to 1 significant figure (Fermi style)
function oom1(x) {
  if (x === 0) return 0;
  const e = Math.floor(Math.log10(Math.abs(x)));
  const m = x / Math.pow(10, e);
  return Math.round(m) * Math.pow(10, e);
}

// ---- Building-block data ----------------------------------------------------
const CITIES = [
  { name: "New York City", pop: 8.3e6 },
  { name: "Los Angeles", pop: 3.9e6 },
  { name: "Chicago", pop: 2.7e6 },
  { name: "Houston", pop: 2.3e6 },
  { name: "London", pop: 9.0e6 },
  { name: "Tokyo", pop: 1.4e7 },
  { name: "Paris", pop: 2.1e6 },
  { name: "Berlin", pop: 3.7e6 },
  { name: "Sydney", pop: 5.3e6 },
  { name: "Toronto", pop: 2.9e6 },
  { name: "Mumbai", pop: 1.2e7 },
  { name: "São Paulo", pop: 1.2e7 },
];

// small objects: name, characteristic length in metres (treated as a cube)
const SMALL_OBJECTS = [
  { name: "golf balls", side: 0.043 },
  { name: "ping-pong balls", side: 0.04 },
  { name: "marbles", side: 0.016 },
  { name: "tennis balls", side: 0.067 },
  { name: "grains of rice", side: 0.007 },
  { name: "sugar cubes", side: 0.017 },
  { name: "basketballs", side: 0.24 },
  { name: "baseballs", side: 0.075 },
  { name: "dice", side: 0.016 },
];

// containers: name + volume in m^3
const CONTAINERS = [
  { name: "a school bus", vol: 60 },
  { name: "an Olympic swimming pool", vol: 2500 },
  { name: "a typical bedroom", vol: 40 },
  { name: "a shipping container", vol: 38 },
  { name: "a passenger car", vol: 3 },
  { name: "a refrigerator", vol: 0.5 },
  { name: "a football stadium (playing volume, 20 m tall)", vol: 7140 * 20 },
  { name: "a hot-air balloon", vol: 2800 },
];

// per-capita-rate items: how many people share one of these
const PER_CAPITA = [
  { name: "barbershops", per: 2000, unit: "shops" },
  { name: "dentists", per: 1800, unit: "dentists" },
  { name: "coffee shops", per: 1200, unit: "shops" },
  { name: "pizza restaurants", per: 3500, unit: "restaurants" },
  { name: "public libraries", per: 30000, unit: "libraries" },
  { name: "fire stations", per: 15000, unit: "stations" },
  { name: "elementary schools", per: 5000, unit: "schools" },
  { name: "supermarkets", per: 9000, unit: "supermarkets" },
  { name: "gas stations", per: 2500, unit: "stations" },
  { name: "ATMs", per: 1000, unit: "ATMs" },
];

// daily consumption items: amount per person per day
const CONSUMPTION = [
  { name: "cups of coffee", per: 1.2, unit: "cups", who: "adults", frac: 0.65 },
  { name: "liters of water (drinking)", per: 2, unit: "L", who: "people", frac: 1 },
  { name: "text messages", per: 40, unit: "messages", who: "people", frac: 0.85 },
  { name: "slices of bread", per: 2.5, unit: "slices", who: "people", frac: 0.8 },
  { name: "sheets of toilet paper", per: 60, unit: "sheets", who: "people", frac: 1 },
  { name: "calories", per: 2200, unit: "kcal", who: "people", frac: 1 },
];

// ---- Templates --------------------------------------------------------------
// Each template returns a full problem object given an rng + an id.

const TEMPLATES = [
  // 1) How many small objects fit in a container?
  function packing(rng, id) {
    const obj = pick(rng, SMALL_OBJECTS);
    const cont = pick(rng, CONTAINERS);
    const ballVol = Math.pow(obj.side, 3);
    const perfect = cont.vol / ballVol;
    const packing = 0.6; // sphere-in-cube-ish efficiency
    const answer = oom1(perfect * packing);
    return {
      id,
      title: `${capitalize(obj.name)} in ${stripArticle(cont.name)}`,
      question: `How many ${obj.name} would fit inside ${cont.name}?`,
      unit: obj.name,
      category: "Packing & Volume",
      difficulty: cont.vol > 1000 ? 3 : 2,
      answer,
      tolerance: 1,
      hints: [
        `Approximate the volume of ${cont.name} as a simple box.`,
        `Treat each ${singular(obj.name)} as a cube about ${Math.round(
          obj.side * 100
        )} cm on a side.`,
        "Divide the container volume by the object volume, then multiply by a packing factor (~0.6).",
      ],
      steps: [
        { label: `Volume of ${cont.name}`, value: cont.vol, unit: "m³", op: "mul" },
        { label: `${capitalize(singular(obj.name))} cube side`, value: obj.side, unit: "m", op: "sub" },
        { label: "Object volume", value: ballVol, unit: "m³", op: "div", note: `${obj.side}³` },
        { label: "Objects (perfect packing)", value: oom1(perfect), unit: "objects", op: "sub" },
        { label: "Packing factor", value: packing, unit: "", op: "mul" },
        { label: `Number of ${obj.name}`, value: answer, unit: obj.name, op: "sub" },
      ],
      sources: ["Procedurally generated (packing template)"],
      generated: true,
    };
  },

  // 2) How many <service> in <city>?
  function percapita(rng, id) {
    const city = pick(rng, CITIES);
    const svc = pick(rng, PER_CAPITA);
    const answer = oom1(city.pop / svc.per);
    return {
      id,
      title: `${capitalize(svc.name)} in ${city.name}`,
      question: `How many ${svc.name} are there in ${city.name}?`,
      unit: svc.unit,
      category: "People & Society",
      difficulty: 2,
      answer,
      tolerance: 1,
      hints: [
        `${city.name} has a population of roughly ${fmtShort(city.pop)} people.`,
        `Estimate how many people a single one of these (${svc.name}) serves.`,
        "Population ÷ people-served-per-unit gives the count.",
      ],
      steps: [
        { label: `Population of ${city.name}`, value: city.pop, unit: "people", op: "mul" },
        { label: `People served per ${singular(svc.name)}`, value: svc.per, unit: "people", op: "div" },
        { label: `Number of ${svc.name}`, value: answer, unit: svc.unit, op: "sub" },
      ],
      sources: ["Procedurally generated (per-capita template)"],
      generated: true,
    };
  },

  // 3) Daily consumption across a city / country
  function consumption(rng, id) {
    const city = pick(rng, CITIES);
    const item = pick(rng, CONSUMPTION);
    const users = city.pop * item.frac;
    const answer = oom1(users * item.per);
    return {
      id,
      title: `${capitalize(item.name)} per day in ${city.name}`,
      question: `How many ${item.name} are consumed in ${city.name} in a single day?`,
      unit: item.unit,
      category: "People & Society",
      difficulty: 2,
      answer,
      tolerance: 1,
      hints: [
        `${city.name} has about ${fmtShort(city.pop)} people.`,
        `Estimate the amount per person per day (${item.per} ${item.unit}), and what fraction of people partake.`,
        "Multiply users × amount per person per day.",
      ],
      steps: [
        { label: `Population of ${city.name}`, value: city.pop, unit: "people", op: "mul" },
        { label: "Fraction who partake", value: item.frac, unit: "", op: "mul" },
        { label: "Users", value: oom1(users), unit: item.who, op: "sub" },
        { label: `${capitalize(item.unit)} per person per day`, value: item.per, unit: item.unit, op: "mul" },
        { label: `${capitalize(item.name)} per day`, value: answer, unit: item.unit, op: "sub" },
      ],
      sources: ["Procedurally generated (consumption template)"],
      generated: true,
    };
  },

  // 4) Total length if you line up N items
  function lineup(rng, id) {
    const city = pick(rng, CITIES);
    const items = [
      { name: "people lying head-to-toe", len: 1.7, frac: 1 },
      { name: "cars bumper-to-bumper", len: 4.5, frac: 0.4 },
      { name: "smartphones end-to-end", len: 0.15, frac: 0.9 },
      { name: "shoes heel-to-toe", len: 0.28, frac: 2 },
    ];
    const it = pick(rng, items);
    const count = city.pop * it.frac;
    const meters = count * it.len;
    const answer = oom1(meters / 1000); // km
    return {
      id,
      title: `${capitalize(it.name)} of ${city.name}`,
      question: `If you lined up the ${it.name} for everyone in ${city.name}, how many kilometers long would the line be?`,
      unit: "km",
      category: "Distance & Time",
      difficulty: 2,
      answer,
      tolerance: 1,
      hints: [
        `${city.name} has about ${fmtShort(city.pop)} people.`,
        `Each item is about ${it.len} m long; figure out how many there are.`,
        "Total length (m) = count × length; then convert to km.",
      ],
      steps: [
        { label: `Population of ${city.name}`, value: city.pop, unit: "people", op: "mul" },
        { label: "Items per person", value: it.frac, unit: "", op: "mul" },
        { label: "Number of items", value: oom1(count), unit: "items", op: "sub" },
        { label: "Length per item", value: it.len, unit: "m", op: "mul" },
        { label: "Total length", value: oom1(meters), unit: "m", op: "sub" },
        { label: "Meters per km", value: 1000, unit: "m/km", op: "div" },
        { label: "Length in km", value: answer, unit: "km", op: "sub" },
      ],
      sources: ["Procedurally generated (line-up template)"],
      generated: true,
    };
  },
];

// ---- helpers ----------------------------------------------------------------
function capitalize(s) {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
function stripArticle(s) {
  return s.replace(/^(a|an|the)\s+/i, "");
}
function singular(s) {
  // crude singularizer for our nouns
  if (s.endsWith("ies")) return s.slice(0, -3) + "y";
  if (s.endsWith("ches") || s.endsWith("shes")) return s.slice(0, -2);
  if (s.endsWith("s")) return s.slice(0, -1);
  return s;
}
function fmtShort(n) {
  if (n >= 1e9) return (n / 1e9).toFixed(1).replace(/\.0$/, "") + " billion";
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + " million";
  if (n >= 1e3) return (n / 1e3).toFixed(0) + " thousand";
  return String(n);
}

// ---- public API -------------------------------------------------------------

// Generate a single problem from a seed (number or string).
function generateProblem(seed) {
  const s = typeof seed === "string" ? hashStr(seed) : seed >>> 0;
  const rng = makeRng(s);
  // choose a template deterministically from the seed
  const tmpl = TEMPLATES[Math.floor(rng() * TEMPLATES.length)];
  const id = "gen-" + s.toString(36);
  return tmpl(rng, id);
}

// Generate the problem for a given date (YYYY-MM-DD string). Deterministic.
function generateDaily(dateStr) {
  const p = generateProblem("daily:" + dateStr);
  p.id = "daily-" + dateStr;
  p.daily = true;
  p.dateStr = dateStr;
  return p;
}

// Generate N random (non-deterministic) problems for an endless practice queue.
function generateBatch(n) {
  const out = [];
  for (let i = 0; i < n; i++) {
    const seed = (Math.random() * 4294967296) >>> 0;
    out.push(generateProblem(seed));
  }
  return out;
}

const GEN = {
  generateProblem,
  generateDaily,
  generateBatch,
  makeRng,
  hashStr,
  oom1,
};

if (typeof window !== "undefined") window.GEN = GEN;
if (typeof module !== "undefined" && module.exports) module.exports = GEN;
