/*
 * Fermi engine
 * ------------
 * Pure logic, no DOM. Covers:
 *   - Order-of-magnitude math (the calculator core)        [feature 3]
 *   - Reasoning-chain scoring (compare user factors vs ref) [feature 1]
 *   - Calibration scoring (90% interval, log-scoring)       [feature 2]
 *   - Persistent stats: streaks, history, calibration curve [feature 4/5]
 *   - Share-text generation for the Daily Fermi             [feature 5]
 *   - Unit-aware calculation, conversions & grouped chains  [units/ops]
 */

// Resolve the unit library without redeclaring a global (which throws under
// strict module loaders). In the browser units.js already set window.UNITLIB;
// in Node tests we require it. Everything below reads the module-local `U_`.
var U_ =
  (typeof globalThis !== "undefined" && globalThis.UNITLIB) ||
  (typeof window !== "undefined" && window.UNITLIB) ||
  (typeof require !== "undefined"
    ? (function () {
        try {
          return require("./units.js");
        } catch (e) {
          return undefined;
        }
      })()
    : undefined);

// =====================================================================
// Order-of-magnitude helpers
// =====================================================================

// log10 distance between a guess and the truth, i.e. "how many orders off".
function ordersOff(guess, truth) {
  if (guess <= 0 || truth <= 0) return Infinity;
  return Math.abs(Math.log10(guess) - Math.log10(truth));
}

// Format a number in clean scientific notation: 5.0 × 10^4
function sci(x, sig = 1) {
  if (x === 0) return "0";
  if (!isFinite(x)) return String(x);
  const neg = x < 0;
  x = Math.abs(x);
  const e = Math.floor(Math.log10(x));
  const m = x / Math.pow(10, e);
  const mant = Number(m.toFixed(sig));
  const sign = neg ? "-" : "";
  if (e === 0) return sign + mant;
  return `${sign}${mant} × 10^${e}`;
}

// Human-friendly: 50,000 or 5.0 × 10^4 for big/small numbers.
function human(x) {
  if (x === 0) return "0";
  const abs = Math.abs(x);
  if (abs >= 1e-3 && abs < 1e6) {
    // show with thousands separators, trimmed
    const r = Math.round(x * 1000) / 1000;
    return r.toLocaleString("en-US", { maximumFractionDigits: 3 });
  }
  return sci(x, 1);
}

// Round to N significant figures.
function sigfig(x, n = 1) {
  if (x === 0) return 0;
  const e = Math.floor(Math.log10(Math.abs(x)));
  const f = Math.pow(10, n - 1 - e);
  return Math.round(x * f) / f;
}

// =====================================================================
// Order-of-magnitude calculator
// =====================================================================
//
// Evaluate an arithmetic expression that may contain scientific notation
// in several friendly forms: 3e6, 3*10^6, 3×10^6, 3 x 10^6, plus the
// usual + - * / ( ) and a handful of constants/functions.
//
// Returns { value, error }.
function evalExpr(raw) {
  if (!raw || !raw.trim()) return { value: null, error: null };
  let s = raw.trim();

  // Normalise notation.
  s = s.replace(/×/g, "*").replace(/÷/g, "/");
  // "10^6" -> "10**6";  general "^" -> "**"
  s = s.replace(/\^/g, "**");
  // "3 x 10" (x as multiply) -> "3 * 10"   (only x between digits/space)
  s = s.replace(/(\d|\))\s*[xX]\s*(\d|\()/g, "$1*$2");
  // allow "k","M","B" suffixes:  5k -> 5*10**3 etc.
  s = s.replace(/(\d(?:\.\d+)?)\s*k\b/gi, "($1*10**3)");
  s = s.replace(/(\d(?:\.\d+)?)\s*M\b/g, "($1*10**6)");
  s = s.replace(/(\d(?:\.\d+)?)\s*B\b/g, "($1*10**9)");

  // constants
  const consts = { pi: Math.PI, e: Math.E };
  // whitelist of allowed function names
  const fns = {
    sqrt: Math.sqrt,
    cbrt: Math.cbrt,
    log: Math.log10,
    ln: Math.log,
    abs: Math.abs,
    exp: Math.exp,
    pow: Math.pow,
    sin: Math.sin,
    cos: Math.cos,
  };

  // Security: only allow a safe character set + known identifiers.
  // Replace identifiers and validate.
  const idents = s.match(/[a-zA-Z_]+/g) || [];
  for (const id of idents) {
    if (!(id in consts) && !(id in fns)) {
      return { value: null, error: `Unknown name: "${id}"` };
    }
  }
  if (/[^0-9.+\-*/()%,\sa-zA-Z_]/.test(s)) {
    return { value: null, error: "Invalid characters in expression" };
  }

  try {
    // Build a function with the whitelisted names in scope.
    const argNames = [...Object.keys(consts), ...Object.keys(fns)];
    const argVals = [...Object.values(consts), ...Object.values(fns)];
    // eslint-disable-next-line no-new-func
    const f = new Function(...argNames, `"use strict"; return (${s});`);
    const v = f(...argVals);
    if (typeof v !== "number" || !isFinite(v)) {
      return { value: null, error: "Result is not a finite number" };
    }
    return { value: v, error: null };
  } catch (err) {
    return { value: null, error: "Could not parse expression" };
  }
}

// =====================================================================
// evalCalc — unit-aware calculator for the dock.
// =====================================================================
// Supports three things on top of evalExpr:
//   1. plain arithmetic            "3e6 / 24 * 0.05"            -> number
//   2. unit conversion             "12 ft to m", "3 m^3 in L"  -> converted
//   3. unit-carrying products      "12 ft * 8 ft * 9 ft"       -> value+unit
//
// Returns { value, unitStr, error, kind }.
// Falls back gracefully to plain arithmetic when no units are present.
function evalCalc(raw) {
  if (!raw || !raw.trim()) return { value: null, unitStr: "", error: null };
  const U = U_ || null;
  let s = raw.trim();

  // ---- (2) conversion: "<expr> [to|in|->] <unit>" ----
  const convMatch = s.match(/^(.*?)\s+(?:to|in|->|→)\s+([a-zA-Z$µ][\w$^*/.·µ]*)\s*$/);
  if (convMatch && U) {
    const exprPart = convMatch[1];
    const targetUnit = convMatch[2];
    // exprPart should be "<number><unit>" or "<number> <unit>"
    const q = parseValueWithUnit(exprPart, U);
    if (q.error) return { value: null, unitStr: "", error: q.error };
    if (!q.hasUnit) {
      return { value: null, unitStr: "", error: "Nothing to convert — add a unit, e.g. 12 ft to m" };
    }
    const conv = U.convert(q.value, q.unit, targetUnit);
    if (!conv.ok) return { value: null, unitStr: "", error: conv.error };
    return { value: conv.value, unitStr: targetUnit, error: null, kind: "convert" };
  }

  // ---- (3) unit-carrying product/quotient ----
  // Detect unit tokens glued to or following numbers. If present, evaluate
  // with the unit engine (handles * / ^ and unit combination).
  if (U && /[a-zA-Z]/.test(s) && !/(sqrt|cbrt|log|ln|abs|exp|pow|sin|cos|pi|^e$|[^a-z]e[^a-z])/i.test(s)) {
    const uq = evalUnitExpr(s, U);
    if (uq && !uq.error) {
      return { value: uq.value, unitStr: uq.unitStr, error: null, kind: "unit" };
    }
    // if unit-eval failed, fall through to plain arithmetic
  }

  // ---- (1) plain arithmetic ----
  const r = evalExpr(s);
  return { value: r.value, unitStr: "", error: r.error, kind: "plain" };
}

// Parse "<number><unit?>" e.g. "12ft", "12 ft", "3.5 m^3", "5e3 kg".
function parseValueWithUnit(str, U) {
  const s = str.trim();
  const m = s.match(/^([+\-]?\d*\.?\d+(?:[eE][+\-]?\d+)?)\s*(.*)$/);
  if (!m) {
    // maybe it's an expression with no leading number
    const r = evalExpr(s);
    if (r.error) return { error: r.error };
    return { value: r.value, unit: "", hasUnit: false };
  }
  const value = parseFloat(m[1]);
  const unit = (m[2] || "").trim();
  if (unit && U && !U.unitKnown(unit)) {
    return { error: `Unknown unit: "${unit}"` };
  }
  return { value, unit, hasUnit: !!unit };
}

// Evaluate a unit-carrying expression with only * / ^ and parentheses by
// tokenising number+unit pairs into quantities. Keeps it intentionally
// simple: supports a flat product/quotient of <number><unit> terms.
function evalUnitExpr(s, U) {
  // normalise operators
  let str = s.replace(/×/g, "*").replace(/÷/g, "/").replace(/·/g, "*");
  // split on * and / while keeping the operator
  const tokens = str.split(/\s*([*/])\s*/).filter((t) => t !== "");
  if (!tokens.length) return { error: "empty" };
  let acc = null;
  let op = "*";
  for (const tok of tokens) {
    if (tok === "*" || tok === "/") {
      op = tok;
      continue;
    }
    const term = tok.trim();
    // term may be "<number><unit>", "<number>", or "<unit>"
    const m = term.match(/^([+\-]?\d*\.?\d+(?:[eE][+\-]?\d+)?)?\s*([a-zA-Z$µ][\w$^.·µ/]*)?$/);
    if (!m || (m[1] == null && m[2] == null)) return { error: `Can't parse "${term}"` };
    const num = m[1] != null ? parseFloat(m[1]) : 1;
    const unit = m[2] || "";
    if (unit && !U.unitKnown(unit)) return { error: `Unknown unit: "${unit}"` };
    const q = U.quantity(num, unit);
    if (acc == null) acc = q;
    else acc = op === "*" ? U.qMul(acc, q) : U.qDiv(acc, q);
  }
  if (acc == null) return { error: "empty" };
  return { value: acc.value, unitStr: U.describeQuantity(acc) };
}

// =====================================================================
// Reasoning-chain scoring          [feature 1 — the differentiator]
// =====================================================================
//
// The user builds an estimate as a product of factors (their worksheet rows).
// We compare:
//   (a) their final product vs the canonical answer  -> orders off
//   (b) factor-by-factor vs the reference steps that are themselves factors,
//       to locate WHERE their reasoning diverged.
//
// `userFactors`: array of { label, value }
// `problem`: a problem object (has .answer, .steps, .tolerance)
//
// Reference "factors" are the multiplicative inputs of the worked solution.
//
// Each reference step carries an explicit `op`:
//   "mul" (default) -> an input factor multiplied into the chain
//   "div"           -> an input factor divided into the chain
//   "sub"           -> a subtotal / intermediate result (NOT an input; shown
//                      for the reader but excluded from the factor product)
//
// referenceFactors() returns only the genuine inputs, each annotated with the
// `op` so we can both (a) reproduce the answer and (b) compare to the user's
// own factor list. For division inputs we expose the *effective* multiplier
// (1/value) as `factor`, while keeping the human-readable value/op.
function referenceFactors(problem) {
  const inputs = [];
  for (const st of problem.steps || []) {
    if (typeof st.value !== "number") continue;
    const op = st.op || "mul";
    if (op === "sub") continue; // subtotal, not an input
    const factor = op === "div" ? 1 / st.value : st.value;
    inputs.push({ ...st, op, factor });
  }
  return inputs;
}

// Combine reference factors into the reconstructed answer.
function referenceProduct(problem) {
  return referenceFactors(problem).reduce((acc, f) => acc * f.factor, 1);
}

// =====================================================================
// Unit- & group-aware chain evaluation   [operations + units + groups]
// =====================================================================
//
// A worksheet is an ordered list of ROWS. Each row is one of:
//
//   plain row:  { label, raw, value, unit, op }
//       op in { "mul", "div", "add", "sub" } — how it combines with the
//       running total to its LEFT (the first row's op is ignored).
//
//   group row:  { kind: "group", label, op, groupOp, rows: [ plainRows ] }
//       A group is a self-contained sub-calculation. All its inner rows are
//       combined with a SINGLE operator `groupOp` ("add"|"sub"|"mul"|"div"),
//       so there is never any precedence ambiguity. The group's result then
//       enters the parent chain via the group's own `op`.
//
// This is how we get (a + b) × c without brackets: a+b live in a group, then
// the group multiplies into the main chain. We allow ONE level of nesting.
//
// Evaluation is strictly left-to-right at each level (no operator precedence),
// which matches how people read an estimation tape and keeps it predictable.
//
// Returns { value, quantity, unitStr, warnings:[], empty:bool }.
function evalGroup(rows, opForLevel) {
  const U = U_ || null;
  const warnings = [];
  let acc = null; // a Quantity (if units) or number
  let any = false;

  const toQ = (row) => {
    if (U) return U.quantity(row.value, row.unit || "");
    return { value: row.value, dim: null, tag: null, unitOk: true };
  };

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    let q;
    if (row && row.kind === "group") {
      const sub = evalGroup(row.rows || [], row.groupOp || "mul");
      sub.warnings.forEach((w) => warnings.push(w));
      if (sub.empty) continue;
      q = sub.quantity || { value: sub.value, dim: U ? U.zeroDim() : null, tag: null, unitOk: true };
      q = { ...q, _op: row.op || "mul" };
    } else {
      if (!row || typeof row.value !== "number" || !isFinite(row.value)) continue;
      q = toQ(row);
      q._op = row.op || "mul";
    }
    if (row.unit && U && !U.unitKnown(row.unit)) {
      warnings.push(`Unrecognised unit "${row.unit}" on "${row.label || "a factor"}" — treated as a label.`);
    }

    if (!any) {
      acc = q;
      any = true;
      continue;
    }
    const op = i === 0 ? "mul" : q._op;
    if (U) {
      if (op === "mul") acc = U.qMul(acc, q);
      else if (op === "div") acc = U.qDiv(acc, q);
      else {
        const r = U.qAddSub(acc, q, op === "sub");
        if (!r.ok) warnings.push(r.warning);
        acc = r.q;
      }
    } else {
      if (op === "mul") acc.value *= q.value;
      else if (op === "div") acc.value /= q.value;
      else if (op === "add") acc.value += q.value;
      else if (op === "sub") acc.value -= q.value;
    }
  }

  if (!any) return { value: null, quantity: null, unitStr: "", warnings, empty: true };
  const unitStr = U ? U.describeQuantity(acc) : "";
  return { value: acc.value, quantity: acc, unitStr, warnings, empty: false };
}

// Public: evaluate a whole worksheet (top-level rows).
function evalWorksheet(rows) {
  return evalGroup(rows || [], "mul");
}

function scoreChain(userFactors, problem) {
  const clean = (userFactors || []).filter(
    (f) => typeof f.value === "number" && isFinite(f.value) && f.value !== 0
  );
  const product = clean.reduce((acc, f) => acc * f.value, 1);
  const off = ordersOff(product, problem.answer);
  const tol = problem.tolerance ?? 1;

  // Verdict on the final answer.
  let verdict;
  if (off <= tol * 0.5) verdict = "excellent";
  else if (off <= tol) verdict = "good";
  else if (off <= tol + 1) verdict = "close";
  else verdict = "off";

  // Per-factor diagnosis: align user factors to reference factors by index,
  // and flag the ones that are >1 order different.
  const ref = referenceFactors(problem);
  const diagnostics = [];
  const n = Math.max(clean.length, ref.length);
  for (let i = 0; i < n; i++) {
    const u = clean[i];
    const r = ref[i];
    if (u && r) {
      const d = ordersOff(u.value, r.factor);
      diagnostics.push({
        userLabel: u.label || `factor ${i + 1}`,
        userValue: u.value,
        refLabel: r.label,
        refValue: r.factor,
        refRawValue: r.value,
        refOp: r.op,
        ordersOff: d,
        status: d <= 0.5 ? "ok" : d <= 1 ? "minor" : "major",
      });
    } else if (u && !r) {
      diagnostics.push({
        userLabel: u.label || `factor ${i + 1}`,
        userValue: u.value,
        refLabel: null,
        refValue: null,
        ordersOff: null,
        status: "extra",
      });
    } else if (!u && r) {
      diagnostics.push({
        userLabel: null,
        userValue: null,
        refLabel: r.label,
        refValue: r.factor,
        refRawValue: r.value,
        refOp: r.op,
        ordersOff: null,
        status: "missing",
      });
    }
  }

  // Find the single biggest divergence to surface as the headline insight.
  let worst = null;
  for (const d of diagnostics) {
    if (d.ordersOff != null && (!worst || d.ordersOff > worst.ordersOff)) {
      worst = d;
    }
  }

  return { product, ordersOff: off, tol, verdict, diagnostics, worst };
}

// ---- diagnostics helper shared by both scorers ----
//
// We DON'T align user factors to reference factors purely by position: a user
// often uses fewer factors, in a different order, or folds two reference steps
// into one. Naive index-matching then pairs unrelated factors (e.g. "shoe
// length" against "items per person"). Instead we greedily match each user
// factor to its best-fitting reference factor, scoring matches by label-token
// overlap first and log-distance as a tiebreak. Leftover user factors are
// "extra"; leftover reference factors are "missing".
function _tokens(s) {
  return new Set(
    String(s || "")
      .toLowerCase()
      .replace(/[^a-z0-9 ]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length > 2 && !STOPWORDS.has(w))
  );
}
const STOPWORDS = new Set([
  "the", "per", "and", "for", "with", "each", "out", "how", "who", "are",
  "number", "total", "factor", "value", "amount",
]);
function _labelSim(a, b) {
  const ta = _tokens(a);
  const tb = _tokens(b);
  if (!ta.size || !tb.size) return 0;
  let inter = 0;
  ta.forEach((w) => {
    if (tb.has(w)) inter++;
  });
  return inter / Math.min(ta.size, tb.size); // 0..1
}
function _logDist(a, b) {
  if (!(a > 0) || !(b > 0)) return 99;
  return Math.abs(Math.log10(a) - Math.log10(b));
}

function diagnoseFactors(userLeaves, problem) {
  const ref = referenceFactors(problem);
  const users = (userLeaves || []).map((u, i) => ({ u, i }));
  const refs = ref.map((r, j) => ({ r, j }));

  // Build all candidate (user, ref) pairs with a match score.
  // score = labelSim*3  - logDist*0.6   (higher is better)
  const cand = [];
  users.forEach(({ u, i }) => {
    refs.forEach(({ r, j }) => {
      const sim = _labelSim(u.label, r.label);
      const dist = _logDist(Math.abs(u.value), Math.abs(r.factor));
      cand.push({ i, j, sim, dist, score: sim * 3 - dist * 0.6 });
    });
  });
  // Greedy: take the best remaining pair until none qualify. A pair only
  // counts if it has SOME label overlap or is numerically very close, so we
  // don't force-match conceptually unrelated factors.
  cand.sort((a, b) => b.score - a.score);
  const usedU = new Set();
  const usedR = new Set();
  const pairOf = {}; // userIndex -> refIndex
  for (const c of cand) {
    if (usedU.has(c.i) || usedR.has(c.j)) continue;
    const qualifies = c.sim > 0 || c.dist <= 1.5;
    if (!qualifies) continue;
    usedU.add(c.i);
    usedR.add(c.j);
    pairOf[c.i] = c.j;
  }
  // As a fallback, if NOTHING matched (no labels, wildly different values),
  // fall back to positional pairing so the user still gets a comparison.
  if (Object.keys(pairOf).length === 0 && users.length && refs.length) {
    const m = Math.min(users.length, refs.length);
    for (let k = 0; k < m; k++) {
      pairOf[k] = k;
      usedU.add(k);
      usedR.add(k);
    }
  }

  const diagnostics = [];
  // Emit matched + extra user factors in user order.
  users.forEach(({ u, i }) => {
    if (i in pairOf) {
      const r = ref[pairOf[i]];
      const d = ordersOff(Math.abs(u.value), Math.abs(r.factor));
      diagnostics.push({
        userLabel: u.label || `factor ${i + 1}`,
        userValue: u.value,
        refLabel: r.label,
        refValue: r.factor,
        refRawValue: r.value,
        refOp: r.op,
        ordersOff: d,
        status: d <= 0.5 ? "ok" : d <= 1 ? "minor" : "major",
      });
    } else {
      diagnostics.push({
        userLabel: u.label || `factor ${i + 1}`,
        userValue: u.value,
        refLabel: null,
        refValue: null,
        ordersOff: null,
        status: "extra",
      });
    }
  });
  // Then any reference factors the user never covered (missing).
  refs.forEach(({ r, j }) => {
    if (usedR.has(j)) return;
    diagnostics.push({
      userLabel: null,
      userValue: null,
      refLabel: r.label,
      refValue: r.factor,
      refRawValue: r.value,
      refOp: r.op,
      ordersOff: null,
      status: "missing",
    });
  });

  let worst = null;
  for (const d of diagnostics) {
    if (d.ordersOff != null && (!worst || d.ordersOff > worst.ordersOff)) worst = d;
  }
  return { diagnostics, worst };
}

// (legacy positional version kept for reference; no longer used)
function diagnoseFactorsPositional(userLeaves, problem) {
  const ref = referenceFactors(problem);
  const diagnostics = [];
  const n = Math.max(userLeaves.length, ref.length);
  for (let i = 0; i < n; i++) {
    const u = userLeaves[i];
    const r = ref[i];
    if (u && r) {
      const d = ordersOff(Math.abs(u.value), Math.abs(r.factor));
      diagnostics.push({
        userLabel: u.label || `factor ${i + 1}`,
        userValue: u.value,
        refLabel: r.label,
        refValue: r.factor,
        refRawValue: r.value,
        refOp: r.op,
        ordersOff: d,
        status: d <= 0.5 ? "ok" : d <= 1 ? "minor" : "major",
      });
    } else if (u && !r) {
      diagnostics.push({
        userLabel: u.label || `factor ${i + 1}`,
        userValue: u.value, refLabel: null, refValue: null,
        ordersOff: null, status: "extra",
      });
    } else if (!u && r) {
      diagnostics.push({
        userLabel: null, userValue: null,
        refLabel: r.label, refValue: r.factor, refRawValue: r.value, refOp: r.op,
        ordersOff: null, status: "missing",
      });
    }
  }
  let worst = null;
  for (const d of diagnostics) {
    if (d.ordersOff != null && (!worst || d.ordersOff > worst.ordersOff)) worst = d;
  }
  return { diagnostics, worst };
}

// Flatten worksheet rows into an ordered list of leaf factors for diagnosis.
// Groups contribute their evaluated subtotal as a single leaf (labelled).
// IMPORTANT: each leaf's value is the UNIT-SCALED magnitude (e.g. "10 million"
// -> 1e7, "1 ft" -> 0.3048), so the per-factor diagnosis compares like-with-
// like against the reference factors, exactly as the running total does.
function worksheetLeaves(rows) {
  const U = U_ || null;
  const scaled = (value, unit) => {
    if (U) {
      const q = U.quantity(value, unit || "");
      if (q && typeof q.value === "number" && isFinite(q.value)) return q.value;
    }
    return value;
  };
  const out = [];
  for (const row of rows || []) {
    if (row && row.kind === "group") {
      const sub = evalGroup(row.rows || [], row.groupOp || "mul");
      if (!sub.empty)
        out.push({ label: row.label || "group", value: sub.value, op: row.op || "mul" });
    } else if (row && typeof row.value === "number" && isFinite(row.value) && row.value !== 0) {
      out.push({
        label: row.label,
        value: scaled(row.value, row.unit),
        rawValue: row.value,
        unit: row.unit || "",
        op: row.op || "mul",
      });
    }
  }
  return out;
}

// =====================================================================
// scoreChainV2 — unit/group/operation-aware scoring.
// `rows` is the worksheet (top-level rows, possibly containing groups).
// `problem.answerUnit` (optional) is the unit the stated answer is in; when
// present and physical, we convert the worksheet's SI-base result into it
// before comparing. Defaults to the problem.unit string.
// =====================================================================
// Express a worksheet result in the PROBLEM's answer unit, so the running
// estimate and the scored estimate always agree. For a physical answer unit
// (km, L, kg, …) we convert the SI-base value into it; for a count problem the
// value is already the count. Returns { value, unitLabel, warning }.
function answerView(siValue, quantity, problem) {
  const U = U_ || null;
  const answerUnit = (problem && (problem.answerUnit || problem.unit)) || "";
  if (!U || !quantity || U.dimEqual(quantity.dim, U.zeroDim())) {
    // dimensionless: value is the count; label is the problem's unit word
    return { value: siValue, unitLabel: answerUnit || "", warning: null };
  }
  const target = U.parseUnit(answerUnit);
  if (target.ok && U.dimEqual(target.dim, quantity.dim)) {
    return { value: siValue / target.scale, unitLabel: answerUnit, warning: null };
  }
  // dimensions don't match the answer unit — show SI base + a soft warning
  return {
    value: siValue,
    unitLabel: U.dimString(quantity.dim),
    warning:
      target.ok && !U.dimEqual(target.dim, quantity.dim)
        ? `Heads up: your factors combine to ${U.dimString(quantity.dim)}, but the answer is in ${
            answerUnit || "a count"
          }. Check your units.`
        : null,
  };
}

function scoreChainV2(rows, problem) {
  const evalRes = evalWorksheet(rows);
  if (evalRes.empty) {
    return { empty: true };
  }
  let value = evalRes.value; // SI base (if unit engine active) or raw number
  const warnings = evalRes.warnings.slice();

  // Convert SI-base value into the problem's answer unit when that unit is
  // physical (length/time/mass/etc). For dimensionless count problems the
  // value already equals the count, so no conversion is needed.
  const conv = answerView(evalRes.value, evalRes.quantity, problem);
  value = conv.value;
  if (conv.warning) warnings.push(conv.warning);

  const off = ordersOff(Math.abs(value), problem.answer);
  const tol = problem.tolerance ?? 1;
  let verdict;
  if (off <= tol * 0.5) verdict = "excellent";
  else if (off <= tol) verdict = "good";
  else if (off <= tol + 1) verdict = "close";
  else verdict = "off";

  const leaves = worksheetLeaves(rows);
  const { diagnostics, worst } = diagnoseFactors(leaves, problem);

  return {
    product: value,
    quantity: evalRes.quantity,
    unitStr: evalRes.unitStr,
    ordersOff: off,
    tol,
    verdict,
    diagnostics,
    worst,
    warnings,
    empty: false,
  };
}

// =====================================================================
// Calibration scoring              [feature 2]
// =====================================================================
//
// The user gives a 90% confidence interval [low, high]. We:
//   - record a hit (truth inside interval) or miss, for the calibration curve
//   - score the interval with an interval (Winkler) score on a log scale:
//     narrow intervals that contain the truth score best; if you miss, you're
//     penalised in proportion to how far outside you landed.
function scoreCalibration(low, high, truth) {
  if (!(low > 0) || !(high > 0) || high < low) {
    return { error: "Enter a positive range with low ≤ high." };
  }
  const L = Math.log10(low);
  const H = Math.log10(high);
  const T = Math.log10(truth);
  const width = H - L; // in orders of magnitude
  const alpha = 0.1; // for a 90% interval
  let penalty = 0;
  if (T < L) penalty = (2 / alpha) * (L - T);
  else if (T > H) penalty = (2 / alpha) * (T - H);
  const intervalScore = width + penalty; // lower is better (orders of magnitude)
  const hit = T >= L && T <= H;

  // Convert to a friendly 0..100 "points" score: reward tight + correct.
  // Base 100, subtract for width and for penalty.
  let points = Math.max(0, Math.round(100 - 18 * width - 30 * penalty));

  let verdict;
  if (!hit) verdict = "missed";
  else if (width <= 1) verdict = "sharp";
  else if (width <= 2) verdict = "solid";
  else verdict = "wide";

  return { hit, width, penalty, intervalScore, points, verdict };
}

// =====================================================================
// Persistent state (localStorage)
// =====================================================================
const STORE_KEY = "fermi.state.v1";

function loadState() {
  if (typeof localStorage === "undefined") return defaultState();
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return defaultState();
    const s = JSON.parse(raw);
    return { ...defaultState(), ...s };
  } catch {
    return defaultState();
  }
}

function defaultState() {
  return {
    solved: {}, // problemId -> { off, verdict, date, hintsUsed, calib? }
    streak: 0,
    bestStreak: 0,
    lastSolvedDate: null, // YYYY-MM-DD
    totalAttempts: 0,
    // calibration curve buckets: we just track hits/total for 90% intervals
    calib: { hits: 0, total: 0 },
    dailyDone: {}, // dateStr -> result summary
    history: [], // recent results, newest last
  };
}

function saveState(state) {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(state));
  } catch {
    /* ignore quota errors */
  }
}

function todayStr(d = new Date()) {
  // local date, YYYY-MM-DD
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function dayDiff(a, b) {
  // whole-day difference between YYYY-MM-DD strings
  const da = new Date(a + "T00:00:00");
  const db = new Date(b + "T00:00:00");
  return Math.round((db - da) / 86400000);
}

// Record a solved attempt; updates streaks + history. Returns updated state.
function recordResult(state, problem, result) {
  state = { ...state };
  state.totalAttempts++;

  const today = todayStr();
  const entry = {
    id: problem.id,
    title: problem.title,
    off: result.ordersOff,
    verdict: result.verdict,
    date: today,
    hintsUsed: result.hintsUsed || 0,
    mode: result.mode || "chain",
  };
  state.solved = { ...state.solved, [problem.id]: entry };
  state.history = [...state.history.slice(-49), entry];

  // Streak logic: a "win" is within tolerance.
  const win = result.ordersOff <= (problem.tolerance ?? 1) + 1e-9;
  if (win) {
    if (state.lastSolvedDate === today) {
      // already counted today; keep streak
    } else if (
      state.lastSolvedDate &&
      dayDiff(state.lastSolvedDate, today) === 1
    ) {
      state.streak += 1;
    } else if (state.lastSolvedDate === null) {
      state.streak = 1;
    } else if (dayDiff(state.lastSolvedDate, today) === 0) {
      // same day
    } else {
      state.streak = 1; // streak broken, restart
    }
    state.lastSolvedDate = today;
    state.bestStreak = Math.max(state.bestStreak, state.streak);
  }

  // Calibration accounting
  if (result.calib && typeof result.calib.hit === "boolean") {
    state.calib = {
      hits: state.calib.hits + (result.calib.hit ? 1 : 0),
      total: state.calib.total + 1,
    };
  }

  return state;
}

function recordDaily(state, dateStr, summary) {
  state = { ...state };
  state.dailyDone = { ...state.dailyDone, [dateStr]: summary };
  return state;
}

// =====================================================================
// Share text  [feature 5 — Wordle-style spoiler-free sharing]
// =====================================================================
function shareText(problem, result, state) {
  const date = problem.dateStr || todayStr();
  const off = result.ordersOff;
  // emoji target ring based on accuracy
  let ring;
  if (off <= 0.25) ring = "🎯";
  else if (off <= 0.5) ring = "🟢";
  else if (off <= 1) ring = "🟡";
  else if (off <= 2) ring = "🟠";
  else ring = "🔴";

  const hints = "💡".repeat(result.hintsUsed || 0) || "—";
  const calLine =
    result.calib && typeof result.calib.hit === "boolean"
      ? `\nRange: ${result.calib.hit ? "✅ contained the answer" : "❌ missed"}`
      : "";
  return (
    `Daily Fermi ${date} ${ring}\n` +
    `Within ${off < 0.05 ? "spot on" : off.toFixed(1) + " orders"} of the answer\n` +
    `Hints used: ${hints}\n` +
    `Streak: ${state.streak}🔥${calLine}\n` +
    `Play: a Fermi estimation game`
  );
}

const ENGINE = {
  ordersOff,
  sci,
  human,
  sigfig,
  evalExpr,
  evalCalc,
  referenceFactors,
  referenceProduct,
  evalGroup,
  evalWorksheet,
  worksheetLeaves,
  scoreChain,
  scoreChainV2,
  answerView,
  scoreCalibration,
  loadState,
  saveState,
  defaultState,
  todayStr,
  dayDiff,
  recordResult,
  recordDaily,
  shareText,
};

if (typeof window !== "undefined") window.ENGINE = ENGINE;
if (typeof module !== "undefined" && module.exports) module.exports = ENGINE;
