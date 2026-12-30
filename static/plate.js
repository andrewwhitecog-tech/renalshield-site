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
  const P_SOURCE_LABELS = {
    plant: "Plant whole food (approx. 30–50% absorbed)",
    animal: "Animal whole food (approx. 40–60% absorbed)",
    dairy: "Natural dairy (approx. 50–70% absorbed)",
    mixed: "Mixed / restaurant dish (natural + possible added phosphates)",
    processed: "Processed / additive-prone item (phosphate additives approx. 90–100% absorbed)",
    minimal: "Minimal phosphorus"
  };
  const NUTRIENT_NAMES = { k: "potassium", p: "phosphorus", na: "sodium" };
  const TAB_NOTES = {
    dining_out: "Common restaurant meals, shown as typical values for learning. Real portions and recipes vary. This is not a recommendation.",
    dialysis_snacks: "Packable snack ideas to compare. Ask your unit whether food is allowed during treatment. Keep cold items cold."
  };

  let bundle = null;
  let foodList = [];
  let everydayMenus = [];
  let activeMealTab = "lunch";
  let activeMenuId = "";
  let activeMealContext = "plate";
  let plate = [];
  let openSwapIdx = -1;
  let lastSwapUndo = null;
  let swapUndoTimer = null;
  const ownLimits = { k: 0, p: 0, na: 0, fluid: 0 };

  function escapeHTML(s) {
    return String(s ?? "").replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  }

  function numOrNull(v) {
    if (v === null || v === undefined || v === "") return null;
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  }

  function fmt1(v) {
    const n = Number(v || 0);
    return n >= 10 || Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1);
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

  function makePlateItem(key, qty, color) {
    const f = bundle && bundle.whole_foods && bundle.whole_foods[key];
    if (!f) return null;
    return {
      key,
      name: key,
      serving: f.serving || "1 serving",
      k: Number(f.k || 0),
      p: Number(f.p || 0),
      na: Number(f.na || 0),
      fluid: Number(f.fluid || 0),
      kcal: numOrNull(f.kcal),
      protein_g: numOrNull(f.protein_g),
      carbs_g: numOrNull(f.carbs_g),
      fat_g: numOrNull(f.fat_g),
      fiber_g: numOrNull(f.fiber_g),
      p_source: f.p_source || null,
      p_additive_check: Boolean(f.p_additive_check),
      portions: Array.isArray(f.portions) ? f.portions : null,
      note: f.note || "",
      q: qty,
      color: color || colorForIndex(plate.length)
    };
  }

  function addFoodToPlate(key, qty = 1) {
    const f = bundle && bundle.whole_foods && bundle.whole_foods[key];
    if (!f) return;
    openSwapIdx = -1;
    const existing = plate.find((item) => item.key === key);
    if (existing) {
      const step = existing.portions ? 1 : 0.25;
      const maxQ = existing.portions ? Math.max(...existing.portions) : 3;
      existing.q = Math.min(maxQ, Math.round((existing.q + step) * 4) / 4);
    } else {
      const item = makePlateItem(key, qty, colorForIndex(plate.length));
      if (item) plate.push(item);
    }
    renderAll();
  }

  function loadStarter(id) {
    const items = STARTERS[id];
    if (!items || !bundle) return;
    openSwapIdx = -1;
    activeMenuId = "";
    activeMealContext = "plate";
    plate = [];
    for (const [key, q] of items) {
      if (bundle.whole_foods[key]) {
        const it = makePlateItem(key, q, colorForIndex(plate.length));
        if (it) plate.push(it);
      }
    }
    renderMenuTiles();
    renderAll();
  }

  function loadEverydayMenu(menuId) {
    const menu = everydayMenus.find((m) => m.id === menuId);
    if (!menu || !bundle) return;
    openSwapIdx = -1;
    activeMenuId = menu.id;
    activeMealContext = menu.meal || "plate";
    if ($("quick_meal")) $("quick_meal").value = "";
    plate = [];
    for (const [key, q] of menu.items || []) {
      if (bundle.whole_foods[key]) {
        const it = makePlateItem(key, q, colorForIndex(plate.length));
        if (it) plate.push(it);
      }
    }
    renderMenuTiles();
    renderAll();
    $("log_status").textContent = `Loaded "${menu.name}". Adjust any portion or tap Swap below.`;
  }

  function computeMenuTotals(menu) {
    const t = { k: 0, p: 0, na: 0, fluid: 0, kcal: 0, protein_g: 0 };
    if (!bundle || !bundle.whole_foods) return t;
    for (const [key, qty] of menu.items || []) {
      const f = bundle.whole_foods[key];
      if (!f) continue;
      t.k += Number(f.k || 0) * qty;
      t.p += Number(f.p || 0) * qty;
      t.na += Number(f.na || 0) * qty;
      t.fluid += Number(f.fluid || 0) * qty;
      t.kcal += Number(f.kcal || 0) * qty;
      t.protein_g += Number(f.protein_g || 0) * qty;
    }
    return t;
  }

  function clearSwapUndo() {
    lastSwapUndo = null;
    clearTimeout(swapUndoTimer);
    const bar = $("swap_undo_bar");
    if (bar) {
      bar.hidden = true;
      bar.innerHTML = "";
    }
  }

  function renderMenuTiles() {
    const wrap = $("plate_menu_tiles");
    if (!wrap) return;
    const tabs = document.querySelectorAll("#plate_meal_tabs button[data-meal-tab]");
    tabs.forEach((btn) => {
      const on = btn.dataset.mealTab === activeMealTab;
      btn.classList.toggle("on", on);
      btn.setAttribute("aria-selected", on ? "true" : "false");
    });
    const noteEl = $("plate_meal_tab_note");
    if (noteEl) {
      const noteText = TAB_NOTES[activeMealTab] || "";
      noteEl.hidden = !noteText;
      noteEl.textContent = noteText;
    }
    const list = everydayMenus.filter((m) => m.meal === activeMealTab);
    if (!list.length) {
      wrap.innerHTML = '<p class="note">No ready-made meals in this tab yet.</p>';
      return;
    }
    wrap.innerHTML = list.map((m) => {
      const t = computeMenuTotals(m);
      const isSelected = m.id === activeMenuId;
      const highNaFlag = t.na >= 1000 ? '<span class="high-na-flag">High Na</span>' : "";
      return `
        <button type="button" class="menu-tile${isSelected ? " active" : ""}" data-menu-id="${escapeHTML(m.id)}">
          <span class="menu-tile-head"><strong>${escapeHTML(m.name)}</strong>${highNaFlag}</span>
          <small class="menu-sub">${escapeHTML(m.subtitle)}</small>
          <span class="menu-nums">K ${Math.round(t.k)} · P ${Math.round(t.p)} · Na ${Math.round(t.na)} · ${Math.round(t.kcal)}&nbsp;kcal · ${fmt1(t.protein_g)}g&nbsp;pro</span>
        </button>`;
    }).join("");
  }

  function renderFoodResults() {
    const q = ($("food_search").value || "").trim().toLowerCase();
    const cat = $("food_cat").value || "";
    const matches = foodList.filter((item) => {
      if (!q && item.alias_of) return false;
      if (cat && item.cat !== cat) return false;
      if (!q) return true;
      return item.key.includes(q) || (item.note || "").toLowerCase().includes(q);
    }).slice(0, 32);

    if (!matches.length) {
      $("food_results").innerHTML = '<div class="food-option"><span>No matching foods in the built-in table.</span></div>';
      return;
    }
    $("food_results").innerHTML = matches.map((f) => {
      const macroBit = f.kcal !== null ? ` · ${Math.round(f.kcal)} kcal · ${fmt1(f.protein_g)}g pro` : "";
      return `
      <button type="button" class="food-option" data-add-key="${escapeHTML(f.key)}">
        <span>
          <strong>${escapeHTML(f.key)}</strong>
          <small>${escapeHTML(f.serving)} · K ${Math.round(f.k)} · P ${Math.round(f.p)} · Na ${Math.round(f.na)}${macroBit}</small>
        </span>
        <span class="add-tag">+ Add</span>
      </button>`;
    }).join("");
  }

  function itemNeedsSwap(item) {
    const th = (bundle && bundle.screener_rules && bundle.screener_rules.swap_thresholds) || { k: 250, p: 150, na: 250 };
    return (item.k * item.q) >= th.k || (item.p * item.q) >= th.p || (item.na * item.q) >= th.na;
  }

  function getSwapInfo(item) {
    if (!bundle || !window.RenalStaticApi || typeof window.RenalStaticApi.suggestSwaps !== "function") return null;
    return window.RenalStaticApi.suggestSwaps(bundle, item.key, 3);
  }

  function renderSwapPopover(item, idx) {
    const info = getSwapInfo(item);
    if (!info) return '<div class="swap-popover"><p class="note">Swap lookup is unavailable right now.</p></div>';
    if (info.message_only || !(info.swaps || []).length) {
      return `<div class="swap-popover" role="region" aria-label="Swap options for ${escapeHTML(item.name)}">
        <p class="note">${escapeHTML(info.note || "No clearly lower swap in this category.")}</p>
      </div>`;
    }
    const worst = info.worst_nutrient || "k";
    const worstName = NUTRIENT_NAMES[worst] || worst;
    const rows = info.swaps.map((cand) => {
      const deltaN = Math.round((Number(cand[worst] || 0) - Number(item[worst] || 0)) * item.q);
      const deltaNSign = deltaN <= 0 ? `−${Math.abs(deltaN)}` : `+${deltaN}`;
      let proBit = "";
      if (item.protein_g !== null && cand.protein_g !== null && cand.protein_g !== undefined) {
        const dp = (Number(cand.protein_g) - Number(item.protein_g)) * item.q;
        if (Math.abs(dp) >= 0.5) {
          proBit = ` · protein ${dp < 0 ? "−" : "+"}${fmt1(Math.abs(dp))} g`;
        } else {
          proBit = " · similar protein";
        }
      }
      return `
        <button type="button" class="swap-choice" data-swap-idx="${idx}" data-swap-to="${escapeHTML(cand.name)}">
          <span>
            <strong>${escapeHTML(cand.name)}</strong>
            <small>${deltaNSign} mg ${worst.toUpperCase()}${proBit} · lower in ${worstName} per serving</small>
          </span>
          <span class="swap-apply-tag">Use swap</span>
        </button>`;
    }).join("");
    return `<div class="swap-popover" role="region" aria-label="Lower-${worstName} swap options for ${escapeHTML(item.name)}">
      <div class="swap-popover-head">
        <span>Lower in ${escapeHTML(worstName)} per serving (educational comparison):</span>
        <button type="button" class="text-btn" data-close-swap="1">Close</button>
      </div>
      ${rows}
    </div>`;
  }

  function applySwap(idx, newKey) {
    const oldItem = plate[idx];
    if (!oldItem || !bundle || !bundle.whole_foods[newKey]) return;
    const replacement = makePlateItem(newKey, oldItem.q, oldItem.color);
    if (!replacement) return;
    lastSwapUndo = { idx, prevItem: { ...oldItem }, newName: newKey };
    plate[idx] = replacement;
    openSwapIdx = -1;
    renderAll();
    const bar = $("swap_undo_bar");
    if (bar) {
      bar.hidden = false;
      bar.innerHTML = `<span>Swapped <strong>${escapeHTML(oldItem.name)}</strong> → <strong>${escapeHTML(newKey)}</strong> (same portion).</span> <button type="button" class="undo-btn" id="undo_swap_btn">Undo</button>`;
      clearTimeout(swapUndoTimer);
      swapUndoTimer = setTimeout(() => {
        bar.hidden = true;
        bar.innerHTML = "";
        lastSwapUndo = null;
      }, 6000);
    }
  }

  function undoLastSwap() {
    if (!lastSwapUndo) return;
    const { idx, prevItem } = lastSwapUndo;
    if (idx >= 0 && idx < plate.length) {
      plate[idx] = prevItem;
    }
    lastSwapUndo = null;
    clearTimeout(swapUndoTimer);
    const bar = $("swap_undo_bar");
    if (bar) {
      bar.hidden = true;
      bar.innerHTML = "";
    }
    renderAll();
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
      svg += `<text x="170" y="124" text-anchor="middle" fill="#6b7f85" font-size="13">Tap a meal or add foods</text>`;
    }
    $("plate_svg").innerHTML = svg;
  }

  function renderPlateItems() {
    $("item_count").textContent = `${plate.length} item${plate.length === 1 ? "" : "s"}`;
    $("clear_plate").hidden = plate.length === 0;
    $("log_plate_btn").disabled = plate.length === 0;

    if (!plate.length) {
      $("plate_items").innerHTML = '<p class="note">Your plate is empty. Tap an everyday meal above or click "+ Add" on any food.</p>';
      return;
    }
    $("plate_items").innerHTML = plate.map((item, idx) => {
      const canSwap = itemNeedsSwap(item);
      const stepDelta = item.portions ? 1 : 0.25;
      const maxQ = item.portions ? Math.max(...item.portions) : 3;
      const macroBit = item.kcal !== null ? ` · ${Math.round(item.kcal * item.q)} kcal · ${fmt1(item.protein_g * item.q)}g pro` : "";
      const swapOpen = openSwapIdx === idx;
      return `
      <div class="plate-row-wrap">
        <div class="plate-row">
          <span class="swatch" style="background:${item.color}"></span>
          <div>
            <strong>${escapeHTML(item.name)}</strong>
            <small>${escapeHTML(item.serving)} · K ${Math.round(item.k * item.q)} · P ${Math.round(item.p * item.q)} · Na ${Math.round(item.na * item.q)}${item.fluid ? ` · ${Math.round(item.fluid * item.q)} mL` : ""}${macroBit}</small>
          </div>
          <div class="row-controls">
            ${canSwap ? `<button type="button" class="swap-btn${swapOpen ? " on" : ""}" data-open-swap="${idx}" aria-expanded="${swapOpen ? "true" : "false"}">Swap</button>` : ""}
            <div class="step">
              <button type="button" data-idx="${idx}" data-delta="-${stepDelta}" aria-label="Decrease ${escapeHTML(item.name)}">−</button>
              <output>${FRACTIONS[item.q] || item.q}</output>
              <button type="button" data-idx="${idx}" data-delta="${stepDelta}" aria-label="Increase ${escapeHTML(item.name)}" ${item.q >= maxQ ? "disabled" : ""}>+</button>
            </div>
          </div>
        </div>
        ${swapOpen ? renderSwapPopover(item, idx) : ""}
      </div>`;
    }).join("");
  }

  function computePlateMacros() {
    let kcal = 0, protein = 0, carbs = 0, fat = 0, fiber = 0, pKnown = 0, proKnown = 0;
    let missingMacros = 0;
    const sources = new Set();
    const labelChecks = [];
    for (const item of plate) {
      if (item.p_source) sources.add(item.p_source);
      if (item.p_additive_check) labelChecks.push(item.name);
      if (item.kcal === null || item.protein_g === null || item.carbs_g === null || item.fat_g === null || item.fiber_g === null) {
        missingMacros += 1;
        continue;
      }
      kcal += item.kcal * item.q;
      protein += item.protein_g * item.q;
      carbs += item.carbs_g * item.q;
      fat += item.fat_g * item.q;
      fiber += item.fiber_g * item.q;
      pKnown += item.p * item.q;
      proKnown += item.protein_g * item.q;
    }
    const allMinimal = plate.length > 0 && plate.every((i) => i.p_source === "minimal");
    return { kcal, protein, carbs, fat, fiber, pKnown, proKnown, missingMacros, sources: [...sources], labelChecks, allMinimal };
  }

  function renderMacrosAndDetail() {
    const strip = $("plate_macro_strip");
    const detail = $("plate_dietitian_detail");
    if (!strip || !detail) return;
    if (!plate.length) {
      strip.innerHTML = '<span class="macro-empty">Calories, protein, carbs, fat, and fiber fill in automatically when you add foods.</span>';
      detail.innerHTML = '<p class="note">Add foods to inspect macros, phosphorus-to-protein ratio, and phosphorus absorption context.</p>';
      return;
    }
    const m = computePlateMacros();
    const suffix = m.missingMacros > 0 ? " (partial)" : "";
    strip.innerHTML = `
      <div class="macro-cell"><span>Calories</span><b>${Math.round(m.kcal)}</b></div>
      <div class="macro-cell"><span>Protein</span><b>${fmt1(m.protein)} g</b></div>
      <div class="macro-cell"><span>Carbs</span><b>${fmt1(m.carbs)} g</b></div>
      <div class="macro-cell"><span>Fat</span><b>${fmt1(m.fat)} g</b></div>
      <div class="macro-cell"><span>Fiber</span><b>${fmt1(m.fiber)} g</b></div>
      ${suffix ? `<p class="macro-partial-note">${m.missingMacros} item(s) missing macro data; totals above are known subtotals.</p>` : ""}
    `;

    // P:Protein Ratio (Claude Sonnet exact clinical rule)
    let ratioHtml = "";
    if (!m.allMinimal && m.proKnown >= 1) {
      const ratio = (m.pKnown / m.proKnown).toFixed(1);
      const lowProNote = m.proKnown < 5
        ? ' <span class="detail-muted">Low-protein plate — this ratio is less meaningful.</span>'
        : "";
      ratioHtml = `
        <div class="detail-block">
          <div class="detail-kicker">Phosphorus-to-Protein Ratio</div>
          <p class="ratio-line"><strong>About ${ratio} mg phosphorus per gram of protein</strong> on this plate.${lowProNote}</p>
          <p class="note">This is a way to compare foods, not a target. Your care team decides what is right for you.</p>
        </div>`;
    } else {
      ratioHtml = `
        <div class="detail-block">
          <div class="detail-kicker">Phosphorus-to-Protein Ratio</div>
          <p class="note">Not shown for very low-protein plates or drinks (under 1 g protein).</p>
        </div>`;
    }

    // Phosphorus absorption & additive context
    const sourceItems = m.sources.filter((s) => s !== "minimal").map((s) => `<li>${escapeHTML(P_SOURCE_LABELS[s] || s)}</li>`).join("");
    const checkCallout = m.labelChecks.length
      ? `<p class="check-callout"><strong>Label check:</strong> Commercial versions of <em>${escapeHTML(m.labelChecks.join(", "))}</em> sometimes contain added phosphates. Check package ingredients for words containing <strong>"phos"</strong>.</p>`
      : "";
    const meatNotes = plate.filter((i) => i.note).map((i) => `<li><strong>${escapeHTML(i.name)}:</strong> ${escapeHTML(i.note)}</li>`).join("");

    detail.innerHTML = `
      ${ratioHtml}
      <div class="detail-block">
        <div class="detail-kicker">Phosphorus Source &amp; Absorption Context</div>
        ${sourceItems ? `<ul class="detail-list">${sourceItems}</ul>` : '<p class="note">Only minimal-phosphorus items on this plate.</p>'}
        ${checkCallout}
        ${meatNotes ? `<ul class="detail-list">${meatNotes}</ul>` : ""}
        <p class="note">How much phosphorus your body absorbs depends on where it comes from. General estimates: plant foods about 30–50% (some is bound by phytate), animal foods about 40–60%, dairy about 50–70%, and phosphate additives in processed foods about 90–100%. These ranges are approximate and vary by person and food.</p>
      </div>
    `;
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

    renderMacrosAndDetail();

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
      ? `<table><tr><th>Food</th><th>Portion</th><th>K</th><th>P</th><th>Na</th><th>Fluid</th><th>kcal</th><th>Pro</th><th>Carb</th><th>Fat</th><th>Fiber</th></tr>` +
        plate.map((i) => `<tr><td>${escapeHTML(i.name)}</td><td>${FRACTIONS[i.q] || i.q} × ${escapeHTML(i.serving)}</td><td>${Math.round(i.k * i.q)} mg</td><td>${Math.round(i.p * i.q)} mg</td><td>${Math.round(i.na * i.q)} mg</td><td>${Math.round(i.fluid * i.q)} mL</td><td>${i.kcal !== null ? Math.round(i.kcal * i.q) : "—"}</td><td>${i.protein_g !== null ? fmt1(i.protein_g * i.q) + "g" : "—"}</td><td>${i.carbs_g !== null ? fmt1(i.carbs_g * i.q) + "g" : "—"}</td><td>${i.fat_g !== null ? fmt1(i.fat_g * i.q) + "g" : "—"}</td><td>${i.fiber_g !== null ? fmt1(i.fiber_g * i.q) + "g" : "—"}</td></tr>`).join("") +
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
      const state = window.RenalLimitState ? window.RenalLimitState.normalizeState(parsed) : { version: 2, next_id: 1, food_log: [], symptoms: [], labs: [], limits: null };
      const id = Math.max(1, Number(state.next_id) || 1);
      state.next_id = id + 1;
      const tot = { k: 0, p: 0, na: 0, fluid: 0 };
      for (const item of plate) {
        tot.k += item.k * item.q;
        tot.p += item.p * item.q;
        tot.na += item.na * item.q;
        tot.fluid += item.fluid * item.q;
      }
      const m = computePlateMacros();
      const allMacrosComplete = m.missingMacros === 0;
      const label = "Plate: " + plate.map((i) => `${FRACTIONS[i.q] || i.q} ${i.name}`).join(" + ");
      const entry = {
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
        nutrient_format: "explicit-null-v1",
        meal: activeMealContext || "plate",
        ...(allMacrosComplete ? {
          macro_format: "macros-v1",
          kcal: Math.round(m.kcal),
          protein_g: Math.round(m.protein * 10) / 10,
          carbs_g: Math.round(m.carbs * 10) / 10,
          fat_g: Math.round(m.fat * 10) / 10,
          fiber_g: Math.round(m.fiber * 10) / 10,
        } : {
          macro_format: "macros-v1",
          kcal: null,
          protein_g: null,
          carbs_g: null,
          fat_g: null,
          fiber_g: null,
        })
      };
      state.food_log.unshift(entry);
      state.food_log = state.food_log.slice(0, 500);
      localStorage.setItem(key, JSON.stringify(state));
      const macroMsg = allMacrosComplete ? ` · ${Math.round(m.kcal)} kcal, ${fmt1(m.protein)} g protein` : "";
      $("log_status").textContent = `Saved to Today's browser-local log (K ${Math.round(tot.k)} mg, P ${Math.round(tot.p)} mg, Na ${Math.round(tot.na)} mg${macroMsg}).`;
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
      everydayMenus = Array.isArray(bundle.everyday_menus) ? bundle.everyday_menus : [];
      foodList = Object.entries(bundle.whole_foods || {}).map(([key, v]) => ({
        key,
        cat: inferCat(key),
        serving: v.serving || "1 serving",
        k: Number(v.k || 0),
        p: Number(v.p || 0),
        na: Number(v.na || 0),
        fluid: Number(v.fluid || 0),
        kcal: numOrNull(v.kcal),
        protein_g: numOrNull(v.protein_g),
        carbs_g: numOrNull(v.carbs_g),
        fat_g: numOrNull(v.fat_g),
        fiber_g: numOrNull(v.fiber_g),
        p_source: v.p_source || null,
        alias_of: v.alias_of || null,
        portions: Array.isArray(v.portions) ? v.portions : null,
        note: v.note || ""
      })).sort((a, b) => {
        const aName = a.key.replace(/^\d+\s+/, "");
        const bName = b.key.replace(/^\d+\s+/, "");
        return aName.localeCompare(bName) || a.key.localeCompare(b.key);
      });
      renderMenuTiles();
      renderFoodResults();
      if (everydayMenus.some((m) => m.id === "l_chicken_rice_beans")) {
        loadEverydayMenu("l_chicken_rice_beans");
        $("log_status").textContent = "";
      } else {
        loadStarter("chicken_rice");
      }
    } catch (_) {
      $("food_results").innerHTML = '<div class="food-option"><span>Could not load food table.</span></div>';
    }
  }

  $("food_search").addEventListener("input", renderFoodResults);
  $("food_cat").addEventListener("change", renderFoodResults);
  if ($("quick_meal")) {
    $("quick_meal").addEventListener("change", (e) => {
      if (e.target.value) loadStarter(e.target.value);
    });
  }
  if ($("plate_meal_tabs")) {
    $("plate_meal_tabs").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-meal-tab]");
      if (!btn) return;
      activeMealTab = btn.dataset.mealTab;
      renderMenuTiles();
    });
  }
  if ($("plate_menu_tiles")) {
    $("plate_menu_tiles").addEventListener("click", (e) => {
      const btn = e.target.closest("button[data-menu-id]");
      if (btn) loadEverydayMenu(btn.dataset.menuId);
    });
  }
  $("food_results").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-add-key]");
    if (btn) addFoodToPlate(btn.dataset.addKey, 1);
  });
  $("plate_items").addEventListener("click", (e) => {
    const swapOpenBtn = e.target.closest("button[data-open-swap]");
    if (swapOpenBtn) {
      const idx = Number(swapOpenBtn.dataset.openSwap);
      openSwapIdx = openSwapIdx === idx ? -1 : idx;
      renderPlateItems();
      return;
    }
    if (e.target.closest("button[data-close-swap]")) {
      openSwapIdx = -1;
      renderPlateItems();
      return;
    }
    const swapChoice = e.target.closest("button[data-swap-to]");
    if (swapChoice) {
      applySwap(Number(swapChoice.dataset.swapIdx), swapChoice.dataset.swapTo);
      return;
    }
    const btn = e.target.closest("button[data-idx]");
    if (!btn) return;
    const idx = Number(btn.dataset.idx);
    const delta = Number(btn.dataset.delta);
    const item = plate[idx];
    if (!item) return;
    const maxQ = item.portions ? Math.max(...item.portions) : 3;
    item.q = Math.round((item.q + delta) * 4) / 4;
    if (item.q <= 0) {
      plate.splice(idx, 1);
      clearSwapUndo();
      if (openSwapIdx === idx) openSwapIdx = -1;
      else if (openSwapIdx > idx) openSwapIdx -= 1;
    } else if (item.q > maxQ) {
      item.q = maxQ;
    }
    renderAll();
  });
  if ($("swap_undo_bar")) {
    $("swap_undo_bar").addEventListener("click", (e) => {
      if (e.target.closest("#undo_swap_btn")) undoLastSwap();
    });
  }
  $("clear_plate").addEventListener("click", () => {
    plate = [];
    openSwapIdx = -1;
    clearSwapUndo();
    activeMenuId = "";
    activeMealContext = "plate";
    if ($("quick_meal")) $("quick_meal").value = "";
    $("log_status").textContent = "";
    renderMenuTiles();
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
