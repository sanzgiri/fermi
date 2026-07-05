/* ===================================================================
   Fermi — app controller (no framework, just the DOM)
   Wires together all six features:
     1. Reasoning-chain worksheet + per-factor diagnosis
     2. Calibration (90% interval) mode + calibration curve in Stats
     3. Order-of-magnitude calculator dock
     4. Procedural generation (Practice = endless generated queue)
     5. Daily Fermi + spoiler-free share text
     6. Reference solution, fun reveal, sources, streaks & history
   =================================================================== */
(function () {
  "use strict";

  const E = window.ENGINE;
  const GEN = window.GEN;
  const STATIC = window.PROBLEMS;

  // ---- app state (in-memory; persistent bits go through ENGINE) ----------
  let state = E.loadState();
  let mode = "daily";
  let current = null; // current problem object
  let answerMode = "chain"; // "chain" | "single" | "range"
  let hintsShown = 0;
  let givensShown = 0;
  let solvedThis = false; // already submitted current problem (any mode)
  let recordedModes = new Set(); // answer modes already recorded for this mount
  let practiceQueue = [];
  let browseFilter = "All";

  const $ = (sel, root = document) => root.querySelector(sel);

  // ---- optional LLM problem source (serverless /api/generate) -------------
  // Static hosts (GitHub Pages) have no /api → this simply fails and callers
  // fall back to the procedural generator. On Vercel/Netlify it returns a
  // server-validated problem (factor chain already checked by the function).
  async function llmProblem(opts = {}) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 12000);
    try {
      const r = await fetch("/api/generate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          category: opts.category,
          difficulty: opts.difficulty || 2,
        }),
        signal: ctrl.signal,
      });
      if (!r.ok) return null; // 429/502/422 etc → caller falls back
      const p = await r.json();
      if (!p || p.fallback || !Array.isArray(p.steps)) return null;
      return p;
    } catch (_) {
      return null; // no endpoint / offline / timeout → fall back
    } finally {
      clearTimeout(timer);
    }
  }
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const app = $("#app");

  // =====================================================================
  // Helpers
  // =====================================================================
  function emojiFor(off) {
    if (off <= 0.25) return "🎯";
    if (off <= 0.5) return "🟢";
    if (off <= 1) return "🟡";
    if (off <= 2) return "🟠";
    return "🔴";
  }
  function diffLabel(d) {
    return ["", "Easy", "Medium", "Hard"][d] || "—";
  }
  function escapeHtml(s) {
    return String(s).replace(
      /[&<>"']/g,
      (c) =>
        ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );
  }
  function toast(msg, ms = 2200) {
    const t = $("#toast");
    t.textContent = msg;
    t.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => t.classList.add("hidden"), ms);
  }
  function persist() {
    E.saveState(state);
    renderStreak();
  }
  function renderStreak() {
    $("#streakNum").textContent = state.streak || 0;
  }

  // =====================================================================
  // Problem card + solving views   [features 1, 2, 6]
  // =====================================================================
  function pillRow(p) {
    const gen = p.generated
      ? `<span class="pill gen">generated</span>`
      : "";
    return `
      <div class="pill-row">
        <span class="pill cat">${escapeHtml(p.category)}</span>
        <span class="pill diff${p.difficulty}">${diffLabel(p.difficulty)}</span>
        ${gen}
      </div>`;
  }

  // "Givens" — anchor facts available for problems that need outside
  // knowledge the solver couldn't reasonably guess (e.g. per-query water use).
  // They are AVAILABLE but not shown up front: revealed one at a time, like a
  // hint, so the keen solver can try cold first. Each given: {label,value,source?}.
  function givensHtml(p) {
    if (!p.givens || !p.givens.length) return "";
    return `<div class="givens" id="givensBox">
      <div class="givens-head">📌 ${p.givens.length} starter fact${p.givens.length > 1 ? "s" : ""} available
        <button class="btn ghost tiny" id="givenBtn">Reveal a fact</button></div>
      <ul id="givensList"></ul></div>`;
  }

  // The reasoning-chain worksheet: ordered rows that combine with operators,
  // carry optional units, and may include grouped sub-calculations.
  function worksheetHtml() {
    return `
      <div class="worksheet" id="worksheet">
        <div class="ws-title">
          <span>Your reasoning — break it into factors</span>
          <span class="muted" id="wsCount"></span>
        </div>
        <div class="ws-colhead">
          <span></span>
          <span>factor</span>
          <span>value</span>
          <span class="ch-units"><i>magnitude</i><i>unit</i></span>
          <span></span>
        </div>
        <div id="wsRows"></div>
        <div class="ws-actions">
          <button class="ws-add" id="wsAdd">+ factor</button>
          <button class="ws-add" id="wsAddGroup">+ group ( … )</button>
          <button class="ws-add lookup-btn" id="wsLookup">📚 Lookups</button>
        </div>
        <div class="running" id="wsRunningWrap">
          <span class="label">Running estimate</span>
          <span class="value" id="wsRunning">—</span>
        </div>
        <div class="ws-warn" id="wsWarn"></div>
      </div>`;
  }

  function singleHtml() {
    return `
      <div class="field">
        <label>Your single best estimate</label>
        <div class="field-row">
          <input id="singleInput" placeholder="e.g. 1.2e5 or 120000" inputmode="text" />
        </div>
      </div>`;
  }

  function rangeHtml() {
    return `
      <div class="field">
        <label>Your 90% confidence interval — you're 90% sure the answer is between:</label>
        <div class="field-row">
          <input id="rangeLow" placeholder="low (e.g. 5e4)" />
          <span class="range-sep">to</span>
          <input id="rangeHigh" placeholder="high (e.g. 5e5)" />
        </div>
      </div>`;
  }

  function answerModeHelp() {
    if (answerMode === "chain")
      return "Break the answer into factors you multiply/divide (e.g. population × fraction × rate). You get scored per factor — the best way to learn. 💡 Tip: switch modes above anytime.";
    if (answerMode === "single")
      return "Just one number — your best order-of-magnitude guess. Fastest, no breakdown.";
    return "Give a low–high range you're 90% sure contains the answer. Trains calibration: tight ranges that still contain the truth score best.";
  }
  function answerArea() {
    if (answerMode === "chain") return worksheetHtml();
    if (answerMode === "single") return singleHtml();
    return rangeHtml();
  }

  function renderProblemCard(p, opts = {}) {
    const showModes = opts.showModes !== false;
    const modeSeg = showModes
      ? `<div class="answer-mode">
           <div class="seg" id="answerModeSeg">
             <button data-am="chain" class="${answerMode === "chain" ? "active" : ""}">Reasoning chain</button>
             <button data-am="single" class="${answerMode === "single" ? "active" : ""}">Single guess</button>
             <button data-am="range" class="${answerMode === "range" ? "active" : ""}">Range</button>
           </div>
           <div class="mode-help" id="modeHelp">${answerModeHelp()}</div>
         </div>`
      : "";

    return `
      <div class="card" id="problemCard">
        ${pillRow(p)}
        <div class="question">${escapeHtml(p.question)}</div>
        <div class="q-unit">Answer in: ${escapeHtml(p.unit)}</div>
        ${givensHtml(p)}
        ${modeSeg}
        <div id="answerArea">${answerArea()}</div>
        <div class="btn-row">
          <button class="btn primary" id="submitBtn">Check my estimate</button>
          <button class="btn ghost" id="hintBtn">💡 Hint</button>
          <button class="btn ghost" id="giveUpBtn">Show solution</button>
        </div>
        <div class="hints" id="hintsBox"></div>
        <div id="resultBox"></div>
      </div>`;
  }

  // ---- worksheet model ----
  // Each row: { id, label, raw, value, unit, op }   op in mul|div|add|sub
  // Group row: { id, kind:'group', label, op, groupOp, rows:[...] }
  let wsRows = [];
  let rowSeq = 0;
  function newRow(extra = {}) {
    return { id: ++rowSeq, label: "", raw: "", value: null, unit: "", op: "mul", ...extra };
  }
  function newGroup() {
    return {
      id: ++rowSeq,
      kind: "group",
      label: "",
      op: "mul",
      groupOp: "add",
      rows: [newRow(), newRow()],
    };
  }
  function defaultRows() {
    return [newRow(), newRow()];
  }

  const OPS = [
    { v: "mul", s: "×" },
    { v: "div", s: "÷" },
    { v: "add", s: "+" },
    { v: "sub", s: "−" },
  ];
  function opSelect(op, cls) {
    return `<select class="op-sel ${cls}">${OPS.map(
      (o) => `<option value="${o.v}" ${o.v === op ? "selected" : ""}>${o.s}</option>`
    ).join("")}</select>`;
  }
  // group inner operator: only one operator for the whole group
  function groupOpSelect(op) {
    const opts = [
      { v: "add", s: "+ (sum)" },
      { v: "sub", s: "− (difference)" },
      { v: "mul", s: "× (product)" },
      { v: "div", s: "÷ (quotient)" },
    ];
    return `<select class="group-op-sel">${opts
      .map((o) => `<option value="${o.v}" ${o.v === op ? "selected" : ""}>${o.s}</option>`)
      .join("")}</select>`;
  }

  // ---- unit dropdowns (magnitude × unit, + "Other…" free-text) -------------
  const U_LIB = window.UNITLIB || {};
  function magOptions(sel) {
    return (U_LIB.MAGNITUDES || [{ value: "", label: "×1" }])
      .map(
        (m) =>
          `<option value="${escapeHtml(m.value)}" ${m.value === sel ? "selected" : ""}>${escapeHtml(
            m.label
          )}</option>`
      )
      .join("");
  }
  function unitOptions(sel) {
    const groups = U_LIB.UNIT_GROUPS || [
      { group: "", units: [{ value: "", label: "—" }] },
    ];
    const other = U_LIB.OTHER_OPTION || { value: "__other__", label: "Other…" };
    let html = "";
    groups.forEach((g) => {
      const opts = g.units
        .map(
          (o) =>
            `<option value="${escapeHtml(o.value)}" ${
              o.value === sel ? "selected" : ""
            }>${escapeHtml(o.label)}</option>`
        )
        .join("");
      html += g.group ? `<optgroup label="${escapeHtml(g.group)}">${opts}</optgroup>` : opts;
    });
    html += `<option value="${other.value}" ${
      other.value === sel ? "selected" : ""
    }>${escapeHtml(other.label)}</option>`;
    return html;
  }
  // Build the magnitude+unit+other cluster for a row from its stored state.
  function unitCluster(r) {
    const split = U_LIB.splitUnit
      ? U_LIB.splitUnit(r.unit || "")
      : { magnitude: "", unit: r.unit || "", other: "" };
    const mag = r.magnitude != null ? r.magnitude : split.magnitude;
    const unitSel = r.unitSel != null ? r.unitSel : split.unit;
    const otherVal = r.other != null ? r.other : split.other;
    const isOther = unitSel === "__other__";
    return `
      <span class="unit-cluster">
        <select class="u-mag" title="magnitude">${magOptions(mag)}</select>
        <select class="u-unit" title="unit">${unitOptions(unitSel)}</select>
        <input class="u-other ${isOther ? "" : "hidden"}" placeholder="unit, e.g. BTU" value="${escapeHtml(
          otherVal
        )}" />
      </span>`;
  }

  function rowHtml(r, idx, isFirst, inGroup) {
    const opCell = isFirst
      ? `<span class="op-first">${inGroup ? "" : "="}</span>`
      : opSelect(r.op, inGroup ? "hidden-in-group" : "");
    return `
      <div class="ws-row" data-id="${r.id}">
        <span class="op-col">${opCell}</span>
        <input class="lbl" placeholder="factor (e.g. population)" value="${escapeHtml(
          r.label || ""
        )}" />
        <input class="val" placeholder="value" value="${
          r.raw != null ? escapeHtml(r.raw) : ""
        }" inputmode="text" />
        ${unitCluster(r)}
        <button class="del" title="remove">✕</button>
      </div>`;
  }

  function groupHtml(g, idx, isFirst) {
    const innerRows = g.rows
      .map((r, i) => rowHtml(r, i, i === 0, true))
      .join("");
    const opCell = isFirst
      ? `<span class="op-first">=</span>`
      : opSelect(g.op, "");
    return `
      <div class="ws-group" data-id="${g.id}">
        <div class="ws-group-head">
          <span class="op-col">${opCell}</span>
          <input class="grp-lbl" placeholder="group name (e.g. room volume)" value="${escapeHtml(
            g.label || ""
          )}" />
          <span class="grp-combine muted">combine with</span>
          ${groupOpSelect(g.groupOp)}
          <button class="del grp-del" title="remove group">✕</button>
        </div>
        <div class="ws-group-rows" data-gid="${g.id}">${innerRows}</div>
        <div class="ws-group-foot">
          <button class="ws-add grp-add" data-gid="${g.id}">+ row</button>
          <span class="grp-subtotal muted" data-gid="${g.id}"></span>
        </div>
      </div>`;
  }

  function renderWsRows() {
    const host = $("#wsRows");
    if (!host) return;
    host.innerHTML = wsRows
      .map((r, i) =>
        r.kind === "group" ? groupHtml(r, i, i === 0) : rowHtml(r, i, i === 0, false)
      )
      .join("");
    bindWsEvents(host);
    updateRunning();
  }

  // find a row (top-level or nested) by id
  function findRow(id) {
    for (const r of wsRows) {
      if (r.id === id) return { row: r, parent: wsRows };
      if (r.kind === "group") {
        const sub = r.rows.find((x) => x.id === id);
        if (sub) return { row: sub, parent: r.rows, group: r };
      }
    }
    return null;
  }

  function bindWsEvents(host) {
    // top-level + nested plain rows
    $$(".ws-row", host).forEach((rowEl) => {
      const id = +rowEl.dataset.id;
      const found = findRow(id);
      if (!found) return;
      const r = found.row;
      const lbl = $(".lbl", rowEl);
      const val = $(".val", rowEl);
      const uMag = $(".u-mag", rowEl);
      const uUnit = $(".u-unit", rowEl);
      const uOther = $(".u-other", rowEl);
      const opSel = $(".op-sel", rowEl);
      lbl && lbl.addEventListener("input", (e) => (r.label = e.target.value));
      val &&
        val.addEventListener("input", (e) => {
          r.raw = e.target.value;
          r.value = E.evalExpr(e.target.value).value;
          updateRunning();
        });
      val &&
        val.addEventListener("keydown", (e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            submit();
          }
        });
      // recompute r.unit from the (magnitude, unit/other) dropdowns
      function syncUnit() {
        const mag = uMag ? uMag.value : "";
        let unitSel = uUnit ? uUnit.value : "";
        r.magnitude = mag;
        r.unitSel = unitSel;
        if (unitSel === "__other__") {
          if (uOther) uOther.classList.remove("hidden");
          const otherTxt = uOther ? uOther.value.trim() : "";
          r.other = otherTxt;
          r.unit = window.UNITLIB.composeUnit(mag, otherTxt);
        } else {
          if (uOther) uOther.classList.add("hidden");
          r.other = "";
          r.unit = window.UNITLIB.composeUnit(mag, unitSel);
        }
        updateRunning();
      }
      uMag && uMag.addEventListener("change", syncUnit);
      uUnit && uUnit.addEventListener("change", syncUnit);
      uOther && uOther.addEventListener("input", syncUnit);
      opSel &&
        opSel.addEventListener("change", (e) => {
          r.op = e.target.value;
          updateRunning();
        });
      $(".del", rowEl).addEventListener("click", () => {
        const idx = found.parent.indexOf(r);
        found.parent.splice(idx, 1);
        if (found.parent === wsRows && wsRows.length === 0) wsRows.push(newRow());
        if (found.group && found.group.rows.length === 0) found.group.rows.push(newRow());
        renderWsRows();
      });
    });

    // group heads
    $$(".ws-group", host).forEach((gEl) => {
      const id = +gEl.dataset.id;
      const g = wsRows.find((x) => x.id === id);
      if (!g) return;
      const gl = $(".grp-lbl", gEl);
      gl && gl.addEventListener("input", (e) => (g.label = e.target.value));
      const gop = $(".group-op-sel", gEl);
      gop &&
        gop.addEventListener("change", (e) => {
          g.groupOp = e.target.value;
          updateRunning();
        });
      const outerOp = $(".ws-group-head .op-sel", gEl);
      outerOp &&
        outerOp.addEventListener("change", (e) => {
          g.op = e.target.value;
          updateRunning();
        });
      $(".grp-del", gEl).addEventListener("click", () => {
        const idx = wsRows.indexOf(g);
        wsRows.splice(idx, 1);
        if (wsRows.length === 0) wsRows.push(newRow());
        renderWsRows();
      });
      $(".grp-add", gEl).addEventListener("click", () => {
        g.rows.push(newRow());
        renderWsRows();
        focusLastIn(g.id);
      });
    });
  }

  function focusLastIn(gid) {
    const rows = $$(`.ws-group-rows[data-gid="${gid}"] .ws-row`);
    const last = rows[rows.length - 1];
    last && $(".lbl", last).focus();
  }

  function updateRunning() {
    const el = $("#wsRunning");
    if (!el) return;
    const res = E.evalWorksheet(wsRows);
    const cnt = $("#wsCount");
    const leaves = E.worksheetLeaves(wsRows);
    if (cnt)
      cnt.textContent = leaves.length
        ? `${leaves.length} factor${leaves.length > 1 ? "s" : ""}`
        : "";

    // per-group subtotals
    $$(".grp-subtotal").forEach((sub) => {
      const gid = +sub.dataset.gid;
      const g = wsRows.find((x) => x.id === gid);
      if (!g) return;
      const r = E.evalGroup(g.rows, g.groupOp || "mul");
      sub.textContent = r.empty
        ? ""
        : `= ${E.sci(r.value, 2)}${r.unitStr ? " " + r.unitStr : ""}`;
    });

    if (res.empty) {
      el.textContent = "—";
    } else {
      // Show the running estimate in the PROBLEM's answer unit so it matches
      // the scored estimate (not the raw SI base unit, which confuses people).
      const view = current ? E.answerView(res.value, res.quantity, current) : null;
      const value = view ? view.value : res.value;
      const label = view ? view.unitLabel : res.unitStr;
      const unitTxt = label && label !== "dimensionless" ? " " + label : "";
      el.textContent = E.sci(value, 1) + unitTxt + "  (" + E.human(value) + ")";
    }

    // soft unit warnings
    const warnBox = $("#wsWarn");
    if (warnBox) {
      const ws = (res.warnings || []).slice(0, 2);
      warnBox.innerHTML = ws.length
        ? ws.map((w) => `<div class="warn-line">⚠️ ${escapeHtml(w)}</div>`).join("")
        : "";
    }
  }

  // =====================================================================
  // Lookups panel  [reference-value hints]
  // =====================================================================
  // Opens a searchable overlay of common reference quantities. Clicking one
  // inserts it as a new worksheet factor (value + unit + label). If a target
  // input element is supplied (e.g. the calculator), it fills that instead.
  let lookupTarget = null;
  function openLookup(target) {
    lookupTarget = target || null;
    let overlay = $("#lookupOverlay");
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.id = "lookupOverlay";
      overlay.className = "lookup-overlay";
      document.body.appendChild(overlay);
    }
    overlay.classList.remove("hidden");
    overlay.innerHTML = `
      <div class="lookup-modal">
        <div class="lookup-head">
          <strong>📚 Reference values</strong>
          <button class="icon-btn" id="lookupClose">✕</button>
        </div>
        <input id="lookupSearch" class="lookup-search" placeholder="Search: marble, bedroom, population, Avogadro…" autocomplete="off" />
        <div class="lookup-results" id="lookupResults"></div>
        <div class="lookup-foot muted">Click a value to ${
          lookupTarget ? "insert into the calculator" : "add it as a factor"
        }.</div>
      </div>`;
    const search = $("#lookupSearch");
    const results = $("#lookupResults");
    const render = (q) => {
      const list = window.REFLIB.searchReferences(q);
      const byCat = {};
      for (const r of list) (byCat[r.category] = byCat[r.category] || []).push(r);
      results.innerHTML = Object.keys(byCat)
        .map(
          (cat) => `
          <div class="lookup-cat">${escapeHtml(cat)}</div>
          ${byCat[cat]
            .map((r, i) => {
              const gi = window.REFLIB.REFERENCES.indexOf(r);
              return `<button class="lookup-item" data-ri="${gi}">
                <span class="li-label">${escapeHtml(r.label)}</span>
                <span class="li-val">${E.sci(r.value, 2)} <span class="li-unit">${escapeHtml(
                r.unit
              )}</span></span>
                ${r.note ? `<span class="li-note">${escapeHtml(r.note)}</span>` : ""}
              </button>`;
            })
            .join("")}`
        )
        .join("");
      $$(".lookup-item", results).forEach((it) =>
        it.addEventListener("click", () => insertReference(window.REFLIB.REFERENCES[+it.dataset.ri]))
      );
    };
    render("");
    search.addEventListener("input", (e) => render(e.target.value));
    search.focus();
    $("#lookupClose").addEventListener("click", closeLookup);
    overlay.addEventListener("click", (e) => {
      if (e.target === overlay) closeLookup();
    });
  }
  function closeLookup() {
    const o = $("#lookupOverlay");
    if (o) o.classList.add("hidden");
    lookupTarget = null;
  }
  function insertReference(ref) {
    if (lookupTarget) {
      // fill the calculator input with a number+unit term
      lookupTarget.value =
        (lookupTarget.value ? lookupTarget.value + " * " : "") +
        `${ref.value}${ref.unit && window.UNITLIB.unitKnown(ref.unit) ? " " + ref.unit : ""}`;
      lookupTarget.dispatchEvent(new Event("input"));
      closeLookup();
      return;
    }
    // add as a worksheet factor
    if (answerMode !== "chain") {
      answerMode = "chain";
      $("#answerArea").innerHTML = answerArea();
      const seg = $("#answerModeSeg");
      if (seg)
        $$("button", seg).forEach((x) =>
          x.classList.toggle("active", x.dataset.am === "chain")
        );
      wsRows = defaultRows();
    }
    // reuse an empty row if present, else append
    const empty = wsRows.find(
      (r) => r.kind !== "group" && (r.value == null || r.value === "") && !r.label
    );
    const unit = window.UNITLIB.unitKnown(ref.unit) ? ref.unit : "";
    if (empty) {
      empty.label = ref.label;
      empty.raw = String(ref.value);
      empty.value = ref.value;
      empty.unit = unit;
      // clear cached dropdown selection so splitUnit() re-derives it
      delete empty.magnitude;
      delete empty.unitSel;
      delete empty.other;
    } else {
      wsRows.push(newRow({ label: ref.label, raw: String(ref.value), value: ref.value, unit }));
    }
    renderWsRows();
    closeLookup();
    toast(`Added “${ref.label}” as a factor`);
  }
  // ---- mount a problem into the card and bind controls ----
  function mountProblem(p, opts = {}) {
    current = p;
    hintsShown = 0;
    givensShown = 0;
    solvedThis = false;
    recordedModes = new Set();
    wsRows = defaultRows();

    app.querySelector("#problemHost").innerHTML = renderProblemCard(p, opts);

    if (answerMode === "chain") renderWsRows();

    // answer-mode switch
    const seg = $("#answerModeSeg");
    if (seg) {
      $$("button", seg).forEach((b) =>
        b.addEventListener("click", () => {
          answerMode = b.dataset.am;
          $("#answerArea").innerHTML = answerArea();
          $$("button", seg).forEach((x) =>
            x.classList.toggle("active", x.dataset.am === answerMode)
          );
          const help = $("#modeHelp");
          if (help) help.textContent = answerModeHelp();
          const rb = $("#resultBox");
          if (rb) rb.innerHTML = ""; // clear stale result on mode change
          if (answerMode === "chain") {
            wsRows = defaultRows();
            renderWsRows();
          } else {
            bindEnter();
          }
        })
      );
    }

    $("#wsAdd") &&
      $("#wsAdd").addEventListener("click", () => {
        wsRows.push(newRow());
        renderWsRows();
        const rows = $$("#wsRows > .ws-row");
        const last = rows[rows.length - 1];
        last && $(".lbl", last).focus();
      });
    $("#wsAddGroup") &&
      $("#wsAddGroup").addEventListener("click", () => {
        wsRows.push(newGroup());
        renderWsRows();
        const groups = $$("#wsRows .ws-group");
        const last = groups[groups.length - 1];
        last && $(".grp-lbl", last).focus();
      });
    $("#wsLookup") &&
      $("#wsLookup").addEventListener("click", () => openLookup(null));

    $("#submitBtn").addEventListener("click", submit);
    $("#hintBtn").addEventListener("click", showHint);
    const gb = $("#givenBtn");
    if (gb) gb.addEventListener("click", revealGiven);
    $("#giveUpBtn").addEventListener("click", () => revealSolution(true));
    bindEnter();
  }

  function bindEnter() {
    ["#singleInput", "#rangeLow", "#rangeHigh"].forEach((sel) => {
      const el = $(sel);
      if (el)
        el.addEventListener("keydown", (e) => {
          if (e.key === "Enter") submit();
        });
    });
  }

  // ---- hints (progressive) ----
  function showHint() {
    if (!current.hints || hintsShown >= current.hints.length) {
      toast("No more hints — you've got this.");
      return;
    }
    hintsShown++;
    const box = $("#hintsBox");
    const h = current.hints[hintsShown - 1];
    const div = document.createElement("div");
    div.className = "hint";
    div.innerHTML = `<span class="h-num">Hint ${hintsShown}</span>${escapeHtml(h)}`;
    box.appendChild(div);
    if (hintsShown >= current.hints.length) $("#hintBtn").disabled = true;
  }

  // ---- starter facts (revealed on demand, not shown up front) ----
  function revealGiven() {
    const all = current && current.givens ? current.givens : [];
    if (givensShown >= all.length) return;
    const g = all[givensShown];
    givensShown++;
    const li = document.createElement("li");
    li.innerHTML = `<span class="given-val">${escapeHtml(g.value)}</span> ${escapeHtml(g.label)}${
      g.source ? ` <span class="given-src">(${escapeHtml(g.source)})</span>` : ""
    }`;
    $("#givensList").appendChild(li);
    const btn = $("#givenBtn");
    if (givensShown >= all.length) {
      btn.disabled = true;
      btn.textContent = "All facts shown";
    } else {
      btn.textContent = `Reveal a fact (${all.length - givensShown} left)`;
    }
  }

  // =====================================================================
  // Submit + scoring
  // =====================================================================
  function submit() {
    if (!current) return;
    if (answerMode === "range") return submitRange();
    if (answerMode === "single") return submitSingle();
    return submitChain();
  }

  function submitChain() {
    const leaves = E.worksheetLeaves(wsRows);
    if (!leaves.length) {
      toast("Add at least one numeric factor (or switch to Single guess).");
      return;
    }
    const res = E.scoreChainV2(wsRows, current);
    if (res.empty) {
      toast("Add at least one numeric factor.");
      return;
    }
    res.hintsUsed = hintsShown;
    res.mode = "chain";
    paintResult(res, { kind: "chain", diagnostics: res.diagnostics });
    finishAttempt(res);
  }

  function submitSingle() {
    const raw = $("#singleInput").value;
    const { value, error } = E.evalExpr(raw);
    if (error || value == null || value <= 0) {
      toast(error || "Enter a positive number.");
      return;
    }
    const off = E.ordersOff(value, current.answer);
    const tol = current.tolerance ?? 1;
    let verdict;
    if (off <= tol * 0.5) verdict = "excellent";
    else if (off <= tol) verdict = "good";
    else if (off <= tol + 1) verdict = "close";
    else verdict = "off";
    const res = { product: value, ordersOff: off, tol, verdict, hintsUsed: hintsShown, mode: "single" };
    paintResult(res, { kind: "single" });
    finishAttempt(res);
  }

  function submitRange() {
    const lo = E.evalExpr($("#rangeLow").value).value;
    const hi = E.evalExpr($("#rangeHigh").value).value;
    const c = E.scoreCalibration(lo, hi, current.answer);
    if (c.error) {
      toast(c.error);
      return;
    }
    // For streak purposes, treat a hit as "within tolerance".
    const off = c.hit ? 0 : Math.min(
      Math.abs(Math.log10(lo) - Math.log10(current.answer)),
      Math.abs(Math.log10(hi) - Math.log10(current.answer))
    );
    const res = {
      product: Math.sqrt(lo * hi),
      ordersOff: c.hit ? 0 : off,
      tol: current.tolerance ?? 1,
      verdict: c.verdict,
      hintsUsed: hintsShown,
      mode: "range",
      calib: c,
      range: [lo, hi],
    };
    paintResult(res, { kind: "range", calib: c });
    finishAttempt(res);
  }

  // Record into persistent state. Records at most once per answer mode per
  // problem mount, so re-submitting the same mode won't double-count, but a
  // user who tries both a point estimate AND a range gets both tracked
  // (important for the calibration curve).
  function finishAttempt(res) {
    current._lastCalib = res.calib || null;
    if (recordedModes.has(res.mode)) return;
    recordedModes.add(res.mode);
    solvedThis = true;
    state = E.recordResult(state, current, res);
    if (current.daily) {
      state = E.recordDaily(state, current.dateStr, {
        off: res.ordersOff,
        verdict: res.verdict,
        mode: res.mode,
      });
    }
    persist();
  }

  // =====================================================================
  // Result rendering + reference solution   [feature 6]
  // =====================================================================
  function paintResult(res, extra) {
    const box = $("#resultBox");
    let html = `<div class="result ${res.verdict}">`;

    if (extra.kind === "range") {
      const c = extra.calib;
      const head =
        { sharp: "🎯 Sharp & correct", solid: "🟢 Solid", wide: "🟡 A bit wide", missed: "🔴 Missed" }[
          c.verdict
        ] || "Result";
      html += `<div class="verdict">${head}</div>`;
      html += `<div class="detail">Your interval spanned <b>${c.width.toFixed(
        1
      )}</b> orders of magnitude and ${
        c.hit ? "contained" : "did <b>not</b> contain"
      } the answer.</div>`;
      html += `<div class="detail">Calibration points: <b>${c.points}</b>/100 — tight intervals that still contain the truth score highest.</div>`;
    } else {
      const head = {
        excellent: "🎯 Excellent estimate!",
        good: "🟢 Good — within an order of magnitude",
        close: "🟡 Close — about a factor of 10 off",
        off: "🔴 Off — but that's how you learn",
      }[res.verdict];
      html += `<div class="verdict">${head}</div>`;
      html += `<div class="detail">Your estimate: <b>${E.sci(res.product)}</b> · You were <b>${
        res.ordersOff < 0.05 ? "spot on" : res.ordersOff.toFixed(1) + " orders of magnitude"
      }</b> from the reference answer.</div>`;
    }

    html += `<div class="answer-line">Reference answer: <b>${E.sci(
      current.answer
    )}</b> ${escapeHtml(current.unit)} <span class="muted">(${E.human(
      current.answer
    )})</span></div>`;
    html += `</div>`; // .result

    // Per-factor diagnosis (the differentiator) — chain mode only.
    if (extra.kind === "chain" && res.worst) {
      html += renderDiagnostics(res);
    }

    box.innerHTML = html;

    // colour worksheet rows by diagnosis
    if (extra.kind === "chain") colourWorksheet(res.diagnostics);

    // reference solution + share/next controls
    box.insertAdjacentHTML("beforeend", solutionHtml());
    bindSolutionControls();
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function renderDiagnostics(res) {
    const diags = res.diagnostics || [];
    const w = res.worst;
    const missing = diags.filter((d) => d.status === "missing");
    const extra = diags.filter((d) => d.status === "extra");

    // Note about factors the user skipped or added that the reference didn't
    // have — useful even when the matched factors all look fine (they may have
    // cancelled out). Keep it short.
    let notes = "";
    if (missing.length) {
      notes += `<div class="sub-note">Your chain didn't include: ${missing
        .map((d) => `<b>${escapeHtml(d.refLabel)}</b> (${E.sci(d.refValue)})`)
        .join(", ")}. ${
        !w || w.status === "ok"
          ? "They roughly cancelled here, but won't always."
          : ""
      }</div>`;
    }
    if (extra.length) {
      notes += `<div class="sub-note">Not in the reference: ${extra
        .map((d) => `<b>${escapeHtml(d.userLabel)}</b>`)
        .join(", ")}.</div>`;
    }

    if (!w || w.status === "ok") {
      return `<div class="insight"><span class="tag">Nice reasoning.</span> Every factor you matched lined up with the reference within a factor of ~3.${notes}</div>`;
    }
    const dir = w.userValue > w.refValue ? "high" : "low";
    const factorOff = Math.pow(10, w.ordersOff);
    return `<div class="insight">
      <span class="tag">Where your reasoning diverged:</span>
      your factor “<b>${escapeHtml(w.userLabel || "—")}</b>” (${E.sci(
      w.userValue
    )}) was about <b>${factorOff.toFixed(0)}×</b> too ${dir} versus the
      reference “<b>${escapeHtml(w.refLabel)}</b>” (${E.sci(w.refValue)}).
      Fixing just this step would move your answer by ~${w.ordersOff.toFixed(
        1
      )} orders of magnitude.${notes}
    </div>`;
  }

  function colourWorksheet(diags) {
    // Diagnostics align to top-level leaves in order: each top-level plain row
    // or group counts as one leaf. Colour the matching top-level element.
    const host = $("#wsRows");
    if (!host) return;
    const topLevel = [...host.children].filter(
      (el) => el.classList && (el.classList.contains("ws-row") || el.classList.contains("ws-group"))
    );
    diags.forEach((d, i) => {
      const el = topLevel[i];
      if (!el) return;
      el.classList.remove("diag-ok", "diag-minor", "diag-major");
      if (d.status === "ok") el.classList.add("diag-ok");
      else if (d.status === "minor") el.classList.add("diag-minor");
      else if (d.status === "major") el.classList.add("diag-major");
    });
  }

  function solutionHtml() {
    const p = current;
    const steps = (p.steps || [])
      .map((st, i) => {
        const isFinal = i === p.steps.length - 1;
        const opSym =
          st.op === "div" ? "÷" : st.op === "sub" ? "=" : st.op === "mul" ? "×" : "";
        const valStr =
          typeof st.value === "number" ? E.sci(st.value) : escapeHtml(String(st.value));
        const note = st.note
          ? `<div class="note">${escapeHtml(st.note)}</div>`
          : "";
        return `<div class="sol-step ${isFinal ? "final" : ""}">
            <span class="op">${i === 0 ? "" : opSym}</span>
            <span class="lab">${escapeHtml(st.label)}${
          st.unit ? ` <span class="muted">(${escapeHtml(st.unit)})</span>` : ""
        }</span>
            <span class="val">${valStr}</span>
            ${note}
          </div>`;
      })
      .join("");

    const sources = (p.sources || []).length
      ? `<div class="sources">Source: ${p.sources.map(escapeHtml).join(" · ")}</div>`
      : "";

    const shareBtn = `<button class="btn" id="shareBtn">📋 Share result</button>`;
    const nextBtn =
      mode === "practice"
        ? `<button class="btn primary" id="nextBtn">Next problem →</button>`
        : mode === "daily"
        ? `<button class="btn primary" id="practiceFromDaily">Practice more →</button>`
        : `<button class="btn primary" id="backBrowse">← Back to list</button>`;

    return `
      <details class="solution" open>
        <summary class="ws-title" style="cursor:pointer">Reference decomposition</summary>
        ${steps}
        ${sources}
      </details>
      <div class="btn-row">
        ${nextBtn}
        ${shareBtn}
      </div>`;
  }

  function bindSolutionControls() {
    $("#shareBtn") &&
      $("#shareBtn").addEventListener("click", doShare);
    $("#nextBtn") &&
      $("#nextBtn").addEventListener("click", nextPractice);
    $("#practiceFromDaily") &&
      $("#practiceFromDaily").addEventListener("click", () => switchMode("practice"));
    $("#backBrowse") &&
      $("#backBrowse").addEventListener("click", () => switchMode("browse"));
  }

  // ---- reveal full solution without guessing ----
  function revealSolution(asGiveUp) {
    if (asGiveUp && !solvedThis) {
      // count as an attempt with a poor result so streaks stay honest
      const res = {
        product: current.answer,
        ordersOff: 99,
        tol: current.tolerance ?? 1,
        verdict: "off",
        hintsUsed: hintsShown,
        mode: answerMode,
      };
      // don't tank the streak silently — just don't mark as a win
      solvedThis = true;
      state = E.recordResult(state, current, res);
      persist();
    }
    const box = $("#resultBox");
    box.innerHTML =
      `<div class="result off"><div class="verdict">Reference solution</div>
       <div class="answer-line">Answer: <b>${E.sci(current.answer)}</b> ${escapeHtml(
        current.unit
      )} <span class="muted">(${E.human(current.answer)})</span></div></div>`;
    box.insertAdjacentHTML("beforeend", solutionHtml());
    bindSolutionControls();
    box.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  // =====================================================================
  // Share text   [feature 5]
  // =====================================================================
  function doShare() {
    const last = state.history[state.history.length - 1];
    const res = {
      ordersOff: last ? last.off : 0,
      hintsUsed: last ? last.hintsUsed : hintsShown,
      calib: current._lastCalib,
    };
    const text = E.shareText(current, res, state);
    if (navigator.share) {
      navigator.share({ text }).catch(() => copyShare(text));
    } else {
      copyShare(text);
    }
  }
  function copyShare(text) {
    if (navigator.clipboard) {
      navigator.clipboard.writeText(text).then(
        () => toast("Result copied to clipboard!"),
        () => fallbackCopy(text)
      );
    } else fallbackCopy(text);
  }
  function fallbackCopy(text) {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand("copy");
      toast("Result copied!");
    } catch {
      toast("Copy failed — here it is:\n" + text, 4000);
    }
    document.body.removeChild(ta);
  }

  // =====================================================================
  // Views
  // =====================================================================
  function viewDaily() {
    const dateStr = E.todayStr();
    const p = GEN.generateDaily(dateStr);
    const doneSummary = state.dailyDone[dateStr];

    let banner = "";
    if (doneSummary) {
      banner = `<div class="done-banner">
        <h3>${emojiFor(doneSummary.off)} You've done today's Fermi</h3>
        <p class="muted">You were ${
          doneSummary.off < 0.05 ? "spot on" : doneSummary.off.toFixed(1) + " orders"
        } off. Come back tomorrow for a new one — or hit Practice for unlimited problems.</p>
      </div>`;
    }

    app.innerHTML = `
      <div class="view-head">
        <h2>Daily Fermi · ${dateStr}</h2>
        <p>One problem a day, the same for everyone. Build your reasoning, then share your result spoiler-free.</p>
      </div>
      ${banner}
      <div id="problemHost"></div>`;
    mountProblem(p, { showModes: true });
  }

  function viewPractice() {
    if (!practiceQueue.length) practiceQueue = GEN.generateBatch(20);
    const p = practiceQueue[0];
    app.innerHTML = `
      <div class="view-head">
        <h2>Practice</h2>
        <p>An endless stream of procedurally generated problems. Switch answer modes to train both accuracy and calibration.</p>
        <button id="freshAI" class="btn-ghost" title="Generate a fresh problem with AI (falls back to procedural if unavailable)">✨ Fresh (AI)</button>
        <span id="freshAIStatus" class="muted" aria-live="polite"></span>
      </div>
      <div id="problemHost"></div>`;
    mountProblem(p, { showModes: true });
    const btn = $("#freshAI");
    if (btn) btn.addEventListener("click", freshFromAI);
  }

  async function freshFromAI() {
    const btn = $("#freshAI");
    const status = $("#freshAIStatus");
    if (btn) { btn.disabled = true; }
    if (status) status.textContent = " generating…";
    const p = await llmProblem({ difficulty: 2 });
    if (p) {
      practiceQueue.unshift(p);
      if (status) status.textContent = "";
      viewPractice();
    } else {
      // graceful fallback: procedural, and tell the user why
      if (status) status.textContent = " AI unavailable — showing a procedural one.";
      practiceQueue.unshift(GEN.generateBatch(1)[0]);
      const host = $("#problemHost");
      if (host) mountProblem(practiceQueue[0], { showModes: true });
      if (btn) btn.disabled = false;
    }
  }

  function nextPractice() {
    practiceQueue.shift();
    if (practiceQueue.length < 3) {
      practiceQueue = practiceQueue.concat(GEN.generateBatch(20));
    }
    viewPractice();
  }

  function viewBrowse() {
    const cats = ["All", ...new Set(STATIC.map((p) => p.category))];
    const filtered =
      browseFilter === "All"
        ? STATIC
        : STATIC.filter((p) => p.category === browseFilter);

    app.innerHTML = `
      <div class="view-head">
        <h2>Browse the classics</h2>
      </div>
      <div class="filters" id="filters">
        ${cats
          .map(
            (c) =>
              `<button class="btn ${
                c === browseFilter ? "primary" : "ghost"
              }" data-cat="${escapeHtml(c)}" style="padding:7px 13px">${escapeHtml(
                c
              )}</button>`
          )
          .join("")}
      </div>
      <div class="problem-list">
        ${filtered
          .map((p) => {
            const s = state.solved[p.id];
            const status = s ? emojiFor(s.off) : "▫️";
            return `<button class="problem-item" data-id="${p.id}">
              <span class="pi-status">${status}</span>
              <span class="pi-main">
                <div class="pi-title">${escapeHtml(p.title)}</div>
                <div class="pi-q">${escapeHtml(p.question)}</div>
              </span>
              <span class="pill diff${p.difficulty}">${diffLabel(p.difficulty)}</span>
            </button>`;
          })
          .join("")}
      </div>`;

    $$("#filters button").forEach((b) =>
      b.addEventListener("click", () => {
        browseFilter = b.dataset.cat;
        viewBrowse();
      })
    );
    $$(".problem-item").forEach((b) =>
      b.addEventListener("click", () => {
        const p = STATIC.find((x) => x.id === b.dataset.id);
        openBrowseProblem(p);
      })
    );
  }

  function openBrowseProblem(p) {
    app.innerHTML = `
      <div class="view-head">
        <h2>${escapeHtml(p.title)}</h2>
        <p><button class="btn ghost" id="backBtn" style="padding:6px 12px">← All problems</button></p>
      </div>
      <div id="problemHost"></div>`;
    $("#backBtn").addEventListener("click", () => switchMode("browse"));
    mountProblem(p, { showModes: true });
  }

  function viewStats() {
    const solvedCount = Object.keys(state.solved).length;
    const hist = state.history.slice().reverse();
    const cal = state.calib;
    const calPct = cal.total ? Math.round((cal.hits / cal.total) * 100) : 0;

    app.innerHTML = `
      <div class="view-head">
        <h2>Your stats</h2>
        <p>Fermi estimation is a trainable skill. Track accuracy <i>and</i> calibration over time.</p>
      </div>

      <div class="stat-grid">
        <div class="stat-box"><div class="num">${state.streak || 0}</div><div class="lab">Current streak 🔥</div></div>
        <div class="stat-box"><div class="num">${state.bestStreak || 0}</div><div class="lab">Best streak</div></div>
        <div class="stat-box"><div class="num">${solvedCount}</div><div class="lab">Problems solved</div></div>
        <div class="stat-box"><div class="num">${state.totalAttempts || 0}</div><div class="lab">Total attempts</div></div>
      </div>

      <div class="calib-bar-wrap">
        <h3>Calibration — your 90% intervals</h3>
        <p>Of your ${cal.total} range guesses, the answer fell inside <b>${calPct}%</b> of them.
        A well-calibrated estimator hits ~90%. ${
          cal.total < 5
            ? "Play a few more in <b>Range</b> mode to build this curve."
            : calPct < 80
            ? "You're <b>overconfident</b> — widen your intervals."
            : calPct > 96
            ? "You're <b>underconfident</b> — you can tighten them."
            : "Nicely calibrated!"
        }</p>
        <div class="calib-track">
          <div class="calib-fill" style="width:${calPct}%"></div>
          <div class="calib-target"></div>
        </div>
      </div>

      <h3 style="margin:0 0 10px;font-size:15px">Recent results</h3>
      <div class="history-list">
        ${
          hist.length
            ? hist
                .map(
                  (h) => `<div class="hist-item">
              <span class="h-emoji">${emojiFor(h.off)}</span>
              <span class="h-title">${escapeHtml(h.title)}</span>
              <span class="h-off">${
                h.off >= 99 ? "gave up" : h.off < 0.05 ? "spot on" : h.off.toFixed(1) + " off"
              } · ${h.mode}</span>
            </div>`
                )
                .join("")
            : `<p class="muted">No attempts yet. Start with today's <b>Daily</b> Fermi!</p>`
        }
      </div>

      <div class="spacer"></div>
      <div class="btn-row">
        <button class="btn ghost" id="resetBtn">Reset all progress</button>
      </div>`;

    $("#resetBtn").addEventListener("click", () => {
      if (confirm("Reset all progress, streaks and history?")) {
        state = E.defaultState();
        persist();
        viewStats();
        toast("Progress reset.");
      }
    });
  }

  // =====================================================================
  // Mode switching
  // =====================================================================
  function switchMode(m) {
    mode = m;
    $$(".mode-btn").forEach((b) => b.classList.toggle("active", b.dataset.mode === m));
    if (m === "daily") viewDaily();
    else if (m === "practice") viewPractice();
    else if (m === "browse") viewBrowse();
    else if (m === "stats") viewStats();
  }

  // =====================================================================
  // Calculator dock   [feature 3]
  // =====================================================================
  function initCalc() {
    const dock = $("#calcDock");
    const input = $("#calcInput");
    const out = $("#calcResult");
    const tape = $("#calcTape");

    $("#calcToggle").addEventListener("click", () => {
      dock.classList.toggle("hidden");
      if (!dock.classList.contains("hidden")) input.focus();
    });
    $("#calcClose").addEventListener("click", () => dock.classList.add("hidden"));

    function compute() {
      if (input.value.trim() === "") {
        out.textContent = "\u00a0";
        out.classList.remove("err");
        return null;
      }
      const r = E.evalCalc(input.value);
      if (r.error) {
        out.textContent = r.error;
        out.classList.add("err");
        return null;
      }
      out.classList.remove("err");
      const unit = r.unitStr && r.unitStr !== "dimensionless" ? " " + r.unitStr : "";
      out.textContent = E.sci(r.value, 2) + unit + "  =  " + E.human(r.value) + unit;
      return r.value;
    }
    input.addEventListener("input", compute);
    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        const v = compute();
        if (v != null) {
          const r = E.evalCalc(input.value);
          const unit = r.unitStr && r.unitStr !== "dimensionless" ? " " + r.unitStr : "";
          const row = document.createElement("div");
          row.className = "tape-row";
          row.textContent = `${input.value}  =  ${E.sci(v, 2)}${unit}`;
          row.title = "click to reuse";
          row.addEventListener("click", () => {
            input.value = String(v);
            compute();
            input.focus();
          });
          tape.prepend(row);
        }
      }
    });
    // 📚 lookups directly from the calculator
    const cl = $("#calcLookup");
    cl && cl.addEventListener("click", () => openLookup(input));
  }

  // =====================================================================
  // Boot
  // =====================================================================
  function init() {
    $$(".mode-btn").forEach((b) =>
      b.addEventListener("click", () => switchMode(b.dataset.mode))
    );
    initCalc();
    renderStreak();
    switchMode("daily");
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
