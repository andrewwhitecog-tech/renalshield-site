// Client-side static API shim for GitHub Pages deployment of RenalShield.
// Intercepts same-origin /api/* requests so screening, presets, swaps, cookbook browsing,
// whole-food lookup, and OpenFoodFacts barcode lookup run without a Python server.
(function () {
  "use strict";

  const origFetch = window.fetch.bind(window);
  let bundlePromise = null;

  function loadBundle() {
    if (!bundlePromise) {
      bundlePromise = origFetch("/static/data/static_bundle.json").then((r) => {
        if (!r.ok) throw new Error("Could not load static food dataset.");
        return r.json();
      });
    }
    return bundlePromise;
  }

  function jsonResp(payload, status = 200) {
    return new Response(JSON.stringify(payload), {
      status,
      headers: { "Content-Type": "application/json; charset=utf-8" },
    });
  }

  function escapeRegex(s) {
    return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }

  function normalizeText(s) {
    return " " + String(s || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ") + " ";
  }

  function phraseIn(text, phrase) {
    const t = normalizeText(text);
    const p = String(phrase || "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").trim();
    if (!p) return false;
    const plural = p.endsWith("o") ? "(?:e?s)?" : "s?";
    return new RegExp("\\b" + escapeRegex(p) + plural + "\\b").test(t);
  }

  function findTerms(text, terms) {
    const t = normalizeText(text);
    const spans = [];
    for (const term of terms || []) {
      const body = escapeRegex(term) + (term.endsWith("o") ? "(?:e?s)?" : "s?");
      const re = term === "no salt"
        ? new RegExp("\\b(" + body + ")\\b(?!\\s+added\\b)", "g")
        : new RegExp("\\b(" + body + ")\\b", "g");
      let m;
      while ((m = re.exec(t)) !== null) {
        spans.push([m.index, m.index + m[1].length, m[1]]);
      }
    }
    spans.sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]) || a[0] - b[0]);
    const kept = [];
    for (const [s, e, label] of spans) {
      if (kept.some(([ks, ke]) => s >= ks && e <= ke)) continue;
      kept.push([s, e, label]);
    }
    kept.sort((a, b) => a[0] - b[0]);
    const seen = new Set();
    const out = [];
    for (const [, , label] of kept) {
      if (!seen.has(label)) {
        seen.add(label);
        out.push(label);
      }
    }
    return out;
  }

  function screenFood(rules, foodName, ingredients, kVal, pVal, naVal) {
    const flags = [];
    let score = 0;
    const text = `${foodName || ""} ${ingredients || ""}`;

    for (const term of findTerms(ingredients, rules.phosphate_additives)) {
      flags.push({
        kind: "phosphorus_additive",
        severity: "high",
        label: term,
        detail:
          "Inorganic phosphate additive — absorbed almost completely and usually NOT counted in the label's phosphorus. A leading hidden phosphorus source for dialysis patients.",
      });
      score += 35;
    }
    for (const term of findTerms(ingredients, rules.potassium_additives)) {
      const sev = term.includes("chloride") || term.includes("substitute") || term.includes("salt")
        ? "high"
        : "caution";
      flags.push({
        kind: "potassium_additive",
        severity: sev,
        label: term,
        detail: "Added potassium — potassium-chloride salt substitutes can spike serum potassium fast.",
      });
      score += sev === "high" ? 30 : 15;
    }
    for (const term of findTerms(ingredients, rules.sodium_additives)) {
      flags.push({
        kind: "sodium_additive",
        severity: "caution",
        label: term,
        detail: "Added sodium — drives thirst, fluid gain between dialysis sessions, and blood pressure.",
      });
      score += 10;
    }

    const nutrientList = [
      ["potassium", kVal],
      ["phosphorus", pVal],
      ["sodium", naVal],
    ];
    for (const [key, val] of nutrientList) {
      if (val === null || val === undefined || !Number.isFinite(Number(val))) continue;
      const numVal = Number(val);
      const [caution, high] = rules.thresholds[key];
      if (numVal >= high) {
        flags.push({
          kind: "nutrient",
          severity: "high",
          label: `${key} ${Math.round(numVal)} mg`,
          detail: `${Math.round(numVal)} mg ${key} per serving is high for a dialysis diet (>${high} mg).`,
        });
        score += 25;
      } else if (numVal >= caution) {
        flags.push({
          kind: "nutrient",
          severity: "caution",
          label: `${key} ${Math.round(numVal)} mg`,
          detail: `${Math.round(numVal)} mg ${key} per serving is borderline (>${caution} mg) — watch portion.`,
        });
        score += 12;
      }
    }

    if (kVal === null || kVal === undefined) {
      for (const f of findTerms(text, rules.high_k_foods)) {
        flags.push({ kind: "food", severity: "caution", label: f, detail: `'${f}' is naturally high in potassium — portion matters.` });
        score += 8;
      }
    }
    if (pVal === null || pVal === undefined) {
      for (const f of findTerms(text, rules.high_p_foods)) {
        flags.push({ kind: "food", severity: "caution", label: f, detail: `'${f}' is naturally high in phosphorus.` });
        score += 8;
      }
    }

    // Foods whose risk is not in the numbers: star fruit, coconut water, salt substitutes, grapefruit.
    const plain = plainName(foodName);
    const warning = SWAP_WARNINGS.find(([re]) => re.test(plain));
    if (warning) {
      flags.unshift({ kind: "food", severity: "high", label: "kidney warning", detail: warning[1] });
      score += 45;
    }
    if (GRAPEFRUIT.test(plain)) {
      flags.push({ kind: "food", severity: "caution", label: "medicine interaction", detail: GRAPEFRUIT_NOTE.trim() });
      score += 15;
    }

    score = Math.min(score, 100);
    const hasHigh = flags.some((f) => f.severity === "high");
    const verdict = hasHigh || score >= 45 ? "avoid" : (flags.length || score >= 15 ? "caution" : "ok");

    const pAdd = flags.filter((f) => f.kind === "phosphorus_additive");
    const kAdd = flags.filter((f) => f.kind === "potassium_additive");
    let summary;
    if (verdict === "ok") {
      summary = "No renal red flags found in what you entered. Still mind your total daily potassium, phosphorus, sodium, and fluid.";
    } else {
      const bits = [];
      if (pAdd.length) bits.push(`${pAdd.length} hidden phosphate additive(s)`);
      if (kAdd.length) bits.push("added potassium");
      const nut = [...new Set(flags.filter((f) => f.kind === "nutrient" && f.severity === "high").map((n) => n.label.split(" ")[0]))];
      if (nut.length) bits.push("high " + nut.join(", "));
      summary = (verdict === "avoid" ? "Best avoided" : "Use caution") +
        (bits.length ? ": " + bits.join("; ") : " — several borderline factors.");
    }

    if (warning) summary = warning[1];
    else if (GRAPEFRUIT.test(plain)) summary = (flags.length > 1 ? summary + " " : "Use caution. ") + GRAPEFRUIT_NOTE.trim();

    const swaps = [];
    if (pAdd.length) swaps.push("Look for a version whose ingredients contain NO word ending in 'phosphate' or 'phosphoric'.");
    if (kAdd.length) swaps.push("Avoid 'salt substitute' / 'lite salt' (potassium chloride). Use herbs, or plain salt in moderation.");
    if (flags.some((f) => f.kind === "sodium_additive")) swaps.push("Choose 'no salt added' / 'low sodium' versions; rinse canned foods.");

    return {
      verdict,
      score,
      flags,
      summary,
      swaps,
      disclaimer: "Educational only — not medical advice. Renal needs are individual; confirm with your renal dietitian or care team.",
    };
  }

  function matchWholeFood(wholeFoods, name) {
    if (!name) return null;
    const n = String(name).toLowerCase().trim();
    if (Object.prototype.hasOwnProperty.call(wholeFoods, n)) {
      return { ...wholeFoods[n], name, matched: n };
    }
    const keys = Object.keys(wholeFoods);
    const contained = keys.filter((k) => phraseIn(n, k));
    if (contained.length) {
      contained.sort((a, b) => b.length - a.length);
      const key = contained[0];
      return { ...wholeFoods[key], name, matched: key };
    }
    const container = keys.find((k) => phraseIn(k, n));
    if (container) return { ...wholeFoods[container], name, matched: container, fromContainer: true };
    return null;
  }

  function foodCategory(cats, name) {
    const n = String(name || "").toLowerCase();
    for (const [cat, kws] of Object.entries(cats || {})) {
      if (kws.some((kw) => n.includes(kw))) return cat;
    }
    return "other";
  }

  // Swap groups, written out food by food. Matching on words inside the name put jelly beans with vegetables ("bean"),
  // lemon-lime soda with fruit ("lemon") and dark chocolate with drinks. A food in no group gets no swap.
  const SWAP_GROUPS = {
    fruit: ["banana", "orange", "apple", "avocado", "cantaloupe", "honeydew", "watermelon", "grapes", "strawberries", "blueberries",
      "raspberries", "cranberries", "pineapple", "pear", "peach", "grapefruit", "mango", "kiwi", "cherries", "plum", "lemon",
      "dried apricots", "raisins", "dates", "prunes", "applesauce", "mandarin orange"],
    juice: ["orange juice", "apple juice", "cranberry juice", "grape juice", "tomato juice"],
    vegetable: ["potato", "sweet potato", "spinach", "tomato", "carrot", "broccoli", "cauliflower", "cabbage", "cucumber", "lettuce",
      "bell pepper", "green beans", "corn", "peas", "mushrooms", "onion", "celery", "asparagus", "brussels sprouts", "zucchini",
      "eggplant", "kale", "beets", "butternut squash", "french fries", "hash brown", "onion rings", "caesar salad", "pickle"],
    beans: ["beans", "black beans", "kidney beans", "chickpeas", "lentils"],
    protein: ["chicken breast", "egg", "egg whites", "ground beef", "steak", "pork chop", "salmon", "tuna", "shrimp", "cod", "turkey", "bacon",
      "ham", "hot dog", "sausage", "deli turkey", "tofu", "carne asada", "egg salad", "chicken salad"],
    milk: ["milk", "almond milk", "soy milk"],
    cheese: ["cheese", "cheddar cheese", "american cheese", "cottage cheese", "cream cheese"],
    "frozen dessert": ["ice cream", "sherbet"],
    "rice and pasta": ["white rice", "brown rice", "quinoa", "pasta", "fried rice", "mac and cheese"],
    bread: ["bread", "tortilla", "corn tortilla", "bagel", "english muffin", "white dinner roll", "biscuit", "crackers"],
    cereal: ["oatmeal", "bran cereal", "cornflakes"],
    nuts: ["almonds", "cashews", "walnuts", "trail mix"],
    "salty snack": ["potato chips", "pretzels", "unsalted pretzels", "rice cakes", "popcorn"],
    salsa: ["salsa", "home salsa"],
    drink: ["water", "coffee", "espresso", "tea", "cola", "lemon-lime soda", "ginger ale", "lemonade", "sports drink", "energy drink",
      "sugar-free energy drink", "red bull", "baja blast zero", "beer", "wine"],
  };
  // Never offered: lemon is a garnish here, not a fruit serving. Grapefruit interacts with medicines many kidney patients
  // take (tacrolimus, ciclosporin, some statins and blood-pressure tablets).
  const NEVER_OFFER = ["lemon", "grapefruit"];

  // Names the food table would misread, with a kidney warning that matters more than a swap. Matched on plainName().
  const SWAP_WARNINGS = [
    [/\b(coconut|coco) water\b/, "Coconut water is high in potassium. It is not a safe stand-in for water on a potassium limit."],
    [/\b(?<!\bno )salt substitute\b(?! free)|\b(lite|light|lo|low sodium|reduced sodium|half|potassium|nu) salt\b(?! (free|(and |n )?(pepper|vinegar)|peanut|nut|chip|cracker|popcorn|pretzel))|\b(losalt|nusalt|nosalt)\b|^no salt$|\bpotassium chloride\b/,
      "Many salt substitutes and 'lite' salts contain potassium chloride, which can raise potassium to a dangerous level. Ask your care team before using one."],
    [/\b(star ?fruit|carambola)\b/, "Star fruit can be toxic for people with kidney disease. Avoid it."],
  ];
  const GRAPEFRUIT = /\b(grapefruit|seville orange|pomelo)\b/;
  const GRAPEFRUIT_NOTE = "Grapefruit, pomelo and Seville orange interact with some medicines, including transplant medicines: ask your pharmacist. ";
  // "tomato soup" is not a tomato and "oat milk" is not cow's milk: better no answer than the wrong food's numbers.
  const DISH_WORDS = ["soup", "bread", "cake", "pie", "chip", "soda", "juice", "sauce", "chicken", "smoothie", "muffin", "milk", "wine", "sandwich", "sub", "salad", "bun", "patty", "bowl", "pizza"];
  const GENERIC_DISH_NOUNS = new Set(["soup", "sandwich", "cake", "muffin", "roll", "salad", "bowl", "sub", "bar", "pizza"]);
  const OTHER_MILKS = /\b(oat|rice|chocolate|coconut|cashew|goat|hemp|pea|condensed|evaporated) milk\b|\broot beer\b/;

  // lower case, hyphens and extra spaces gone, simple plurals made singular
  function plainName(name) {
    return String(name || "").toLowerCase().split(/[^a-z]+/).filter(Boolean)
      .map((w) => (w.length > 3 && !/(ss|us)$/.test(w) ? w.replace(/s$/, "") : w)).join(" ");
  }

  function misreadsDish(plain, matched, fromContainer = false) {
    if (OTHER_MILKS.test(plain)) return true;
    const typed = plain.split(" ");
    if (fromContainer && typed.length === 1 && GENERIC_DISH_NOUNS.has(typed[0])) return true;
    const known = plainName(matched).split(" ");
    return DISH_WORDS.some((w) => typed.includes(w) && !known.includes(w) && !(w === "soda" && swapGroup(matched) === "drink"));
  }

  // Urgent words come first; a food answer still follows, so a wrong guess here never hides a food warning.
  // Matched on plainName(): lower case, no punctuation, plural s dropped. Wording follows our blood pressure guide: call 911.
  const CRISIS = /\bsuicid|\b(kill|harm|hurting|killing|harming) myself\b|\bend(ing)? (my (own )?life|it all)\b|\b(want|going) to hurt myself\b|\bdialysi and die\b|\b(don t|dont|do not|no longer) want to (live|be alive|wake up)\b|\b(want to|wanna|wish i could|ready to) die\b(?! for (a|an|the|some|that|this|your|their)\b)|\bgoing to die\b(?! (if|from|for|of|when|because|eating))|\bbetter off dead\b/;
  const EMERGENCY = new RegExp([
    "\\bchest (is |feel |really |very )*(pain|pressure|tight|hurt|heavy)", "\\bcan t catch (my|his|her) breath", "\\b(pain|pressure|tightness|heaviness) in (my |the |his |her )?chest", "\\btight(ness)? (in )?(my )?chest",
    "\\b(can|could|can not|cannot|cant|couldn|could not|barely|not|trouble|hard to|difficulty|struggling)( t)?( to)? breath(e|ing)?\\b", "\\bbreathing (is |feel )?(hard|difficult|heavy)", "\\b(short(ness)?|out) of breath\\b", "\\bbreathless",
    "\\b(passed|passing|pass) out\\b", "\\bfaint(ed|ing)\\b", "\\bunconsciou", "\\bunresponsive", "\\bwon t wake\\b", "\\bseizure", "\\bslurred speech", "\\bface (is )?droop",
    "\\bhaving (a|another) (mild |mini |small )?(heart attack|stroke)\\b", "\\b(my|his|her) heart (is |keep |feel )*(racing|skipping|pounding|flutter)", "\\b(irregular|skipped) heart ?beat", "\\bpalpitation",
    "\\b(fistula|graft|catheter|access)( is| site| keep)* (bleed|gush)", "\\b(won t|will not|not|can t) stop (the )?bleeding", "\\bbleeding (won t|will not|doe?s?n? ?t?) stop",
    "\\b(severe|sudden|extreme) (muscle )?weak", "\\boverdos", "\\btook too (many|much)\\b(?=.*(pill|med|tablet|insulin|dose|binder))",
  ].join("|"));
  const ATTACK = /\b(had|have) (a|another) (mild |mini |small )?(heart attack|stroke)\b/;
  const LONG_AGO = /\b(last (week|month|year)|(week|month|year) ago|history of|in (19|20)\d\d)\b/;
  const CALL_911 = "Chest pain, trouble breathing, fainting, a seizure, signs of a stroke, severe weakness or an irregular heartbeat: call 911.";
  const MISSED = /\b(miss|missed|missing|skip|skipped|skipping)\b( (a|an|my|the|one|two|three|last|this|today|yesterday|hi|her|dialysi|hemo|pd|some|few)){0,4} (dialysi|treatment|session)\b|\b(didn t|did not|couldn t|can t) (go to|make it to|get to) (my )?(dialysi|treatment)/;

  function coachUrgent(plain) {
    if (CRISIS.test(plain)) {
      return {
        lines: [
          "Please reach out right now: in the US, call or text 988 (Suicide & Crisis Lifeline), any time. If you are in danger, call 911 or your local emergency number.",
          "You can also tell your dialysis nurse or social worker. They want to help.",
        ],
        safety_route: "emergency",
        urgency: "emergency",
      };
    }
    if (EMERGENCY.test(plain) || (ATTACK.test(plain) && !LONG_AGO.test(plain))) {
      return {
        lines: [
          "If this is happening now, it may be an emergency. Call 911 or your local emergency number, and tell them you have kidney disease and whether you are on dialysis or have missed a treatment.",
          "If you are at dialysis, tell your nurse right away. Do not drive yourself. RenalShield cannot judge symptoms.",
        ],
        safety_route: "emergency",
        urgency: "emergency",
      };
    }
    if (MISSED.test(plain)) {
      return {
        lines: ["If you missed a treatment, or might, call your dialysis unit now and follow what they tell you. Potassium and fluid can build up quickly.", CALL_911],
        safety_route: "urgent_clinic",
        urgency: "urgent",
      };
    }
    return null;
  }

  // An answer without swaps. It goes out as a normal result: the page shows any error only as "Swap lookup failed."
  function swapMessage(name, note) {
    return { food: String(name || ""), category: "", risk: {}, swaps: [], message_only: true, note };
  }

  function swapGroup(name) {
    for (const [group, foods] of Object.entries(SWAP_GROUPS)) if (foods.includes(name)) return group;
    return "";
  }

  function suggestSwaps(bundle, name, limit = 3) {
    const plain = plainName(name);
    const grapefruit = GRAPEFRUIT.test(plain) ? GRAPEFRUIT_NOTE : "";
    const warning = SWAP_WARNINGS.find(([re]) => re.test(plain));
    if (warning) return swapMessage(name, warning[1]);
    const f = matchWholeFood(bundle.whole_foods, name);
    if (!f || misreadsDish(plain, f.matched, Boolean(f.fromContainer))) {
      return swapMessage(name, grapefruit + `'${name}' is not in our food table yet, so there is no swap to suggest.`);
    }
    const th = bundle.screener_rules.swap_thresholds || { k: 250, p: 150, na: 250 };
    const risk = {};
    let worst = "k";
    let worstRatio = -1;
    for (const [n, t] of Object.entries(th)) {
      const val = Number(f[n] || 0);
      risk[n] = val >= t ? "high" : "ok";
      const ratio = val / t;
      if (ratio > worstRatio) {
        worstRatio = ratio;
        worst = n;
      }
    }
    const cat = foodCategory(bundle.screener_rules.cats, f.matched || name);
    const group = swapGroup(f.matched || name);
    const here = Number(f[worst] || 0);
    const cands = [];
    for (const [key, v] of Object.entries(bundle.whole_foods)) {
      if (key === f.matched) continue;
      if (!group || swapGroup(key) !== group || NEVER_OFFER.includes(key)) continue;
      // a drink is only ever swapped for water: sodas, alcohol and energy drinks are not a renal-friendly pick
      if (group === "drink" && key !== "water") continue;
      // never a swap that adds more than 100 mg of sodium
      if (Number(v.na || 0) > Number(f.na || 0) + 100) continue;
      // never more fluid than the food it replaces
      if (Number(v.fluid || 0) > Number(f.fluid || 0)) continue;
      // never offer a swap that is itself high in potassium, phosphorus or sodium
      if (Object.entries(th).some(([n, t]) => Number(v[n] || 0) >= t)) continue;
      if (Number(v[worst] || 0) < here * 0.75) {
        cands.push({
          name: key,
          k: v.k,
          p: v.p,
          na: v.na,
          fluid: v.fluid || 0,
          serving: v.serving,
          kcal: v.kcal ?? null,
          protein_g: v.protein_g ?? null,
          p_source: v.p_source || null,
        });
      }
    }
    cands.sort((a, b) => (a[worst] || 0) - (b[worst] || 0));
    return {
      food: f.matched || name,
      category: group || cat,
      risk,
      worst_nutrient: worst,
      worst_value_mg: here,
      flag: risk[worst] === "high",
      swaps: cands.slice(0, limit),
      note:
        grapefruit +
        (f.matched === "milk" || f.matched === "soy milk" ? "On plant milks, skip any carton with 'phosphate' in the ingredients. " : "") +
        (risk[worst] === "high" ? "HIGH " + worst.toUpperCase() : "OK on " + worst.toUpperCase()) +
        " - " +
        (cands.length ? `try these lower-${worst.toUpperCase()} picks:` : "no clearly-lower swap in this category."),
    };
  }

  function filterCookbook(cookbook, q, foodId) {
    const query = String(q || "").trim().toLowerCase();
    const fid = String(foodId || "").trim().toLowerCase();
    const recipes = (cookbook.recipes || []).filter((item) => {
      if (fid && !((item.food_ids || []).map((x) => String(x).toLowerCase()).includes(fid))) {
        return false;
      }
      if (!query) return true;
      const hay = [
        item.name, item.title, item.category, item.notes, item.why,
        ...(item.ingredients || []), ...(item.tags || []),
      ].filter(Boolean).join(" ").toLowerCase();
      return hay.includes(query);
    });
    return { ...cookbook, recipes };
  }

  async function lookupBarcodeOpenFoodFacts(rules, barcode) {
    const digits = String(barcode || "").replace(/\D/g, "");
    if (!digits) return { status: 404, body: { error: "Enter a numeric barcode." } };
    const url = `https://world.openfoodfacts.org/api/v2/product/${digits}.json?fields=product_name,brands,ingredients_text,nutriments,serving_size`;
    try {
      const r = await origFetch(url);
      const data = await r.json();
      if (data.status !== 1 && !data.product) {
        return { status: 404, body: { error: "Product not found. Enter the ingredients manually." } };
      }
      const p = data.product || {};
      const nutr = p.nutriments || {};
      const mg = (...keys) => {
        for (const k of keys) {
          const v = nutr[k];
          if (v !== undefined && v !== null && v !== "" && Number.isFinite(Number(v))) {
            return Math.round(Number(v) * 1000);
          }
        }
        return null;
      };
      let name = String(p.product_name || "").trim();
      const brand = String(p.brands || "").split(",")[0].trim();
      if (brand && !name.toLowerCase().includes(brand.toLowerCase())) name = `${brand} ${name}`.trim();
      const info = {
        name: name || `Item ${digits}`,
        ingredients: String(p.ingredients_text || "").trim(),
        k: mg("potassium_serving", "potassium_100g"),
        p: mg("phosphorus_serving", "phosphorus_100g"),
        na: mg("sodium_serving", "sodium_100g"),
        serving: String(p.serving_size || "").trim(),
        source: "openfoodfacts",
        barcode: digits,
      };
      const sc = screenFood(rules, info.name, info.ingredients, info.k, info.p, info.na);
      return { status: 200, body: { food: info, screen: sc } };
    } catch (_) {
      return { status: 404, body: { error: "Lookup failed. Check internet or enter ingredients manually." } };
    }
  }

  async function handleApi(urlObj, init) {
    const path = urlObj.pathname;
    const bundle = await loadBundle();
    let bodyObj = {};
    if (init && typeof init.body === "string" && init.body) {
      try { bodyObj = JSON.parse(init.body); } catch (_) { bodyObj = {}; }
    }

    if (path === "/api/presets") return jsonResp(bundle.presets);
    if (path === "/api/wholefoods") return jsonResp(bundle.whole_foods || {});
    if (path === "/api/everyday-menus") return jsonResp(bundle.everyday_menus || []);
    if (path === "/api/recipes") return jsonResp(bundle.recipes);
    if (path === "/api/business") return jsonResp(bundle.business);
    if (path === "/api/launch-gates") return jsonResp(bundle.launch_gates);
    if (path === "/api/glossary") return jsonResp(bundle.glossary);
    if (path === "/api/grocery-lists") return jsonResp(bundle.grocery_lists);
    if (path === "/api/clinical-content/status") return jsonResp(bundle.clinical_status);
    if (path === "/api/policies") return jsonResp(bundle.policies);

    if (path === "/api/screen") {
      const sc = screenFood(
        bundle.screener_rules,
        bodyObj.food_name || "",
        bodyObj.ingredients || "",
        bodyObj.potassium_mg ?? null,
        bodyObj.phosphorus_mg ?? null,
        bodyObj.sodium_mg ?? null
      );
      return jsonResp(sc);
    }

    if (path === "/api/wholefood") {
      const q = urlObj.searchParams.get("name") || "";
      const wf = matchWholeFood(bundle.whole_foods, q);
      const risky = SWAP_WARNINGS.find(([re]) => re.test(plainName(q)));
      if (risky) return jsonResp({ error: risky[1] }, 404);
      if (wf && misreadsDish(plainName(q), wf.matched, Boolean(wf.fromContainer))) return jsonResp({ error: "Not in the built-in food table. Enter nutrition manually or scan a barcode." }, 404);
      if (!wf) return jsonResp({ error: "Not in the built-in food table. Enter nutrition manually or scan a barcode." }, 404);
      const sc = screenFood(bundle.screener_rules, wf.name, "", wf.k, wf.p, wf.na);
      return jsonResp({ food: wf, screen: sc });
    }

    if (path === "/api/swaps") {
      const q = urlObj.searchParams.get("name") || "";
      const lim = Number(urlObj.searchParams.get("limit") || 3);
      const res = suggestSwaps(bundle, q, Number.isFinite(lim) ? lim : 3);
      return jsonResp(res, res.error ? 404 : 200);
    }

    if (path === "/api/lookup") {
      const res = await lookupBarcodeOpenFoodFacts(bundle.screener_rules, urlObj.searchParams.get("barcode") || "");
      return jsonResp(res.body, res.status);
    }

    if (path === "/api/cookbook") {
      return jsonResp(filterCookbook(bundle.cookbook, urlObj.searchParams.get("q"), urlObj.searchParams.get("food_id")));
    }
    if (path === "/api/cookbook/xref") {
      const fid = String(urlObj.searchParams.get("food_id") || "");
      const edges = (bundle.cookbook.xref_edges || []).filter((e) => e.food_id === fid);
      return jsonResp({ food_id: fid, edges });
    }
    if (path === "/api/cookbook/migration") {
      const q = String(urlObj.searchParams.get("q") || "").toLowerCase();
      const items = (bundle.migration.items || []).filter((it) => !q || JSON.stringify(it).toLowerCase().includes(q));
      return jsonResp({ ...bundle.migration, items: items.slice(0, 80) });
    }
    if (path === "/api/cookbook/import-candidates") {
      const q = String(urlObj.searchParams.get("q") || "").toLowerCase();
      const items = (bundle.imports.items || []).filter((it) => !q || JSON.stringify(it).toLowerCase().includes(q));
      return jsonResp({ ...bundle.imports, items: items.slice(0, 80) });
    }

    if (path === "/api/photo/capabilities") {
      return jsonResp({
        vision_available: false,
        ocr_available: false,
        mode: "static-manual",
        note: "Static web mode: enter or paste package ingredients and label numbers below for instant screening.",
      });
    }
    if (path === "/api/photo/review") {
      const serv = Math.max(1, Number(bodyObj.servings || 1));
      const mult = (v) => (v === null || v === undefined ? null : Math.round(Number(v) * serv));
      const sc = screenFood(
        bundle.screener_rules,
        "Reviewed label",
        bodyObj.ingredients || "",
        mult(bodyObj.potassium_mg),
        mult(bodyObj.phosphorus_mg),
        mult(bodyObj.sodium_mg)
      );
      return jsonResp({
        summary: sc.summary,
        ingredient_flags: sc.flags,
        totals: {
          sodium_mg: mult(bodyObj.sodium_mg),
          potassium_mg: mult(bodyObj.potassium_mg),
          phosphorus_mg: mult(bodyObj.phosphorus_mg),
        },
        servings: serv,
        chef_swaps: [],
        next_step: "Compare these totals against the personal limits set by your nephrologist or renal dietitian.",
        disclaimer: sc.disclaimer,
      });
    }

    if (path === "/api/coach") {
      const q = String(bodyObj.question || "").trim();
      const plain = plainName(q);
      const urgent = coachUrgent(plain);
      const found = matchWholeFood(bundle.whole_foods, q);
      // "potato soup" is not a potato: give no numbers for it, but still pass on the potato's warning
      const dish = found && ((found.matched === "milk" && OTHER_MILKS.test(plain)) || new RegExp("\\b" + plainName(found.matched) + " (" + DISH_WORDS.join("|") + ")\\b").test(plain));
      const warned = SWAP_WARNINGS.some(([re]) => re.test(plain));
      const wf = found && !dish && !warned ? found : null;
      const sc = screenFood(bundle.screener_rules, q, q, wf ? wf.k : null, wf ? wf.p : null, wf ? wf.na : null);
      const grounded = wf ? [wf.matched] : [];
      const lines = urgent ? [...urgent.lines] : [];
      const answersFood = !!(found || warned || sc.verdict !== "ok");
      if (wf) {
        lines.push(`Built-in reference for "${wf.matched}" (${wf.serving}): K ${wf.k} mg, P ${wf.p} mg, Na ${wf.na} mg, Fluid ${wf.fluid} mL.`);
      }
      const noNumbers = "I don't have numbers for that food, so I can't tell you whether it fits your diet. Check the label for potassium, phosphate additives and sodium, or ask your renal dietitian.";
      if (dish && !warned) {
        lines.push(noNumbers);
        const part = screenFood(bundle.screener_rules, found.matched, "", found.k, found.p, found.na);
        const risks = part.flags.filter((f) => f.kind === "nutrient").map((f) => (f.severity === "high" ? "high in " : "borderline for ") + f.label.split(" ")[0]);
        if (risks.length) {
          const whose = found.matched === "milk" ? "Cow's milk" : `Plain ${found.matched}`;
          lines.push(`Be careful: ${whose} on its own is ${risks.join(" and ")} for a dialysis diet (${found.serving}: K ${found.k} mg, P ${found.p} mg, Na ${found.na} mg). What you asked about may be too.`);
        }
        if (GRAPEFRUIT.test(plain)) lines.push(GRAPEFRUIT_NOTE.trim());
      } else if (!wf && sc.verdict === "ok") {
        if (!urgent) lines.push(noNumbers);
      } else {
        lines.push(sc.summary);
        const why = [...new Set(sc.flags.filter((f) => f.kind === "food" && f.detail).map((f) => f.detail))].filter((d) => !sc.summary.includes(d));
        if (!warned && why.length) lines.push(why.join(" "));
      }
      if (urgent && !answersFood) {
        return jsonResp({ answer: lines.join("\n\n"), safety_route: urgent.safety_route, urgency: urgent.urgency, marketing_allowed: false, model: "static-food-table", grounded_foods: [], pii_stripped: [] });
      }
      if (sc.swaps.length) lines.push("Practical label check: " + sc.swaps.join(" "));
      if (!urgent) lines.push(CALL_911);
      lines.push("Note: RenalShield is running in static educational mode, so interactive LLM coaching is offline here. Use the Screen tab or Guides for full ingredient & food-table checks, and confirm personal targets with your renal dietitian.");
      return jsonResp({
        answer: lines.join("\n\n"),
        ...(urgent ? { safety_route: urgent.safety_route, urgency: urgent.urgency, marketing_allowed: false } : {}),
        model: "static-food-table",
        grounded_foods: grounded,
        pii_stripped: [],
      });
    }

    if (path.startsWith("/api/checkout/") && path.endsWith("/session")) {
      return jsonResp({ ok: false, message: "Paid subscriptions remain off until clinical and release reviews are completed." }, 403);
    }
    if (path.startsWith("/api/license-inquiry/")) {
      const planId = decodeURIComponent(path.split("/").pop() || "partner");
      const matched = ((bundle.business && bundle.business.plans) || []).find((p) => p.id === planId);
      const planName = matched ? matched.name : planId.replace(/_/g, " ");
      const method = String((init && init.method) || "GET").toUpperCase();
      if (method === "POST") {
        if (!bodyObj.attest_no_phi) {
          return jsonResp({ error: "Please confirm that your inquiry does not include protected health information (PHI)." }, 400);
        }
        if (!String(bodyObj.contact_email || "").includes("@")) {
          return jsonResp({ error: "Please enter a valid work email address." }, 400);
        }
        const subject = `RenalShield ${planName} Inquiry — ${bodyObj.organization || bodyObj.contact_name || "Partner"}`;
        const summaryLines = [
          `Plan: ${planName}`,
          `Name: ${bodyObj.contact_name || "(not provided)"}`,
          `Email: ${bodyObj.contact_email || ""}`,
          `Organization: ${bodyObj.organization || "(not provided)"}`,
          `Role: ${bodyObj.role || "(not provided)"}`,
          `Intended use: ${bodyObj.intended_use || "(not provided)"}`,
          bodyObj.seats ? `Approx. seats: ${bodyObj.seats}` : null,
          bodyObj.timeline ? `Timeline: ${bodyObj.timeline}` : null,
          `Security/privacy review needed: ${bodyObj.security_review_needed ? "Yes" : "No"}`,
          `Non-PHI attested: Yes`,
          bodyObj.notes ? `\nNotes:\n${bodyObj.notes}` : null,
        ].filter(Boolean).join("\n");
        const mailto = `mailto:contact@northstarprime.net?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(summaryLines)}`;
        return jsonResp({
          ok: true,
          static_handoff: true,
          mailto,
          summary: summaryLines,
          inquiry: { id: Date.now() % 100000, plan_id: planId, plan_name: planName },
          message: "Your non-PHI inquiry brief is ready below. Click Open Email Draft (or copy the brief to contact@northstarprime.net) to send it directly — nothing is uploaded to a third-party server.",
        });
      }
      return jsonResp({
        mode: "renalshield-license-inquiry-v1",
        allowed: true,
        plan_id: planId,
        plan_name: planName,
        next_step: "Complete the non-PHI brief below or email contact@northstarprime.net directly.",
      });
    }
    if (path === "/api/vip/redeem") {
      return jsonResp({ valid: false, message: "Family/trial codes require the hosted RenalShield backend." }, 400);
    }

    return jsonResp({ error: "Not available in static mode." }, 404);
  }

  window.fetch = function (input, init) {
    try {
      const rawUrl = typeof input === "string" ? input : (input && input.url ? input.url : "");
      const urlObj = new URL(rawUrl, window.location.origin);
      if (urlObj.origin === window.location.origin && urlObj.pathname.startsWith("/api/")) {
        return handleApi(urlObj, init);
      }
    } catch (_) {
      // fall through to native fetch
    }
    return origFetch(input, init);
  };

  window.RenalStaticApi = {
    loadBundle,
    suggestSwaps,
    matchWholeFood,
  };
})();
