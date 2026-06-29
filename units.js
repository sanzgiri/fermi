/*
 * units.js — a small dimensional-analysis engine for Fermi estimation.
 * -------------------------------------------------------------------
 * Pure logic, no DOM. Tracks the seven SI base dimensions as an exponent
 * vector and carries a scale factor to SI base units. This lets us:
 *
 *   - parse unit strings:  "ft", "cm^3", "km/h", "people", "kg*m/s^2"
 *   - multiply / divide / power units (dimensions add/subtract)
 *   - add / subtract quantities only when dimensions match (soft check)
 *   - convert a value between two compatible units
 *   - format a quantity with a sensible unit string
 *
 * Design choices for *estimation* (not a physics CAS):
 *   - "Dimensionless" tokens like people, pizzas, items, $ are treated as
 *     named dimensionless tags. They don't block math, but we remember the
 *     tag so the UI can show "5×10^5 golf balls" rather than a bare number.
 *   - Validation is advisory: callers decide whether a mismatch is fatal.
 */

// The SI base dimensions, in fixed order.
const BASE = ["m", "kg", "s", "A", "K", "mol", "cd"];

// A Quantity = { value, dim:[7 ints], tag:string|null }
//   value : magnitude expressed in SI base units (e.g. metres, kilograms)
//   dim   : exponent vector over BASE
//   tag   : optional label for dimensionless "counts" (people, items, $, …)

function zeroDim() {
  return [0, 0, 0, 0, 0, 0, 0];
}
function isZeroDim(d) {
  return d.every((x) => x === 0);
}
function dimEqual(a, b) {
  for (let i = 0; i < BASE.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
function dimAdd(a, b) {
  return a.map((x, i) => x + b[i]);
}
function dimSub(a, b) {
  return a.map((x, i) => x - b[i]);
}
function dimScale(a, k) {
  return a.map((x) => x * k);
}

// ---- unit table -------------------------------------------------------------
// Each entry maps a unit token to { scale (to SI base), dim }.
// scale is "how many SI base units one of these is" (e.g. ft -> 0.3048 m).

function U(scale, dim) {
  return { scale, dim };
}
const L = (e) => {
  const d = zeroDim();
  d[0] = e;
  return d;
};
const Mass = (e) => {
  const d = zeroDim();
  d[1] = e;
  return d;
};
const T = (e) => {
  const d = zeroDim();
  d[2] = e;
  return d;
};

const UNITS = {
  // length
  m: U(1, L(1)),
  meter: U(1, L(1)),
  meters: U(1, L(1)),
  metre: U(1, L(1)),
  km: U(1000, L(1)),
  cm: U(0.01, L(1)),
  mm: U(0.001, L(1)),
  um: U(1e-6, L(1)),
  nm: U(1e-9, L(1)),
  in: U(0.0254, L(1)),
  inch: U(0.0254, L(1)),
  inches: U(0.0254, L(1)),
  ft: U(0.3048, L(1)),
  foot: U(0.3048, L(1)),
  feet: U(0.3048, L(1)),
  yd: U(0.9144, L(1)),
  yard: U(0.9144, L(1)),
  mi: U(1609.34, L(1)),
  mile: U(1609.34, L(1)),
  miles: U(1609.34, L(1)),

  // area / volume shortcuts (still expressed via length dim)
  L: U(0.001, L(3)), // litre = 1e-3 m^3
  l: U(0.001, L(3)),
  liter: U(0.001, L(3)),
  liters: U(0.001, L(3)),
  litre: U(0.001, L(3)),
  ml: U(1e-6, L(3)),
  mL: U(1e-6, L(3)),
  cL: U(1e-5, L(3)),
  dL: U(1e-4, L(3)),
  kL: U(1, L(3)),
  gal: U(0.003785, L(3)), // US gallon
  gallon: U(0.003785, L(3)),
  gallons: U(0.003785, L(3)),

  // mass
  kg: U(1, Mass(1)),
  g: U(0.001, Mass(1)),
  mg: U(1e-6, Mass(1)),
  t: U(1000, Mass(1)), // metric tonne
  tonne: U(1000, Mass(1)),
  lb: U(0.453592, Mass(1)),
  lbs: U(0.453592, Mass(1)),
  pound: U(0.453592, Mass(1)),
  pounds: U(0.453592, Mass(1)),
  oz: U(0.0283495, Mass(1)),

  // time
  s: U(1, T(1)),
  sec: U(1, T(1)),
  secs: U(1, T(1)),
  second: U(1, T(1)),
  seconds: U(1, T(1)),
  min: U(60, T(1)),
  mins: U(60, T(1)),
  minute: U(60, T(1)),
  minutes: U(60, T(1)),
  h: U(3600, T(1)),
  hr: U(3600, T(1)),
  hrs: U(3600, T(1)),
  hour: U(3600, T(1)),
  hours: U(3600, T(1)),
  day: U(86400, T(1)),
  days: U(86400, T(1)),
  wk: U(604800, T(1)),
  week: U(604800, T(1)),
  weeks: U(604800, T(1)),
  yr: U(31557600, T(1)), // Julian year (365.25 d)
  year: U(31557600, T(1)),
  years: U(31557600, T(1)),

  // misc base
  K: U(1, (() => { const d = zeroDim(); d[4] = 1; return d; })()),
  mol: U(1, (() => { const d = zeroDim(); d[5] = 1; return d; })()),
  A: U(1, (() => { const d = zeroDim(); d[3] = 1; return d; })()),

  // area (length^2)
  hectare: U(1e4, L(2)),
  hectares: U(1e4, L(2)),
  acre: U(4046.86, L(2)),
  acres: U(4046.86, L(2)),

  // speed (length/time)
  mph: U(0.44704, (() => { const d = zeroDim(); d[0] = 1; d[2] = -1; return d; })()),
  kph: U(1000 / 3600, (() => { const d = zeroDim(); d[0] = 1; d[2] = -1; return d; })()),
  knot: U(0.514444, (() => { const d = zeroDim(); d[0] = 1; d[2] = -1; return d; })()),
  knots: U(0.514444, (() => { const d = zeroDim(); d[0] = 1; d[2] = -1; return d; })()),

  // energy (mass*length^2/time^2) and power (energy/time)
  J: U(1, (() => { const d = zeroDim(); d[1] = 1; d[0] = 2; d[2] = -2; return d; })()),
  joule: U(1, (() => { const d = zeroDim(); d[1] = 1; d[0] = 2; d[2] = -2; return d; })()),
  kJ: U(1e3, (() => { const d = zeroDim(); d[1] = 1; d[0] = 2; d[2] = -2; return d; })()),
  kWh: U(3.6e6, (() => { const d = zeroDim(); d[1] = 1; d[0] = 2; d[2] = -2; return d; })()),
  W: U(1, (() => { const d = zeroDim(); d[1] = 1; d[0] = 2; d[2] = -3; return d; })()),
  watt: U(1, (() => { const d = zeroDim(); d[1] = 1; d[0] = 2; d[2] = -3; return d; })()),
  kW: U(1e3, (() => { const d = zeroDim(); d[1] = 1; d[0] = 2; d[2] = -3; return d; })()),
  MW: U(1e6, (() => { const d = zeroDim(); d[1] = 1; d[0] = 2; d[2] = -3; return d; })()),
};

// Magnitude multipliers: dimensionless, scale-only factors. These let a user
// write "20 million", "3 thousand km", "5M people", "a dozen", "10 percent",
// "milli" + a unit, etc. They contribute a scale but NO dimension, so they
// compose with any real unit (or none).
//
// Casing rule: multi-letter WORD forms (million, thousand, kilo, milli,
// percent, …) are matched case-INSENSITIVELY — they're unambiguous. Single
// letters (k/M/B/T) match case-EXACTLY so we never confuse them with units
// like metre "m", tonne "t", or Kelvin "K".
const SCALES = {
  // colloquial large numbers
  hundred: 1e2,
  thousand: 1e3,
  million: 1e6,
  millions: 1e6,
  billion: 1e9,
  billions: 1e9,
  trillion: 1e12,
  trillions: 1e12,
  quadrillion: 1e15,
  dozen: 12,
  // colloquial fractions
  percent: 1e-2,
  permille: 1e-3,
  thousandth: 1e-3,
  thousandths: 1e-3,
  millionth: 1e-6,
  millionths: 1e-6,
  billionth: 1e-9,
  billionths: 1e-9,
  // SI prefix words (compose with a unit, e.g. "milli" + "m")
  yotta: 1e24,
  zetta: 1e21,
  exa: 1e18,
  peta: 1e15,
  tera: 1e12,
  giga: 1e9,
  mega: 1e6,
  kilo: 1e3,
  hecto: 1e2,
  deca: 1e1,
  deka: 1e1,
  deci: 1e-1,
  centi: 1e-2,
  milli: 1e-3,
  micro: 1e-6,
  nano: 1e-9,
  pico: 1e-12,
  femto: 1e-15,
  // single-letter forms (case-EXACT; only the unambiguous ones)
  k: 1e3,
  M: 1e6,
  B: 1e9,
  T: 1e12,
};

// Symbol characters that map to a scale (handled before tokenising letters).
const SCALE_SYMBOLS = {
  "%": 1e-2,
  "‰": 1e-3,
};

// Forgiving aliases for COMMON miscasings that carry no genuine ambiguity.
// We deliberately omit anything whose alternate casing already means something
// (e.g. we never map "M"→metre or touch mm/Mm, t/T, g/G). Resolved aliases are
// reported via parseUnit's `aliased` list so the UI can show a soft note.
const ALIASES = {
  KM: "km",
  Km: "km",
  KG: "kg",
  Kg: "kg",
  CM: "cm",
  Cm: "cm",
  MM: "mm",
  ML: "ml",
  Ml: "ml",
  L: "L", // already valid, keep idempotent
  KMH: "km/h",
  Hr: "hr",
  HR: "hr",
  Hrs: "hrs",
  Sec: "sec",
  SEC: "sec",
  Min: "min",
  MIN: "min",
  Yr: "yr",
  YR: "yr",
  LB: "lb",
  Lb: "lb",
  LBS: "lbs",
  Lbs: "lbs",
  OZ: "oz",
  Oz: "oz",
  GAL: "gal",
  Gal: "gal",
};

// Tokens that are explicitly dimensionless "counts" we keep as tags.
// Anything not in UNITS and matching a word is treated as a dimensionless tag.
const KNOWN_TAGS = new Set([
  "people",
  "person",
  "persons",
  "households",
  "household",
  "items",
  "item",
  "things",
  "balls",
  "ball",
  "$",
  "dollars",
  "usd",
  "tuners",
  "pizzas",
  "breaths",
  "beats",
  "drops",
  "atoms",
  "hairs",
  "words",
  "bottles",
  "laps",
  "shops",
  "stations",
  "schools",
  "dentists",
  "libraries",
  "supermarkets",
  "atms",
  "cups",
  "messages",
  "sheets",
  "slices",
  "books",
  "marbles",
  "dice",
  "units",
]);

// ---- parsing a unit string into { scale, dim, tag } -------------------------
// Supports: tokens, * or · or space for multiply, / for divide, ^n powers.
// e.g. "kg*m/s^2", "m^3", "km/h", "people", "ft^3"
function parseUnit(str) {
  if (str == null) return { scale: 1, dim: zeroDim(), tag: null, ok: true, aliased: [] };
  let s = String(str).trim();
  if (s === "" || s === "1" || s === "-") {
    return { scale: 1, dim: zeroDim(), tag: null, ok: true, aliased: [] };
  }
  // normalise separators
  s = s.replace(/·/g, "*").replace(/\s+/g, "*").replace(/\*+/g, "*");
  // percent / permille symbols -> scale factors (so "%" or "10*%" works)
  s = s.replace(/%/g, "*__pct__").replace(/‰/g, "*__pml__");
  s = s.replace(/^\*+/, "").replace(/\*+$/, "");

  // Split into numerator / denominator by the FIRST slash chain.
  // Handle multiple "/": treat everything after first "/" as denominator,
  // with further "*"/"/" inside denominator flipping sign — simpler: split on
  // "/" and alternate sign.
  const parts = s.split("/");
  let scale = 1;
  let dim = zeroDim();
  let tag = null;
  let ok = true;
  const aliased = [];

  parts.forEach((part, idx) => {
    const sign = idx === 0 ? 1 : -1;
    if (part === "") return;
    for (const factor of part.split("*")) {
      if (factor === "") continue;
      // percent / permille sentinels
      if (factor === "__pct__") { scale *= Math.pow(1e-2, sign); continue; }
      if (factor === "__pml__") { scale *= Math.pow(1e-3, sign); continue; }
      // A bare number factor (e.g. the "1" in "1/min", or "100") is a
      // dimensionless scalar multiplier.
      if (/^\d+(?:\.\d+)?$/.test(factor)) {
        scale *= Math.pow(parseFloat(factor), sign);
        continue;
      }
      const m = factor.match(/^([a-zA-Z$µ_]+)(?:\^(-?\d+(?:\.\d+)?))?$/);
      if (!m) {
        ok = false;
        continue;
      }
      let token = m[1];
      const exp = (m[2] != null ? parseFloat(m[2]) : 1) * sign;
      if (token === "µm") token = "um";
      // forgiving alias for a common miscasing (KM->km). Never applied to a
      // token that is already a valid unit/scale, so real symbols win.
      if (!(token in UNITS) && !(token in SCALES) && ALIASES[token] && ALIASES[token] !== token) {
        aliased.push([token, ALIASES[token]]);
        token = ALIASES[token];
      }
      // magnitude multiplier? (million, thousand, kilo, milli, k, M, …).
      // Word forms (len>1) match case-insensitively; single letters exactly.
      let scaleMul = null;
      if (token.length > 1 && token.toLowerCase() in SCALES) scaleMul = SCALES[token.toLowerCase()];
      else if (token.length === 1 && token in SCALES) scaleMul = SCALES[token];
      if (scaleMul != null) {
        scale *= Math.pow(scaleMul, exp);
        continue;
      }
      // a slash-introduced unit token like km in "km/h" may arrive via alias
      if (token in UNITS) {
        const u = UNITS[token];
        scale *= Math.pow(u.scale, exp);
        dim = dimAdd(dim, dimScale(u.dim, exp));
      } else if (KNOWN_TAGS.has(token.toLowerCase()) || /^[a-zA-Z$]+$/.test(token)) {
        // dimensionless tag (count). Keep the first positive one as the label.
        if (exp > 0 && !tag) tag = token;
        // tags contribute nothing to dim/scale
      } else {
        ok = false;
      }
    }
  });

  return { scale, dim, tag, ok, aliased };
}

// Is this unit string understood (purely)? (used for soft UI feedback)
function unitKnown(str) {
  const p = parseUnit(str);
  return p.ok;
}

// ---- quantities -------------------------------------------------------------
// Build a Quantity from a value + unit string.
function quantity(value, unitStr) {
  const u = parseUnit(unitStr);
  return {
    value: value * u.scale, // store in SI base
    dim: u.dim,
    tag: u.tag,
    unitOk: u.ok,
  };
}

function qMul(a, b) {
  return {
    value: a.value * b.value,
    dim: dimAdd(a.dim, b.dim),
    tag: a.tag || b.tag,
    unitOk: a.unitOk && b.unitOk,
  };
}
function qDiv(a, b) {
  return {
    value: a.value / b.value,
    dim: dimSub(a.dim, b.dim),
    tag: a.tag || b.tag,
    unitOk: a.unitOk && b.unitOk,
  };
}
function qPow(a, n) {
  return {
    value: Math.pow(a.value, n),
    dim: dimScale(a.dim, n),
    tag: a.tag,
    unitOk: a.unitOk,
  };
}
// Add/subtract require equal dimensions. Returns {q, ok, warning}.
function qAddSub(a, b, subtract) {
  const ok = dimEqual(a.dim, b.dim);
  const q = {
    value: a.value + (subtract ? -1 : 1) * b.value,
    dim: a.dim,
    tag: a.tag || b.tag,
    unitOk: a.unitOk && b.unitOk,
  };
  return {
    q,
    ok,
    warning: ok
      ? null
      : `Can't ${subtract ? "subtract" : "add"} quantities with different dimensions (${dimString(
          a.dim
        )} vs ${dimString(b.dim)}).`,
  };
}

// ---- conversion -------------------------------------------------------------
// Convert a numeric value FROM one unit TO another. Returns {value, ok, error}.
function convert(value, fromUnit, toUnit) {
  const f = parseUnit(fromUnit);
  const t = parseUnit(toUnit);
  if (!f.ok) return { value: null, ok: false, error: `Unknown unit: "${fromUnit}"` };
  if (!t.ok) return { value: null, ok: false, error: `Unknown unit: "${toUnit}"` };
  if (!dimEqual(f.dim, t.dim)) {
    return {
      value: null,
      ok: false,
      error: `Incompatible units: ${fromUnit} (${dimString(f.dim)}) → ${toUnit} (${dimString(
        t.dim
      )})`,
    };
  }
  // value in SI base = value * f.scale; then to target = / t.scale
  return { value: (value * f.scale) / t.scale, ok: true, error: null };
}

// ---- formatting -------------------------------------------------------------
// Human-readable dimension string like "m^3" or "kg·m/s^2" or "dimensionless".
function dimString(dim) {
  if (isZeroDim(dim)) return "dimensionless";
  const num = [];
  const den = [];
  dim.forEach((e, i) => {
    if (e === 0) return;
    const base = BASE[i];
    if (e > 0) num.push(e === 1 ? base : `${base}^${e}`);
    else den.push(e === -1 ? base : `${base}^${-e}`);
  });
  let s = num.length ? num.join("·") : "1";
  if (den.length) s += "/" + den.join("·");
  return s;
}

// Best-effort: express a SI-base quantity back in a friendly unit.
// We special-case common compound dims (volume m^3 -> also show L).
function describeQuantity(q) {
  if (isZeroDim(q.dim)) {
    return q.tag ? q.tag : "";
  }
  return dimString(q.dim);
}

// ---- UI catalog: ordered lists the dropdowns render from --------------------
// Magnitude multipliers offered in the row's first dropdown.
const MAGNITUDES = [
  { value: "", label: "×1" },
  { value: "hundred", label: "hundred (×10²)" },
  { value: "thousand", label: "thousand (×10³)" },
  { value: "million", label: "million (×10⁶)" },
  { value: "billion", label: "billion (×10⁹)" },
  { value: "trillion", label: "trillion (×10¹²)" },
  { value: "dozen", label: "dozen (×12)" },
  { value: "percent", label: "percent (×10⁻²)" },
  { value: "permille", label: "per mille (×10⁻³)" },
  { value: "kilo", label: "kilo (×10³)" },
  { value: "mega", label: "mega (×10⁶)" },
  { value: "giga", label: "giga (×10⁹)" },
  { value: "milli", label: "milli (×10⁻³)" },
  { value: "micro", label: "micro (×10⁻⁶)" },
  { value: "nano", label: "nano (×10⁻⁹)" },
];

// Units offered in the second dropdown, grouped into <optgroup>s.
const UNIT_GROUPS = [
  { group: "", units: [{ value: "", label: "— (count)" }] },
  {
    group: "Length",
    units: ["m", "cm", "mm", "km", "um", "nm", "in", "ft", "yd", "mi"].map((u) => ({ value: u, label: u })),
  },
  {
    group: "Area",
    units: [
      { value: "m^2", label: "m²" },
      { value: "cm^2", label: "cm²" },
      { value: "km^2", label: "km²" },
      { value: "ft^2", label: "ft²" },
      { value: "hectare", label: "hectare" },
      { value: "acre", label: "acre" },
    ],
  },
  {
    group: "Volume",
    units: [
      { value: "m^3", label: "m³" },
      { value: "cm^3", label: "cm³" },
      { value: "L", label: "L" },
      { value: "ml", label: "mL" },
      { value: "gal", label: "gal" },
      { value: "ft^3", label: "ft³" },
    ],
  },
  {
    group: "Mass",
    units: ["kg", "g", "mg", "t", "lb", "oz"].map((u) => ({ value: u, label: u })),
  },
  {
    group: "Time",
    units: ["s", "min", "h", "day", "week", "yr"].map((u) => ({ value: u, label: u })),
  },
  {
    group: "Speed",
    units: [
      { value: "km/h", label: "km/h" },
      { value: "m/s", label: "m/s" },
      { value: "mph", label: "mph" },
    ],
  },
  {
    group: "Count / other",
    units: [
      { value: "people", label: "people" },
      { value: "households", label: "households" },
      { value: "items", label: "items" },
      { value: "$", label: "$" },
      { value: "W", label: "W (watt)" },
      { value: "J", label: "J (joule)" },
    ],
  },
];
const OTHER_OPTION = { value: "__other__", label: "Other…" };

// Compose a magnitude + unit (both from the dropdowns) into one canonical
// unit string the parser understands. e.g. ("million","")  -> "million";
// ("thousand","km") -> "thousand*km"; ("","km/h") -> "km/h".
function composeUnit(magnitude, unit) {
  const mag = (magnitude || "").trim();
  const u = (unit || "").trim();
  if (mag && u) return mag + "*" + u;
  return mag || u || "";
}

// Inverse: given a stored unit string, recover {magnitude, unit, other} so the
// dropdowns can show the right selection when re-rendering / loading a saved
// row or a reference insertion. Falls back to the "Other…" free-text box for
// anything the dropdowns can't represent exactly.
const _unitValues = new Set();
UNIT_GROUPS.forEach((g) => g.units.forEach((o) => o.value && _unitValues.add(o.value)));
const _magValues = new Set(MAGNITUDES.map((m) => m.value).filter(Boolean));
function splitUnit(str) {
  const s = (str == null ? "" : String(str)).trim();
  if (s === "" || s === "1") return { magnitude: "", unit: "", other: "" };
  // exact unit match (no magnitude)
  if (_unitValues.has(s)) return { magnitude: "", unit: s, other: "" };
  // exact magnitude only
  if (_magValues.has(s.toLowerCase())) return { magnitude: s.toLowerCase(), unit: "", other: "" };
  // magnitude*unit
  const star = s.indexOf("*");
  if (star > 0) {
    const a = s.slice(0, star);
    const b = s.slice(star + 1);
    if (_magValues.has(a.toLowerCase()) && _unitValues.has(b)) {
      return { magnitude: a.toLowerCase(), unit: b, other: "" };
    }
  }
  // can't represent with the dropdowns -> Other free-text
  return { magnitude: "", unit: "__other__", other: s };
}

const UNITLIB = {
  BASE,
  zeroDim,
  parseUnit,
  unitKnown,
  quantity,
  qMul,
  qDiv,
  qPow,
  qAddSub,
  convert,
  dimEqual,
  dimString,
  describeQuantity,
  UNITS,
  MAGNITUDES,
  UNIT_GROUPS,
  OTHER_OPTION,
  composeUnit,
  splitUnit,
};

if (typeof window !== "undefined") window.UNITLIB = UNITLIB;
if (typeof module !== "undefined" && module.exports) module.exports = UNITLIB;
