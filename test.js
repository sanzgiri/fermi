// Quick sanity tests for the engine + generator (run with: node test.js)
const E = require("./engine.js");
const GEN = require("./generator.js");
const PROBLEMS = require("./problems.js");

let pass = 0,
  fail = 0;
function ok(name, cond) {
  if (cond) {
    pass++;
    // console.log("  ok  " + name);
  } else {
    fail++;
    console.log("FAIL  " + name);
  }
}
function approx(a, b, tol = 1e-6) {
  return Math.abs(a - b) <= tol * Math.max(1, Math.abs(a), Math.abs(b));
}

// ---- evalExpr ----
ok("eval plain", E.evalExpr("2+3").value === 5);
ok("eval e-notation", E.evalExpr("3e6").value === 3e6);
ok("eval 10^ notation", approx(E.evalExpr("3*10^6").value, 3e6));
ok("eval × and ^", approx(E.evalExpr("3 × 10^6").value, 3e6));
ok("eval x as multiply", approx(E.evalExpr("3 x 10^6").value, 3e6));
ok("eval k suffix", approx(E.evalExpr("5k").value, 5000));
ok("eval M suffix", approx(E.evalExpr("2.5M").value, 2.5e6));
ok("eval pi", approx(E.evalExpr("pi").value, Math.PI));
ok("eval sqrt", approx(E.evalExpr("sqrt(16)").value, 4));
ok("eval division", approx(E.evalExpr("50000/400").value, 125));
ok("eval rejects letters", E.evalExpr("foo(2)").error !== null);
ok("eval rejects injection", E.evalExpr("process.exit(1)").error !== null);
ok("eval empty -> null", E.evalExpr("").value === null);

// ---- sci / human ----
ok("sci 50000", E.sci(50000) === "5 × 10^4");
ok("sci 1", E.sci(1) === "1");
ok("human 50000", E.human(50000) === "50,000");

// ---- ordersOff ----
ok("ordersOff same", E.ordersOff(100, 100) === 0);
ok("ordersOff 10x", approx(E.ordersOff(1000, 100), 1));
ok("ordersOff 100x", approx(E.ordersOff(10000, 100), 2));

// ---- scoreChain on the piano problem ----
const piano = PROBLEMS.find((p) => p.id === "piano-tuners");
const goodChain = [
  { label: "pop", value: 3e6 },
  { label: "1/household size", value: 1 / 3 },
  { label: "piano fraction", value: 0.05 },
  { label: "tunings/yr", value: 1 },
  { label: "1/(tunings per tuner)", value: 1 / 400 },
];
const r1 = E.scoreChain(goodChain, piano);
ok("chain product ≈ answer", E.ordersOff(r1.product, piano.answer) < 0.5);
ok("chain verdict good/excellent", ["good", "excellent"].includes(r1.verdict));

// a chain that's 100x too high
const badChain = [
  { label: "pop", value: 3e6 },
  { label: "piano fraction", value: 5 }, // absurd: 500%
];
const r2 = E.scoreChain(badChain, piano);
ok("bad chain flagged off/close", ["off", "close"].includes(r2.verdict));

// ---- scoreCalibration ----
const c1 = E.scoreCalibration(50, 500, 125);
ok("calib hit", c1.hit === true);
ok("calib points >0", c1.points > 0);
const c2 = E.scoreCalibration(1000, 5000, 125);
ok("calib miss", c2.hit === false);
const c3 = E.scoreCalibration(100, 150, 125);
ok("calib sharp verdict", c3.verdict === "sharp");
ok("calib bad range error", E.scoreCalibration(500, 100, 125).error != null);

// ---- streak logic ----
let st = E.defaultState();
st = E.recordResult(st, piano, { ordersOff: 0.2, verdict: "excellent", mode: "chain" });
ok("streak starts at 1", st.streak === 1);
ok("best streak 1", st.bestStreak === 1);

// ---- generator determinism ----
const d1 = GEN.generateDaily("2026-06-19");
const d2 = GEN.generateDaily("2026-06-19");
ok("daily deterministic question", d1.question === d2.question);
ok("daily deterministic answer", d1.answer === d2.answer);
const d3 = GEN.generateDaily("2026-06-20");
ok("different day -> (usually) different", d1.id !== d3.id);
ok("generated problem has steps", Array.isArray(d1.steps) && d1.steps.length > 0);
ok("generated answer positive", d1.answer > 0);

// generated problems' reference chain should reproduce the answer within ~1 order
let chainOk = 0;
for (let i = 0; i < 50; i++) {
  const p = GEN.generateProblem(i + 1);
  const prod = E.referenceProduct(p);
  if (E.ordersOff(prod, p.answer) <= 1.0) chainOk++;
}
ok("generated chains reproduce answer (≥45/50)", chainOk >= 45);

// static problems' reference chain should reproduce their stated answer
let staticOk = 0;
for (const p of PROBLEMS) {
  const prod = E.referenceProduct(p);
  if (E.ordersOff(prod, p.answer) <= 1.0) staticOk++;
  else console.log(`   chain mismatch: ${p.id} prod=${E.sci(prod)} ans=${E.sci(p.answer)}`);
}
ok(`static chains reproduce answer (${staticOk}/${PROBLEMS.length})`, staticOk >= PROBLEMS.length - 2);

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
