/*
 * Headless smoke test for app.js using a hand-rolled minimal DOM.
 * This is NOT a full browser — it implements just enough of the DOM,
 * localStorage and navigator surface that app.js touches, so we can load
 * all scripts in order and drive the core flows to catch runtime errors
 * (undefined refs, bad API calls) that `node --check` cannot.
 *
 * Run with: node smoke.js
 */
const fs = require("fs");
const path = require("path");
const vm = require("vm");

let failures = 0;
function check(name, cond) {
  if (!cond) {
    failures++;
    console.log("FAIL  " + name);
  }
}

// ---- Minimal DOM ----------------------------------------------------------
let idSeq = 0;
class El {
  constructor(tag) {
    this.tagName = (tag || "div").toUpperCase();
    this.children = [];
    this.parentNode = null;
    this._listeners = {};
    this.style = {};
    this.dataset = {};
    this._classes = new Set();
    this._html = "";
    this._value = "";
    this._attrs = {};
    this.disabled = false;
    this._id = null;
    this._textContent = "";
    this.title = "";
    this.placeholder = "";
    this._uid = ++idSeq;
  }
  set id(v) {
    this._id = v;
  }
  get id() {
    return this._id;
  }
  set className(v) {
    this._classes = new Set(String(v).split(/\s+/).filter(Boolean));
  }
  get className() {
    return [...this._classes].join(" ");
  }
  get classList() {
    const c = this._classes;
    return {
      add: (...n) => n.forEach((x) => c.add(x)),
      remove: (...n) => n.forEach((x) => c.delete(x)),
      toggle: (n, force) => {
        const has = c.has(n);
        const want = force === undefined ? !has : force;
        if (want) c.add(n);
        else c.delete(n);
        return want;
      },
      contains: (n) => c.has(n),
    };
  }
  set textContent(v) {
    this._textContent = String(v);
    this.children = [];
    this._html = "";
  }
  get textContent() {
    return this._textContent;
  }
  set value(v) {
    this._value = v;
  }
  get value() {
    return this._value;
  }
  set innerHTML(html) {
    this._html = String(html);
    this.children = [];
    parseInto(this, this._html);
  }
  get innerHTML() {
    return this._html;
  }
  appendChild(child) {
    child.parentNode = this;
    this.children.push(child);
    return child;
  }
  prepend(child) {
    child.parentNode = this;
    this.children.unshift(child);
  }
  insertAdjacentHTML(_pos, html) {
    this._html += html;
    parseInto(this, html, true);
  }
  removeChild(c) {
    const i = this.children.indexOf(c);
    if (i >= 0) this.children.splice(i, 1);
  }
  addEventListener(type, fn) {
    (this._listeners[type] = this._listeners[type] || []).push(fn);
  }
  dispatch(type, ev = {}) {
    (this._listeners[type] || []).forEach((fn) =>
      fn({ preventDefault() {}, target: this, ...ev })
    );
  }
  dispatchEvent(ev) {
    const type = ev && ev.type ? ev.type : ev;
    this.dispatch(type, { target: this });
    return true;
  }
  getAttribute(name) {
    if (name === "value") return this._value;
    if (name === "class") return this.className;
    if (name === "id") return this._id;
    return this._attrs[name] != null ? this._attrs[name] : null;
  }
  click() {
    this.dispatch("click");
  }
  focus() {}
  select() {}
  scrollIntoView() {}
  _all() {
    const out = [];
    const walk = (n) => {
      for (const c of n.children) {
        out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  _match(sel, n) {
    if (sel.startsWith("#")) return n._id === sel.slice(1);
    if (sel.startsWith(".")) return n._classes.has(sel.slice(1));
    // tag or [data-x] — keep it simple
    const m = sel.match(/^(\w+)?(?:\[data-([\w-]+)(?:="([^"]*)")?\])?$/);
    if (m) {
      if (m[1] && n.tagName !== m[1].toUpperCase()) return false;
      if (m[2]) {
        const key = m[2].replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (!(key in n.dataset)) return false;
        if (m[3] !== undefined && n.dataset[key] !== m[3]) return false;
      }
      return true;
    }
    return false;
  }
  querySelector(sel) {
    const list = this.querySelectorAll(sel);
    return list.length ? list[0] : null;
  }
  querySelectorAll(sel) {
    // Support descendant (" ") and child (">") combinators, right-to-left.
    const raw = sel.trim().split(/\s+/).filter(Boolean);
    if (raw.length === 1) {
      return this._all().filter((n) => this._match(raw[0], n));
    }
    const last = raw[raw.length - 1];
    let candidates = this._all().filter((n) => this._match(last, n));
    let childOnly = false;
    for (let p = raw.length - 2; p >= 0; p--) {
      const sub = raw[p];
      if (sub === ">") {
        childOnly = true;
        continue;
      }
      const direct = childOnly;
      childOnly = false;
      candidates = candidates.filter((n) => {
        if (direct) {
          // immediate parent must match (and not be the search root)
          return !!n.parentNode && this._match(sub, n.parentNode);
        }
        let cur = n.parentNode;
        while (cur && cur !== this) {
          if (this._match(sub, cur)) return true;
          cur = cur.parentNode;
        }
        return false;
      });
    }
    return candidates;
  }
}

// Extremely small HTML parser: good enough to materialise the elements
// app.js queries by id / class / data-attr. It captures id, class, data-*,
// value, placeholder and nested tags. Not spec-compliant; just pragmatic.
function parseInto(root, html, append) {
  if (!append) root.children = [];
  const stack = [root];
  const tagRe = /<(\/?)([a-zA-Z0-9]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>/g;
  let m;
  while ((m = tagRe.exec(html))) {
    const [, closing, tag, attrs, selfClose] = m;
    if (closing) {
      if (stack.length > 1) stack.pop();
      continue;
    }
    const el = new El(tag);
    // attributes
    const attrRe = /([\w-]+)(?:="([^"]*)")?/g;
    let a;
    while ((a = attrRe.exec(attrs))) {
      const name = a[1];
      const val = a[2] != null ? a[2] : "";
      if (!name) continue;
      el._attrs[name] = val;
      if (name === "id") el._id = val;
      else if (name === "class") el.className = val;
      else if (name === "value") el._value = val;
      else if (name === "placeholder") el.placeholder = val;
      else if (name === "title") el.title = val;
      else if (name === "disabled") el.disabled = true;
      else if (name.startsWith("data-")) {
        const key = name.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        el.dataset[key] = val;
      }
    }
    stack[stack.length - 1].appendChild(el);
    const isVoid = /^(input|img|br|hr|meta|link)$/i.test(tag);
    if (!selfClose && !isVoid) stack.push(el);
  }
}

// ---- document / window / globals -----------------------------------------
const root = new El("html");
const body = new El("body");
root.appendChild(body);

function buildBaseDom() {
  // Mirror the static structure app.js expects from index.html.
  body.innerHTML = `
    <main id="app"></main>
    <button id="calcToggle"></button>
    <div id="calcDock" class="hidden">
      <button id="calcClose"></button>
      <button id="calcLookup"></button>
      <input id="calcInput" />
      <div id="calcResult"></div>
      <div id="calcTape"></div>
    </div>
    <div id="toast" class="hidden"></div>
    <div id="streakNum"></div>
    <nav>
      <button class="mode-btn active" data-mode="daily"></button>
      <button class="mode-btn" data-mode="practice"></button>
      <button class="mode-btn" data-mode="browse"></button>
      <button class="mode-btn" data-mode="stats"></button>
    </nav>`;
}
buildBaseDom();

const store = {};
const documentObj = {
  readyState: "complete",
  body,
  addEventListener(t, fn) {
    if (t === "DOMContentLoaded") fn();
  },
  querySelector: (s) => root.querySelector(s),
  querySelectorAll: (s) => root.querySelectorAll(s),
  createElement: (t) => new El(t),
  execCommand: () => true,
};

const sandbox = {
  console,
  setTimeout,
  clearTimeout,
  Event: class Event {
    constructor(type) {
      this.type = type;
    }
  },
  Math,
  Date,
  JSON,
  isFinite,
  parseFloat,
  parseInt,
  Number,
  String,
  Array,
  Object,
  document: documentObj,
  navigator: {}, // no share/clipboard -> exercises fallback paths
  localStorage: {
    getItem: (k) => (k in store ? store[k] : null),
    setItem: (k, v) => {
      store[k] = String(v);
    },
    removeItem: (k) => {
      delete store[k];
    },
  },
  confirm: () => true,
  alert: () => {},
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

function load(file) {
  const code = fs.readFileSync(path.join(__dirname, file), "utf8");
  vm.runInContext(code, sandbox, { filename: file });
}

// Load in the same order as index.html
["units.js", "references.js", "problems.js", "generator.js", "engine.js", "app.js"].forEach(
  load
);

// ---- Drive the app --------------------------------------------------------
sandbox.__refCount = sandbox.REFLIB.REFERENCES.length;
const appEl = root.querySelector("#app");
check("app view rendered (daily)", appEl.innerHTML.includes("Daily Fermi"));
check("problem card present", !!root.querySelector("#problemCard"));
check("worksheet present by default", !!root.querySelector("#worksheet"));

// Fill in a reasoning chain and submit.
function setVal(sel, v) {
  const el = root.querySelector(sel);
  el._value = v;
  el.dispatch("input", { target: el });
}
const valInputs = root.querySelectorAll("#wsRows .ws-row .val");
check("worksheet has value inputs", valInputs.length >= 2);
valInputs[0]._value = "3e6";
valInputs[0].dispatch("input", { target: valInputs[0] });
valInputs[1]._value = "1/24";
valInputs[1].dispatch("input", { target: valInputs[1] });
check("running estimate updated", root.querySelector("#wsRunning").textContent !== "—");

root.querySelector("#submitBtn").click();
check("result rendered after submit", !!root.querySelector("#resultBox .result"));
check("reference solution shown", !!root.querySelector(".solution"));

// ---- NEW: unit dropdowns on a worksheet row ----
const magSelects = root.querySelectorAll("#wsRows .ws-row .u-mag");
const unitSelects = root.querySelectorAll("#wsRows .ws-row .u-unit");
check("worksheet rows have magnitude dropdowns", magSelects.length >= 2);
check("worksheet rows have unit dropdowns", unitSelects.length >= 2);
check(
  "unit dropdown lists optgroups + Other",
  root.querySelectorAll("#wsRows .ws-row .u-unit option").some((o) => o.getAttribute("value") === "__other__")
);

// ---- NEW: selecting a magnitude scales the factor (the million bug) ----
// Set first row to 20, pick magnitude = million -> running should be ~2e7
valInputs[0]._value = "20";
valInputs[0].dispatch("input", { target: valInputs[0] });
valInputs[1]._value = "1";
valInputs[1].dispatch("input", { target: valInputs[1] });
magSelects[0]._value = "million";
magSelects[0].dispatch("change", { target: magSelects[0] });
{
  const running = root.querySelector("#wsRunning").textContent;
  // 20 million * 1 = 2e7 -> rendered as "2 × 10^7" (human ~20 million)
  check("magnitude word scales the factor", /10\^7|20,?000,?000|20 million/.test(running));
}

// ---- NEW: "Other…" reveals a free-text unit box ----
unitSelects[0]._value = "__other__";
unitSelects[0].dispatch("change", { target: unitSelects[0] });
const otherBox = root.querySelectorAll("#wsRows .ws-row .u-other")[0];
check("Other reveals free-text unit", otherBox && !otherBox.className.includes("hidden"));

// ---- NEW: per-row operator selectors exist (non-first rows) ----
check("operator selectors present", root.querySelectorAll("#wsRows .op-sel").length >= 1);

// ---- NEW: add a group and a row inside it ----
root.querySelector("#wsAddGroup").click();
check("group rendered", !!root.querySelector(".ws-group"));
check("group has inner rows", root.querySelectorAll(".ws-group .ws-group-rows .ws-row").length >= 2);
check("group has groupOp select", !!root.querySelector(".group-op-sel"));
const grpAdd = root.querySelector(".grp-add");
const beforeRows = root.querySelectorAll(".ws-group .ws-group-rows .ws-row").length;
grpAdd.click();
check("group + row adds a row", root.querySelectorAll(".ws-group .ws-group-rows .ws-row").length === beforeRows + 1);

// fill the group rows (a sum group) to verify subtotal computes
const groupValInputs = root.querySelectorAll(".ws-group .ws-group-rows .ws-row .val");
groupValInputs[0]._value = "3";
groupValInputs[0].dispatch("input", { target: groupValInputs[0] });
groupValInputs[1]._value = "4";
groupValInputs[1].dispatch("input", { target: groupValInputs[1] });
check("group subtotal shown", /=/.test(root.querySelector(".grp-subtotal").textContent || ""));

// ---- NEW: lookups panel opens and inserts a reference as a factor ----
root.querySelector("#wsLookup").click();
check("lookup overlay opens", !!root.querySelector("#lookupOverlay .lookup-modal"));
check("lookup lists items", root.querySelectorAll(".lookup-item").length > 0);
// search filter
const lookupSearch = root.querySelector("#lookupSearch");
lookupSearch._value = "marble";
lookupSearch.dispatch("input", { target: lookupSearch });
const marbleItems = root.querySelectorAll(".lookup-item");
check("lookup search filters", marbleItems.length >= 1 && marbleItems.length < sandbox.__refCount);
// click first result -> inserts a factor
marbleItems[0].click();
check("lookup closes after insert", root.querySelector("#lookupOverlay").className.includes("hidden"));
// the inserted factor carries a value...
check(
  "reference inserted as factor (value set)",
  root.querySelectorAll("#wsRows .ws-row .val").some((v) => (v.value || "").length > 0)
);
// ...and its unit dropdown has the reference unit selected (cm for a marble)
check(
  "reference unit reflected in dropdown",
  root
    .querySelectorAll("#wsRows .ws-row .u-unit option")
    .some((o) => o.getAttribute("value") === "cm" && o._attrs && "selected" in o._attrs)
);

// Hints
root.querySelector("#hintBtn").click();
check("hint appeared", root.querySelectorAll("#hintsBox .hint").length === 1);

// Switch to single-guess mode and submit a number.
const seg = root.querySelector("#answerModeSeg");
const singleBtn = seg.querySelectorAll("button").find((b) => b.dataset.am === "single");
singleBtn.click();
check("single input present", !!root.querySelector("#singleInput"));
setVal("#singleInput", "5e5");
root.querySelector("#submitBtn").click();
check("single result rendered", !!root.querySelector("#resultBox .result"));

// Switch to range mode and submit an interval.
const seg2 = root.querySelector("#answerModeSeg");
const rangeBtn = seg2.querySelectorAll("button").find((b) => b.dataset.am === "range");
rangeBtn.click();
setVal("#rangeLow", "1e5");
setVal("#rangeHigh", "1e7");
root.querySelector("#submitBtn").click();
check("range result rendered", !!root.querySelector("#resultBox .result"));
check("mode help text present", !!root.querySelector("#modeHelp"));

// Share button must run without throwing (no navigator.share/clipboard here,
// so it exercises the document.execCommand fallback path).
let shareThrew = false;
try {
  root.querySelector("#shareBtn").click();
} catch (e) {
  shareThrew = true;
  console.log("  share error:", e.message);
}
check("share works (fallback copy path)", !shareThrew);

// Verify share text is well-formed for the current (daily) problem.
const shareTxt = sandbox.ENGINE.shareText(
  sandbox.GEN.generateDaily(sandbox.ENGINE.todayStr()),
  { ordersOff: 0.4, hintsUsed: 1, calib: { hit: true, width: 1.2 } },
  sandbox.ENGINE.loadState()
);
check("share text mentions Daily Fermi", shareTxt.includes("Daily Fermi"));
check("share text mentions streak", /Streak:/.test(shareTxt));
check("share text includes range line when calibrated", /Range:/.test(shareTxt));

// Navigate modes
function clickMode(m) {
  root.querySelectorAll(".mode-btn").find((b) => b.dataset.mode === m).click();
}
clickMode("practice");
check("practice view", root.querySelector("#app").innerHTML.includes("Practice"));
check("practice has a problem", !!root.querySelector("#problemCard"));

// You can switch BACK to any mode (regression: "no way to change").
check("mode help present on fresh card", !!root.querySelector("#modeHelp"));
const seg3 = root.querySelector("#answerModeSeg");
seg3.querySelectorAll("button").find((b) => b.dataset.am === "single").click();
check("can switch chain->single", !!root.querySelector("#singleInput"));
check("mode help updates on switch", /one number/i.test(root.querySelector("#modeHelp").textContent));
seg3.querySelectorAll("button").find((b) => b.dataset.am === "chain").click();
check("can switch back to chain", !!root.querySelector("#wsRows"));

clickMode("browse");
check("browse view", root.querySelector("#app").innerHTML.includes("Browse the classics"));
check("browse lists problems", root.querySelectorAll(".problem-item").length > 0);

// open a browse problem and exercise the "Show solution" (give up) path
root.querySelectorAll(".problem-item")[0].click();
check("browse problem opened", !!root.querySelector("#problemCard"));
check("problem with starter facts shows givens", !!root.querySelector(".givens"));
check("starter facts hidden until revealed", root.querySelectorAll("#givensList li").length === 0);
root.querySelector("#givenBtn").click();
check("reveal shows one starter fact", root.querySelectorAll("#givensList li").length === 1);
let giveUpThrew = false;
try {
  root.querySelector("#giveUpBtn").click();
} catch (e) {
  giveUpThrew = true;
  console.log("  give-up error:", e.message);
}
check("show-solution path works", !giveUpThrew);
check("solution shown after give up", !!root.querySelector(".solution"));

clickMode("stats");
check("stats view", root.querySelector("#app").innerHTML.includes("Your stats"));
check("stats shows calibration", root.querySelector("#app").innerHTML.includes("Calibration"));

// Calculator dock
root.querySelector("#calcToggle").click();
const calcInput = root.querySelector("#calcInput");
calcInput._value = "3e6 / 24";
calcInput.dispatch("input", { target: calcInput });
check("calc computed", root.querySelector("#calcResult").textContent.includes("="));
calcInput.dispatch("keydown", { key: "Enter", target: calcInput });
check("calc tape recorded", root.querySelectorAll("#calcTape .tape-row").length === 1);

// ---- NEW: unit conversion in the calculator ----
calcInput._value = "12 ft to m";
calcInput.dispatch("input", { target: calcInput });
check("calc converts units", /m/.test(root.querySelector("#calcResult").textContent));
check(
  "calc conversion value correct",
  root.querySelector("#calcResult").textContent.includes("3.66") ||
    root.querySelector("#calcResult").textContent.includes("3.7")
);
// ---- NEW: lookups button on the calculator inserts a term ----
root.querySelector("#calcLookup").click();
check("calc lookup opens overlay", !!root.querySelector("#lookupOverlay .lookup-modal"));
const calcRefItem = root.querySelectorAll(".lookup-item")[0];
calcInput._value = "";
calcRefItem.click();
check("calc lookup inserts into input", (calcInput.value || "").length > 0);

// State persisted. Switching answer modes mid-problem records once PER mode
// (so trying chain + single + range tracks all three, but re-submitting the
// same mode won't double-count). We submitted three distinct modes on the
// daily problem before navigating, so expect at least 3 attempts.
check("state persisted to storage", "fermi.state.v1" in store);
const saved = JSON.parse(store["fermi.state.v1"]);
check("attempts recorded per mode (>=3)", saved.totalAttempts >= 3);
check("calibration tracked from range submit", saved.calib.total >= 1);

console.log(
  failures === 0
    ? "\nsmoke: all checks passed ✅"
    : `\nsmoke: ${failures} checks FAILED ❌`
);
process.exit(failures ? 1 : 0);
