(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const PALETTE = ["#1f5c48", "#b4532a", "#5d8742", "#c88a2e", "#6d5285", "#b23a55", "#3d6578", "#8f5b34"];
  const FRACTIONS = {
    0: "0", 0.25: "¼", 0.5: "½", 0.75: "¾", 1: "1",
    1.25: "1¼", 1.5: "1½", 1.75: "1¾", 2: "2",
    2.25: "2¼", 2.5: "2½", 2.75: "2¾", 3: "3"
  };
  const METRICS = [
    ["k", "Potassium", "mg", 1000],
    ["p", "Phosphorus", "mg", 500],
    ["na", "Sodium", "mg", 1000],
    ["fluid", "Fluid", "mL", 500]
  ];
  const STARTERS = {
    chicken_rice: [["chicken breast", 1], ["white rice", 1], ["green beans", 1]],
    salmon_plate: [["salmon", 1], ["potato", 0.5], ["strawberries", 1]],
    taco_compare: [["ground beef", 1], ["corn tortilla", 2], ["salsa", 0.5], ["avocado", 0.25]],
    breakfast_egg: [["egg", 2], ["bread", 1], ["apple", 1], ["coffee", 1]]
  };
  const WARNING_RULES = [
    [/\b(star ?fruit|carambola)\b/i, "Star fruit can be toxic for people with kidney disease. Avoid it."],
    [/\b(coconut|coco) water\b/i, "Coconut water is very high in potassium and is not a safe water substitute on a potassium limit."],
    [/\b(grapefruit|pomelo|seville orange)\b/i, "Grapefruit interacts with several medicines, including transplant medicines (e.g., tacrolimus, cyclosporine) and some statins/BP tablets. Ask your pharmacist."]
  ];

  let bundle = null;
  let foodList = [];
  let plate = [];
  const ownLimits = { k: 0, p: 0, na: 0, fluid: 0 };

  function escapeHTML(s) {
    return String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }

  function inferCat(name) {
    const cats = (bundle && bundle.screener_rules && bundle.screener_rules.cats) || {};
    const n = String(name || "").toLowerCase();
    for (const [cat, kws] of Object.entries(cats)) {
      if (kws.some((kw) => n.includes(kw))) return cat;
    }
    return "other";
  }

  function colorForIndex(idx) {
    return PALETTE[idx % PALETTE.length];
  }

  function addFoodToPlate(key, qty = 1) {
    const f = bundle && bundle.whole_foods && bundle.whole_foods[key];
    if (!f) return;
    const existing = plate.find((item) => item.key === key);
    if (existing) {
      existing.q = Math.min(3, existing.q + 0.25);
    } else {
      plate.push({
        key,
        name: key,
        serving: f.serving || "1 serving",
        k: Number(f.k || 0),
        p: Number(f.p || 0),
        na: Number(f.na || 0),
        fluid: Number(f.fluid || 0),
        note: f.note || "",
        q: qty,
        color: colorForIndex(plate.length)
      });
    }
    renderAll();
  }

  function loadStarter(id) {
    const items = STARTERS[id];
    if (!items || !bundle) return;
    plate = [];
    for (const [key, q] of items) {
      if (bundle.whole_foods[key]) addFoodToPlate(key, q);
    }
    renderAll();
  }

  function renderFoodResults() {
    const q = ($("food_search").value || "").trim().toLowerCase();
    const cat = $("food_cat").value || "";
    const matches = foodList.filter((item) => {
      if (cat && item.cat !== cat) return false;
      if (!q) return true;
      return item.key.includes(q) || (item.note || "").toLowerCase().includes(q);
    }).slice(0, 30);

    if (!matches.length) {
      $("food_results").innerHTML = '<div class="food-option"><span>No matching foods in the built-in table.</span></div>';
      return;
    }
    $("food_results").innerHTML = matches.map((f) => `
      <button type="button" class="food-option" data-add-key="${escapeHTML(f.key)}">
        <span>
          <strong>${escapeHTML(f.key)}</strong>
          <small>${escapeHTML(f.serving)} · K ${Math.round(f.k)} mg · P ${Math.round(f.p)} mg · Na ${Math.round(f.na)} mg</small>
        </span>
        <span class="add-tag">+ Add</span>
      </button>`).join("");
  }

  function renderPlateSvg() {
    const slots = [
      [170, 118, 42], [116, 134, 30], [220, 136, 28],
      [292, 54, 24], [296, 128, 24], [288, 198, 24],
      [48, 54, 24], [44, 128, 24], [52, 198, 24]
    ];
    let svg = `
      <ellipse cx="170" cy="130" rx="94" ry="96" fill="#dfd2bc"/>
      <circle cx="170" cy="120" r="94" fill="#fffdf8" stroke="#c8b493" stroke-width="2.5"/>
      <circle cx="170" cy="120" r="68" fill="#f7f0e2" stroke="#dfd1b8"/>
    `;
    plate.forEach((item, idx) => {
      const [cx, cy, baseR] = slots[idx % slots.length];
      const scale = Math.min(1.25, 0.55 + 0.35 * Math.sqrt(item.q));
      const ADJ = new Set(["white","brown","green","red","black","sweet","fresh","dried","baked","boiled","canned","frozen","raw","plain","whole","low","nonfat","skim","dark","light","crunchy","soft"]);
      const words = item.name.split(/\s+/).filter(Boolean);
      const pick = (words.length > 1 && ADJ.has(words[0].toLowerCase())) ? words[1] : words[0];
      const shortLabel = pick.slice(0, 9);
      const dish = idx >= 3
        ? `<circle cx="${cx}" cy="${cy}" r="${baseR + 5}" fill="#fff" stroke="#c3d2d0"/>`
        : "";
      svg += `<g style="transform:scale(${scale.toFixed(2)})">
        <title>${escapeHTML(item.name)}: ${FRACTIONS[item.q] || item.q} × ${escapeHTML(item.serving)} (${Math.round(item.k * item.q)} mg K)</title>
        ${dish}
        <circle cx="${cx}" cy="${cy}" r="${baseR}" fill="${item.color}" fill-opacity="0.9"/>
        <text x="${cx}" y="${cy + 4}" text-anchor="middle" fill="#fff" font-size="10.5" font-weight="700">${escapeHTML(shortLabel)}</text>
      </g>`;
    });
    if (!plate.length) {
      svg += `<text x="170" y="124" text-anchor="middle" fill="#6b7f85" font-size="13">Pick foods on the left</text>`;
    }
    $("plate_svg").innerHTML = svg;
  }

  function renderPlateItems() {
    $("item_count").textContent = `${plate.length} item${plate.length === 1 ? "" : "s"}`;
    $("clear_plate").hidden = plate.length === 0;
    $("log_plate_btn").disabled = plate.length === 0;

    if (!plate.length) {
      $("plate_items").innerHTML = '<p class="note">Your plate is empty. Choose a starter plate above or click "+ Add" on any food.</p>';
      return;
    }
    $("plate_items").innerHTML = plate.map((item, idx) => `
      <div class="plate-row">
        <span class="swatch" style="background:${item.color}"></span>
        <div>
          <strong>${escapeHTML(item.name)}</strong>
          <small>${escapeHTML(item.serving)} · K ${Math.round(item.k * item.q)} mg · P ${Math.round(item.p * item.q)} mg · Na ${Math.round(item.na * item.q)} mg${item.fluid ? ` · ${Math.round(item.fluid * item.q)} mL` : ""}</small>
        </div>
        <div class="step">
          <button type="button" data-idx="${idx}" data-delta="-0.25" aria-label="Decrease ${escapeHTML(item.name)}">−</button>
          <output>${FRACTIONS[item.q] || item.q}</output>
          <button type="button" data-idx="${idx}" data-delta="0.25" aria-label="Increase ${escapeHTML(item.name)}" ${item.q >= 3 ? "disabled" : ""}>+</button>
        </div>
      </div>`).join("");
  }

  function renderTotals() {
    const warnings = [];
    for (const item of plate) {
      for (const [re, msg] of WARNING_RULES) {
        if (re.test(item.name) && !warnings.includes(msg)) warnings.push(msg);
      }
    }
    if (warnings.length) {
      $("plate_warnings").hidden = false;
      $("plate_warnings").innerHTML = warnings.map((w) => `<p><strong>Kidney caution:</strong> ${escapeHTML(w)}</p>`).join("");
    } else {
      $("plate_warnings").hidden = true;
      $("plate_warnings").innerHTML = "";
    }

    $("plate_totals").innerHTML = METRICS.map(([key, label, unit, defaultScale]) => {
      const total = plate.reduce((sum, item) => sum + item[key] * item.q, 0);
      const lim = ownLimits[key];
      const scale = Math.max(defaultScale, total * 1.05, lim ? lim * 1.15 : 0);
      const segs = plate.map((item) => {
        const val = item[key] * item.q;
        const pct = scale > 0 ? (val / scale) * 100 : 0;
        return val > 0 ? `<i style="width:${pct.toFixed(2)}%;background:${item.color}" title="${escapeHTML(item.name)}: ${Math.round(val)} ${unit}"></i>` : "";
      }).join("");
      const tick = lim > 0
        ? `<span class="limit-tick" style="left:${Math.min(99, (lim / scale) * 100).toFixed(2)}%" title="Your entered ${label.toLowerCase()} target: ${lim} ${unit}"></span>`
        : "";
      const cmp = lim > 0
        ? (total <= lim
          ? `<p class="note under">${Math.round(lim - total)} ${unit} under your ${lim} ${unit} meal target.</p>`
          : `<p class="note over">${Math.round(total - lim)} ${unit} over your ${lim} ${unit} meal target.</p>`)
        : "";
      return `
        <div class="metric-row">
          <div class="metric-top"><span>${label}</span><b>${Math.round(total)} ${unit}</b></div>
          <div class="bar-wrap"><div class="bar">${segs}</div>${tick}</div>
          ${cmp}
        </div>`;
    }).join("");

    if (!plate.length) {
      $("plate_insight").textContent = "Add foods to see which item contributes the most potassium, phosphorus, or sodium on the plate.";
    } else {
      const topK = plate.slice().sort((a, b) => (b.k * b.q) - (a.k * a.q))[0];
      const kContrib = Math.round(topK.k * topK.q);
      const topNa = plate.slice().sort((a, b) => (b.na * b.q) - (a.na * a.q))[0];
      const naContrib = Math.round(topNa.na * topNa.q);
      $("plate_insight").textContent =
        `Largest potassium contributor: ${topK.name} (${kContrib} mg — halving it saves ${Math.round(kContrib / 2)} mg). ` +
        `Largest sodium contributor: ${topNa.name} (${naContrib} mg).`;
    }

    $("plate_sources_table").innerHTML = plate.length
      ? `<table><tr><th>Food</th><th>Portion</th><th>Potassium</th><th>Phosphorus</th><th>Sodium</th><th>Fluid</th></tr>` +
        plate.map((i) => `<tr><td>${escapeHTML(i.name)}</td><td>${FRACTIONS[i.q] || i.q} × ${escapeHTML(i.serving)}</td><td>${Math.round(i.k * i.q)} mg</td><td>${Math.round(i.p * i.q)} mg</td><td>${Math.round(i.na * i.q)} mg</td><td>${Math.round(i.fluid * i.q)} mL</td></tr>`).join("") +
        `</table>`
      : "";
  }

  function renderAll() {
    renderPlateItems();
    renderPlateSvg();
    renderTotals();
  }

  function renderLimitInputs() {
    $("own_limits").innerHTML = METRICS.map(([k, label, unit]) => `
      <label>${label} (${unit})
        <input type="number" min="1" inputmode="numeric" data-lim="${k}" value="${ownLimits[k] || ""}" placeholder="e.g. ${k === "p" ? 300 : k === "fluid" ? 350 : 700}">
      </label>`).join("");
  }

  function loadSavedCareTeamHint() {
    try {
      const raw = JSON.parse(localStorage.getItem("renalshield_private_health_v1") || "null");
      if (window.RenalLimitState && raw) {
        const st = window.RenalLimitState.normalizeState(raw);
        if (window.RenalLimitState.hasClinicPlan(st)) {
          $("clinic_target_note").textContent =
            `Reference: your saved daily care-team targets are K ${st.limits.k_limit} mg, P ${st.limits.p_limit} mg, Na ${st.limits.na_limit} mg, Fluid ${st.limits.fluid_limit_ml} mL. Enter your per-meal share below if you want a visual marker line.`;
        }
      }
    } catch (_) {}
  }

  function logPlateToToday() {
    if (!plate.length) return;
    try {
      const key = "renalshield_private_health_v1";
      const parsed = JSON.parse(localStorage.getItem(key) || "null");
      const state = window.RenalLimitState ? window.RenalLimitState.normalizeState(parsed) : { version: 2, next_id: 1, food_log: [], checkins: [], labs: [], limits: null };
      const id = Math.max(1, Number(state.next_id) || 1);
      state.next_id = id + 1;
      const tot = { k: 0, p: 0, na: 0, fluid: 0 };
      for (const item of plate) {
        tot.k += item.k * item.q;
        tot.p += item.p * item.q;
        tot.na += item.na * item.q;
        tot.fluid += item.fluid * item.q;
      }
      const label = "Plate: " + plate.map((i) => `${FRACTIONS[i.q] || i.q} ${i.name}`).join(" + ");
      state.food_log.unshift({
        id,
        day: new Date().toLocaleDateString("en-CA"),
        ts: new Date().toISOString(),
        name: label.slice(0, 200),
        verdict: "logged",
        score: 0,
        k: Math.round(tot.k),
        p: Math.round(tot.p),
        na: Math.round(tot.na),
        fluid_ml: Math.round(tot.fluid),
        servings: 1,
        nutrient_format: "explicit-null-v1"
      });
      state.food_log = state.food_log.slice(0, 500);
      localStorage.setItem(key, JSON.stringify(state));
      $("log_status").textContent = `Saved to Today's browser-local log (K ${Math.round(tot.k)} mg, P ${Math.round(tot.p)} mg, Na ${Math.round(tot.na)} mg).`;
    } catch (e) {
      $("log_status").textContent = "Could not save to browser storage on this device.";
    }
  }

  async function init() {
    renderLimitInputs();
    loadSavedCareTeamHint();
    try {
      const r = await fetch("/static/data/static_bundle.json");
      bundle = await r.json();
      foodList = Object.entries(bundle.whole_foods || {}).map(([key, v]) => ({
        key,
        cat: inferCat(key),
        serving: v.serving || "1 serving",
        k: Number(v.k || 0),
        p: Number(v.p || 0),
        na: Number(v.na || 0),
        fluid: Number(v.fluid || 0),
        note: v.note || ""
      })).sort((a, b) => {
        const aNum = /^\d/.test(a.key) ? 1 : 0;
        const bNum = /^\d/.test(b.key) ? 1 : 0;
        return aNum - bNum || a.key.localeCompare(b.key);
      });
      renderFoodResults();
      loadStarter("chicken_rice");
    } catch (_) {
      $("food_results").innerHTML = '<div class="food-option"><span>Could not load food table.</span></div>';
    }
  }

  $("food_search").addEventListener("input", renderFoodResults);
  $("food_cat").addEventListener("change", renderFoodResults);
  $("quick_meal").addEventListener("change", (e) => {
    if (e.target.value) loadStarter(e.target.value);
  });
  $("food_results").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-add-key]");
    if (btn) addFoodToPlate(btn.dataset.addKey, 1);
  });
  $("plate_items").addEventListener("click", (e) => {
    const btn = e.target.closest("button[data-idx]");
    if (!btn) return;
    const idx = Number(btn.dataset.idx);
    const delta = Number(btn.dataset.delta);
    const item = plate[idx];
    if (!item) return;
    item.q = Math.round((item.q + delta) * 4) / 4;
    if (item.q <= 0) plate.splice(idx, 1);
    else if (item.q > 3) item.q = 3;
    renderAll();
  });
  $("clear_plate").addEventListener("click", () => {
    plate = [];
    $("quick_meal").value = "";
    $("log_status").textContent = "";
    renderAll();
  });
  $("own_limits").addEventListener("input", (e) => {
    const k = e.target.dataset.lim;
    if (!k) return;
    const v = Number(e.target.value);
    ownLimits[k] = v > 0 ? v : 0;
    renderTotals();
  });
  $("log_plate_btn").addEventListener("click", logPlateToToday);

  init();
})();
