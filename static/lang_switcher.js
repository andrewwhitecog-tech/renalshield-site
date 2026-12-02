/* lang_switcher.js — reusable flag/language switcher for all NorthStar-family sites.
 *
 * Drop-in: <script src="/static/shared/lang_switcher.js"
 *            data-endpoint="/api/translate" data-langs="es,fr,pt,de,zh,ja,ko,ar,hi,ru"></script>
 *
 * - Renders a compact globe button top-right; click → flag menu.
 * - On select, machine-translates the visible page text via the endpoint
 *   (a server route that proxies your Pipedream-connected translation app).
 * - Caches every (lang → text) result in localStorage so repeat views are instant
 *   and the API is only hit once per unique string.
 * - Remembers the choice; re-applies on next load. English restores originals.
 *
 * The endpoint contract (POST JSON): { target: "es", q: ["text one","text two", ...] }
 *   → responds { t: ["texto uno","texto dos", ...] }   (same order/length)
 * That route is where Pipedream Connect runs the translate action (see translate_api.py).
 */
(function () {
  "use strict";
  var S = document.currentScript || {};
  var ENDPOINT = (S.getAttribute && S.getAttribute("data-endpoint")) || "/api/translate";
  var LANGS = ((S.getAttribute && S.getAttribute("data-langs")) || "es,fr,pt,de,zh,ja,ko,ar,hi,ru")
    .split(",").map(function (s) { return s.trim(); }).filter(Boolean);

  var NAMES = { en:"English", es:"Español", fr:"Français", pt:"Português", de:"Deutsch",
    zh:"中文", ja:"日本語", ko:"한국어", ar:"العربية", hi:"हिन्दी", ru:"Русский",
    it:"Italiano", nl:"Nederlands", pl:"Polski", tr:"Türkçe", vi:"Tiếng Việt", id:"Bahasa" };
  var FLAG = { en:"🇺🇸", es:"🇪🇸", fr:"🇫🇷", pt:"🇧🇷", de:"🇩🇪", zh:"🇨🇳", ja:"🇯🇵", ko:"🇰🇷",
    ar:"🇸🇦", hi:"🇮🇳", ru:"🇷🇺", it:"🇮🇹", nl:"🇳🇱", pl:"🇵🇱", tr:"🇹🇷", vi:"🇻🇳", id:"🇮🇩" };
  var RTL = { ar: 1, he: 1, fa: 1, ur: 1 };
  var SKIP = { SCRIPT:1, STYLE:1, NOSCRIPT:1, CODE:1, PRE:1, TEXTAREA:1 };
  var LSKEY = "nsp_lang", CACHE = "nsp_i18n_";

  var nodes = [], originals = [];   // captured text nodes + their English text

  function collect() {
    nodes = []; originals = [];
    var walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, {
      acceptNode: function (n) {
        if (!n.nodeValue || !n.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        var p = n.parentNode;
        while (p && p !== document.body) {
          if (SKIP[p.nodeName] || p.getAttribute && p.getAttribute("data-no-translate") !== null && p.hasAttribute("data-no-translate"))
            return NodeFilter.FILTER_REJECT;
          p = p.parentNode;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    var n; while ((n = walker.nextNode())) { nodes.push(n); originals.push(n.nodeValue); }
  }

  function cacheGet(lang, text) { try { return JSON.parse(localStorage.getItem(CACHE + lang) || "{}")[text]; } catch (e) { return null; } }
  function cachePut(lang, map) {
    try { var c = JSON.parse(localStorage.getItem(CACHE + lang) || "{}");
      for (var k in map) c[k] = map[k]; localStorage.setItem(CACHE + lang, JSON.stringify(c)); } catch (e) {}
  }

  function apply(texts) { for (var i = 0; i < nodes.length; i++) if (texts[i] != null) nodes[i].nodeValue = texts[i]; }
  function restore() { for (var i = 0; i < nodes.length; i++) nodes[i].nodeValue = originals[i];
    document.documentElement.setAttribute("dir", "ltr"); }

  function translate(lang) {
    if (lang === "en") { restore(); return Promise.resolve(); }
    if (!nodes.length) collect();
    var out = new Array(originals.length), need = [], needIdx = [];
    for (var i = 0; i < originals.length; i++) {
      var t = originals[i].trim(), lead = originals[i].match(/^\s*/)[0], tail = originals[i].match(/\s*$/)[0];
      var hit = cacheGet(lang, t);
      if (hit != null) out[i] = lead + hit + tail;
      else { need.push(t); needIdx.push({ i: i, lead: lead, tail: tail, key: t }); }
    }
    var uniq = need.filter(function (v, k) { return need.indexOf(v) === k; });
    var run = uniq.length ? fetch(ENDPOINT, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target: lang, q: uniq })
    }).then(function (r) { return r.json(); }).then(function (d) {
      var map = {}, res = (d && d.t) || [];
      for (var k = 0; k < uniq.length; k++) map[uniq[k]] = res[k] != null ? res[k] : uniq[k];
      cachePut(lang, map);
      needIdx.forEach(function (o) { out[o.i] = o.lead + (map[o.key] || o.key) + o.tail; });
    }).catch(function () { needIdx.forEach(function (o) { out[o.i] = originals[o.i]; }); }) : Promise.resolve();
    return run.then(function () {
      apply(out);
      document.documentElement.setAttribute("dir", RTL[lang] ? "rtl" : "ltr");
    });
  }

  function build() {
    var wrap = document.createElement("div");
    wrap.id = "nsp-lang"; wrap.setAttribute("data-no-translate", "");
    var trigger = document.createElement("button");
    trigger.id = "nsp-lang-btn";
    trigger.setAttribute("aria-label", "Change language");
    trigger.appendChild(document.createTextNode("Language "));
    var current = document.createElement("span");
    current.id = "nsp-lang-cur";
    trigger.appendChild(current);
    trigger.appendChild(document.createTextNode(" ▾"));
    var menuNode = document.createElement("div");
    menuNode.id = "nsp-lang-menu";
    menuNode.setAttribute("role", "menu");
    wrap.appendChild(trigger);
    wrap.appendChild(menuNode);
    document.body.appendChild(wrap);

    var menu = wrap.querySelector("#nsp-lang-menu"), cur = wrap.querySelector("#nsp-lang-cur");
    var list = ["en"].concat(LANGS);
    list.forEach(function (l) {
      var b = document.createElement("button");
      var flag = document.createElement("span");
      flag.className = "nsp-lang-flag";
      flag.textContent = FLAG[l] || "";
      b.appendChild(flag);
      b.appendChild(document.createTextNode(" " + (NAMES[l] || l.toUpperCase())));
      b.addEventListener("click", function () { menu.classList.remove("open"); set(l); });
      menu.appendChild(b);
    });
    trigger.addEventListener("click", function () { menu.classList.toggle("open"); });
    document.addEventListener("click", function (e) { if (!wrap.contains(e.target)) menu.classList.remove("open"); });

    function set(l) { cur.textContent = (FLAG[l] || "") ; localStorage.setItem(LSKEY, l); translate(l); }
    // restore prior choice, else detect browser language if we support it
    var saved = localStorage.getItem(LSKEY);
    if (!saved) { var b = (navigator.language || "en").slice(0, 2); saved = list.indexOf(b) > -1 ? b : "en"; }
    cur.textContent = FLAG[saved] || "";
    if (saved !== "en") { collect(); translate(saved); }
    wrap.set = set;
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", build);
  else build();
})();
