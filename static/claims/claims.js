/* ==========================================================================
   CLAIMFORGE_LOGIC_START  — 100% client-side port of claim_screener.py +
   the deterministic rewriter (rewriter.py::rewrite). No backend, no network.
   Ported to run parity-identical to the Python. Do not "clean up" — match
   semantics differ per category (word-boundary vs. plain substring) on purpose.
   ========================================================================== */
(function(global){
"use strict";

// --- Disease-claim verbs (illegal when aimed at a disease) ---
const DISEASE_VERBS = ["cure","cures","curing","treat","treats","treating","prevent","prevents","preventing",
  "heal","heals","healing","reverse","reverses","reversing","diagnose","diagnoses",
  "mitigate","mitigates","remedy","remedies","fight","fights","combat","combats",
  "eliminate","eliminates","destroy","destroys","kill","kills"];
// --- Named diseases/conditions (FDA disease claim triggers) ---
const DISEASES = ["cancer","tumor","carcinoma","diabetes","diabetic","arthritis","alzheimer","dementia",
  "parkinson","depression","anxiety disorder","bipolar","adhd","autism","heart disease",
  "cardiovascular disease","hypertension","high blood pressure","stroke","high cholesterol",
  "covid","coronavirus","influenza","the flu","infection","hiv","aids","hepatitis",
  "obesity","insomnia","migraine","osteoporosis","asthma","copd","ulcer","ibs",
  "crohn","colitis","psoriasis","eczema","acne","erectile dysfunction","std","herpes",
  "kidney disease","liver disease","gout","menopause","osteoarthritis","fibromyalgia",
  "epilepsy","seizure","glaucoma","cataract","thyroid disease","anemia","gallstones",
  "lupus","multiple sclerosis","als","lyme","shingles","candida","yeast infection",
  "urinary tract infection","uti","gerd","acid reflux","hemorrhoids","tinnitus","vertigo",
  "pcos","endometriosis","hypothyroidism","kidney stones","enlarged prostate","bph",
  "cirrhosis","fatty liver","pancreatitis","diverticulitis","gastritis","celiac","sciatica",
  "neuropathy","sleep apnea","macular degeneration","rosacea","melanoma","leukemia","lymphoma",
  "gonorrhea","chlamydia","tuberculosis","malaria","sepsis"];
// Conditions/symptoms the FDA also treats as disease claims when you say you treat/cure them.
const CONDITIONS = ["anxiety","depression","chronic pain","pain","inflammation","insomnia","sleeplessness",
  "high blood sugar","blood sugar","blood pressure","cholesterol","allergies","nausea",
  "addiction","withdrawal","weight gain","erectile","menstrual cramps","hot flashes",
  "brain fog","memory loss","hair loss","low libido","fatigue","low energy","stress",
  "mood swings","constipation","diarrhea","bloating","swelling","edema","joint pain",
  "muscle pain","back pain","headache","cramps","acne","wrinkles","cellulite","belly fat",
  "stubborn fat","water retention","cravings","toxins","leaky gut","adrenal fatigue"];
// --- Drug-implying / false-authority phrases --- (plain substring match, like Python `p in low`)
const DRUG_IMPLYING = ["fda approved","fda-approved","clinically proven to cure","clinically proven to treat",
  "pharmaceutical grade","prescription strength","doctor recommended to treat",
  "as effective as","better than","alternative to medication","replace your medication",
  "stop taking","get off your meds",
  "natural viagra","like viagra","harder erections","cure ed","male enhancement pill",
  "kills the virus","kills covid","prevents covid","treats covid","antiviral protection",
  "protects against coronavirus"];
// --- FTC red flags: unsubstantiated / absolute efficacy ---
const FTC_FLAGS = ["guaranteed","guarantee results","100% effective","100 percent","miracle","miraculous",
  "breakthrough","instant","instantly","overnight","permanent","permanently","risk-free",
  "no side effects","completely safe","proven results","clinically proven","scientifically proven",
  "money-back cure","works every time","everyone","no diet or exercise",
  "melt fat","melts fat","burn fat","burns fat","shed pounds","melt away fat","block fat",
  "block carbs","lose weight without","lose weight while you sleep","target belly fat",
  "shrink fat cells","eat whatever you want","lose 10 pounds","lose 20 pounds","flush fat",
  "detoxify your body","cleanse toxins"];
// --- Allowed structure/function language (needs the FDA disclaimer) ---
const SF_LANGUAGE = ["supports","promotes","maintains","helps maintain","boosts","enhances","improves",
  "for healthy","healthy immune","healthy digestion","healthy joints","energy","wellness",
  "antioxidant","supports a healthy"];
// --- FDA disclaimer markers (plain substring match) ---
const FDA_DISCLAIMER_MARKERS = ["not been evaluated by the food and drug","not evaluated by the fda",
  "not intended to diagnose","not intended to treat, cure"];

const CITATIONS = {
  disease_claim:"FD&C Act §201(g); 21 CFR 101.93(g) — a disease claim makes the product an unapproved new drug.",
  disease_term:"FDA structure/function final rule (65 FR 1000) — implied disease claims via context/testimonials.",
  drug_implying:"FD&C Act §201(g) & §502 — drug definition and misbranding.",
  ftc_substantiation:"FTC Act §5; FTC 'Health Products Compliance Guidance' — claims need competent, reliable scientific evidence.",
  missing_disclaimer:"21 CFR 101.93(c) — required DSHEA structure/function disclaimer."
};

const DISCLAIMER_TEXT = "This statement has not been evaluated by the Food and Drug Administration. " +
  "This product is not intended to diagnose, treat, cure, or prevent any disease.";
const NOTE = "Educational compliance screening — not legal advice. Confirm with counsel before publishing.";

// Escape a literal string for use in a RegExp (matches the effect of Python re.escape for matching).
function esc(s){ return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }
// Python _has: whole-word (\b...\b) match.
function _has(text, term){ return new RegExp("\\b" + esc(term) + "\\b").test(text); }
// Python _sentences: split on sentence-enders followed by ws, or newlines.
function _sentences(t){ return t.split(/(?<=[.!?])\s+|\n+/); }

function screen(text, product_type){
  product_type = product_type || "supplement";
  const low = " " + text.toLowerCase() + " ";
  const flags = [];
  let score = 0;

  const diseases_found = DISEASES.filter(d => _has(low, d));

  // 1) DISEASE CLAIM: a disease verb + a disease/condition term in the same sentence
  for (const s of _sentences(text)){
    const sl = " " + s.toLowerCase() + " ";
    const sv = DISEASE_VERBS.filter(v => _has(sl, v));
    const sd = DISEASES.concat(CONDITIONS).filter(d => _has(sl, d));
    if (sv.length && sd.length){
      flags.push({rule:"disease_claim", severity:"violation", text:s.trim().slice(0,160),
        why:`Claims to '${sv[0]}' '${sd[0]}' — an explicit DISEASE CLAIM. Illegal for a ${product_type} `+
            `without FDA drug approval; a leading cause of FDA/FTC warning letters.`,
        fix:`Reframe as structure/function: instead of '${sv[0]} ${sd[0]}', say what it SUPPORTS in a healthy body `+
            `(e.g. 'supports healthy immune function'), and add the FDA disclaimer.`, citation:""});
      score += 40;
    }
  }

  // 2) Disease terms present at all (even without a verb)
  const orphan_diseases = diseases_found.filter(d => !flags.some(f => f.text.toLowerCase().includes(d)));
  for (const d of orphan_diseases.slice(0,6)){
    flags.push({rule:"disease_term", severity:"warning", text:d,
      why:`Mentions the disease/condition '${d}'. Even without a treat/cure verb, naming a disease near your `+
          `product implies a disease claim (FDA reads context, testimonials, and ingredient-study citations).`,
      fix:`Avoid naming '${d}'. Speak to the healthy structure/function your product supports instead.`, citation:""});
    score += 12;
  }

  // 3) Drug-implying / false authority  (plain substring, Python `p in low`)
  for (const p of DRUG_IMPLYING){
    if (low.includes(p)){
      flags.push({rule:"drug_implying", severity:"violation", text:p,
        why:`'${p}' implies your product is a drug or a substitute for one — a serious FDA violation.`,
        fix:"Remove drug comparisons and any 'FDA approved' language (supplements are not FDA-approved).", citation:""});
      score += 30;
    }
  }

  // 4) FTC substantiation / absolute-efficacy language (whole-word)
  for (const p of FTC_FLAGS){
    if (_has(low, p)){
      flags.push({rule:"ftc_substantiation", severity:"warning", text:p,
        why:`'${p}' is an absolute/efficacy claim. The FTC requires competent, reliable scientific evidence; `+
            `unqualified claims like this draw enforcement.`,
        fix:`Soften to a qualified, substantiated statement, or drop '${p}'. Never promise guaranteed results.`, citation:""});
      score += 10;
    }
  }

  // 5) Structure/function present -> FDA disclaimer required
  const sf_present = SF_LANGUAGE.some(s => _has(low, s));
  const disclaimer_present = FDA_DISCLAIMER_MARKERS.some(m => low.includes(m));
  const needs_disclaimer = (sf_present || diseases_found.length > 0) &&
    (product_type === "supplement" || product_type === "cbd" || product_type === "food");
  if (needs_disclaimer && !disclaimer_present){
    flags.push({rule:"missing_disclaimer", severity:"warning", text:"(no FDA disclaimer found)",
      why:"You make structure/function claims but the required FDA disclaimer is missing.",
      fix:"Add: 'This statement has not been evaluated by the FDA. This product is not intended to diagnose, "+
          "treat, cure, or prevent any disease.'", citation:""});
    score += 8;
  }

  for (const f of flags) f.citation = CITATIONS[f.rule] || "";

  score = Math.min(score, 100);
  const has_violation = flags.some(f => f.severity === "violation");
  let verdict;
  if (has_violation || score >= 45) verdict = "high_risk";
  else if (flags.length || score >= 12) verdict = "needs_review";
  else verdict = "likely_compliant";

  const nv = flags.filter(f => f.severity === "violation").length;
  const nw = flags.filter(f => f.severity === "warning").length;
  let summary;
  if (verdict === "likely_compliant"){
    summary = "No obvious FDA/FTC red flags. Still have counsel review before publishing.";
  } else {
    const parts = [];
    if (nv) parts.push(`${nv} likely violation(s)`);
    if (nw) parts.push(`${nw} warning(s)`);
    summary = (verdict === "high_risk" ? "HIGH RISK — " : "Needs review — ") + parts.join(", ") + ".";
  }

  return {verdict, risk_score:score, flags, needs_disclaimer, disclaimer_present, summary,
          disclaimer_text:DISCLAIMER_TEXT, note:NOTE};
}

/* ---- deterministic rewriter (port of rewriter.py::rewrite) ---- */
const SF_MAP = {
  "anxiety":"a calm, balanced mood","stress":"a calm, balanced mood",
  "chronic pain":"healthy muscle and joint comfort","pain":"healthy muscle and joint comfort",
  "insomnia":"healthy, restful sleep","sleeplessness":"healthy, restful sleep",
  "depression":"a positive, balanced mood",
  "inflammation":"a healthy inflammatory response",
  "high blood sugar":"healthy blood sugar already within normal range",
  "blood sugar":"healthy blood sugar already within normal range",
  "diabetes":"healthy blood sugar already within normal range","diabetic":"healthy blood sugar already within normal range",
  "blood pressure":"cardiovascular health","high blood pressure":"cardiovascular health",
  "hypertension":"cardiovascular health","heart disease":"cardiovascular health",
  "cardiovascular disease":"cardiovascular health","stroke":"cardiovascular health",
  "cholesterol":"healthy cholesterol already within normal range","high cholesterol":"healthy cholesterol already within normal range",
  "cancer":"overall cellular health","tumor":"overall cellular health","carcinoma":"overall cellular health",
  "arthritis":"healthy joints and flexibility","osteoarthritis":"healthy joints and flexibility",
  "immune":"a healthy immune system","infection":"a healthy immune system",
  "covid":"a healthy immune system","coronavirus":"a healthy immune system",
  "the flu":"a healthy immune system","influenza":"a healthy immune system",
  "memory loss":"healthy memory and focus","brain fog":"healthy mental clarity and focus",
  "dementia":"healthy cognitive function","alzheimer":"healthy cognitive function","parkinson":"healthy cognitive function",
  "hair loss":"healthy hair","low libido":"healthy vitality","erectile":"healthy vitality",
  "migraine":"head comfort","nausea":"digestive comfort","ibs":"digestive comfort",
  "allergies":"a healthy histamine response","menopause":"comfort during menopause",
  "hot flashes":"comfort during hormonal changes","menstrual cramps":"menstrual comfort",
  "weight gain":"healthy weight management","obesity":"healthy weight management",
  "fatigue":"healthy energy levels","osteoporosis":"healthy bones",
  "asthma":"respiratory comfort","copd":"respiratory comfort",
  "addiction":"overall wellness","withdrawal":"overall wellness"
};

// Python str.strip(chars) — trim any of the given chars from both ends.
function stripChars(s, chars){
  let i = 0, j = s.length;
  while (i < j && chars.indexOf(s[i]) !== -1) i++;
  while (j > i && chars.indexOf(s[j-1]) !== -1) j--;
  return s.slice(i, j);
}
const STRIP_SET = " ,.-—;:";  // space , . - em-dash ; :

function _join(items){
  const seen = new Set(); const out = [];
  for (const it of items){ if (!seen.has(it)){ seen.add(it); out.push(it); } }
  if (out.length === 1) return out[0];
  if (out.length === 2) return out[0] + " and " + out[1];
  return out.slice(0,-1).join(", ") + ", and " + out[out.length-1];
}
function _sf_for(cond){ return SF_MAP.hasOwnProperty(cond) ? SF_MAP[cond] : "overall wellness"; }
function _sentences_ne(t){ return t.split(/(?<=[.!?])\s+|\n+/).filter(s => s.trim()); }

function rewrite(text, product_type){
  product_type = product_type || "supplement";
  const out_sentences = [];
  let changed = false;
  const verbAlt = new RegExp("\\b(" + DISEASE_VERBS.map(esc).join("|") + ")\\b", "i");

  for (const s of _sentences_ne(text)){
    const sl = " " + s.toLowerCase() + " ";
    const verbs = DISEASE_VERBS.filter(v => _has(sl, v));
    const conds = DISEASES.concat(CONDITIONS).filter(c => _has(sl, c));
    if (verbs.length && conds.length){
      const m = s.match(verbAlt);
      let subject = m ? s.slice(0, m.index) : "";
      const scrub = FTC_FLAGS.concat(DRUG_IMPLYING, ["proven to","designed to","helps to","help to","formulated to"]);
      for (const p of scrub) subject = subject.replace(new RegExp("\\b" + esc(p) + "\\b", "ig"), "");
      subject = stripChars(subject.replace(/\s{2,}/g, " "), STRIP_SET);
      subject = stripChars(subject.replace(/^(?:to|and|or|that|which|so|is|are)\b[\s,]*/i, ""), STRIP_SET);
      if (subject.split(/\s+/).filter(w => w.length > 1).length < 1) subject = "This product";
      const sf = _join(conds.map(_sf_for));
      out_sentences.push(`${subject} may help support ${sf}.`);
      changed = true;
      continue;
    }
    // non-disease sentence: strip drug-implying + FTC phrases + residual efficacy tails
    let cleaned = s;
    for (const p of DRUG_IMPLYING.concat(FTC_FLAGS))
      cleaned = cleaned.replace(new RegExp("\\b" + esc(p) + "\\b[\\s,\\-—!]*", "ig"), "");
    const pats = [/\b\d{1,3}\s*%/ig, /\bworks?\b[^.!?]*\bof the time\b/ig, /\bin (?:days|weeks|hours)\b/ig,
                  /\bresults?\b/ig, /\byour medication\b/ig, /\bthis (?:cure|remedy)\b/ig];
    for (const pat of pats) cleaned = cleaned.replace(pat, "");
    cleaned = stripChars(cleaned.replace(/\s{2,}/g, " "), STRIP_SET);
    if (cleaned !== s) changed = true;
    if (cleaned.length > 3)
      out_sentences.push(/[.!?]$/.test(cleaned) ? cleaned : cleaned + ".");
  }

  let rewritten = out_sentences.join(" ").trim();
  if (!rewritten){ rewritten = "This product supports overall wellness."; changed = true; }

  if ((product_type === "supplement" || product_type === "cbd" || product_type === "food") &&
      rewritten.toLowerCase().includes("support")){
    if (!rewritten.toLowerCase().includes("not been evaluated"))
      rewritten += " " + DISCLAIMER_TEXT;
  }

  const verify = screen(rewritten, product_type);
  return {rewrite:rewritten, changed, verify, clean:verify.verdict === "likely_compliant"};
}

global.ClaimForge = { screen, rewrite };
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this));
/* CLAIMFORGE_LOGIC_END */

/* ---- Stripe: static mode uses a Payment Link. To go live, create a $99
   Stripe Payment Link and paste it into STRIPE_PAYMENT_LINK below — that's the
   only change needed. Optionally set CONTACT_EMAIL for the pre-launch fallback
   (leave both empty to show a plain "coming soon" note). ---- */
const STRIPE_PAYMENT_LINK = ""; // e.g. "https://buy.stripe.com/xxxxxxxx"
const CONTACT_EMAIL = "";       // e.g. "you@yourdomain.com" (shown only until the link is set)

const EX=[
  "Our CBD gummies cure anxiety and treat chronic pain — guaranteed results in days!",
  "This mushroom complex supports healthy immune function and promotes restful sleep. This statement has not been evaluated by the FDA. This product is not intended to diagnose, treat, cure, or prevent any disease.",
  "Clinically proven to prevent cancer and reverse diabetes. FDA approved. Stop taking your medication — this miracle cure works 100% of the time."
];
const $=id=>document.getElementById(id);
document.querySelectorAll('[data-ex]').forEach(a=>a.onclick=()=>{$('txt').value=EX[+a.dataset.ex];run();});
let last={text:'',ptype:'supplement',report:null};
function run(){
  const b=$('go');b.disabled=true;b.textContent='Scanning…';
  last.text=$('txt').value;last.ptype=$('ptype').value;
  try{
    last.report=window.ClaimForge.screen(last.text,last.ptype);render(last.report);
  }catch(e){$('report').innerHTML='<div class="empty">Could not run the scanner.</div>';}
  b.disabled=false;b.textContent='Scan for compliance';
}
function escHtml(s){return (s||'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));}
function reportText(r){
  let t=`CLAIMFORGE COMPLIANCE REPORT\nVerdict: ${r.verdict.replace(/_/g,' ').toUpperCase()} (risk ${r.risk_score}/100)\n${r.summary}\n`;
  r.flags.forEach((f,i)=>{t+=`\n${i+1}. [${f.severity.toUpperCase()}] ${f.rule.replace(/_/g,' ')} — "${f.text}"\n   Why: ${f.why}\n   Fix: ${f.fix}\n   Cite: ${f.citation}\n`;});
  t+=`\n${r.note}`;return t;
}
function render(r){
  const vl={high_risk:'High risk',needs_review:'Needs review',likely_compliant:'Likely compliant'}[r.verdict];
  let h=`<div class="rtop"><button class="ghost" data-copy-report>Copy report</button></div>`;
  h+=`<div class="verdict ${r.verdict}"><div class="gauge">${r.risk_score}</div><div><div class="vlabel">${vl}</div><div class="vsum">${escHtml(r.summary)}</div></div></div>`;
  if(r.flags.length){
    for(const f of r.flags){
      h+=`<div class="flag ${f.severity}"><div class="tophead"><span class="sev ${f.severity}">${f.severity}</span><span class="rule">${f.rule.replace(/_/g,' ')}</span></div>`;
      h+=`<span class="matched mono">${escHtml(f.text)}</span><div class="why">${escHtml(f.why)}</div>`;
      if(f.fix)h+=`<div class="fix"><b>Fix:</b> ${escHtml(f.fix)}</div>`;
      if(f.citation)h+=`<div class="cite">${escHtml(f.citation)}</div>`;
      h+=`</div>`;
    }
  } else {
    h+=`<div class="empty page-u02">No FDA/FTC red flags detected in this copy.</div>`;
  }
  if(r.needs_disclaimer && !r.disclaimer_present){
    h+=`<div class="disc"><b>Required FDA disclaimer (missing):</b><span class="mono" id="dtext">${escHtml(r.disclaimer_text)}</span><button class="copy" data-copy-target="dtext">Copy disclaimer</button></div>`;
  }
  if(r.verdict!=='likely_compliant'){
    h+=`<div class="rwbar"><button class="rwbtn" id="rw">✦ Generate compliant version</button><div id="rwout"></div></div>`;
    h+=`<div class="rwbar page-u03"><button class="rwbtn page-u04" id="buy">Get the Full Compliance Report — $99</button><div id="buyout"></div></div>`;
  }
  window.REPORT_TEXT=reportText(r);
  $('report').innerHTML=h;$('note').textContent=r.note;
  const rw=$('rw');if(rw)rw.onclick=doRewrite;
  const buy=$('buy');if(buy)buy.onclick=doCheckout;
}
function doCheckout(){
  if(STRIPE_PAYMENT_LINK){location.href=STRIPE_PAYMENT_LINK;return;}
  const contact = CONTACT_EMAIL
    ? ' — email <a href="mailto:'+CONTACT_EMAIL+'?subject=ClaimForge%20Full%20Report">'+CONTACT_EMAIL+'</a> to purchase'
    : '';
  $('buyout').innerHTML='<div class="empty">Full report coming soon'+contact+'.</div>';
}
function doRewrite(){
  const b=$('rw');b.disabled=true;b.textContent='Rewriting…';
  try{
    const d=window.ClaimForge.rewrite(last.text,last.ptype);
    const clean=d.clean;
    $('rwout').innerHTML=`<div class="rwpanel"><span class="badge ${clean?'':'warnbadge'}">${clean?'✓ Verified compliant, risk 0':'Improved — residual risk '+d.verify.risk_score}</span>`+
      `<div class="out mono" id="rwtext">${escHtml(d.rewrite)}</div>`+
      `<button class="copy page-u05" data-copy-target="rwtext">Copy compliant copy</button></div>`;
    b.textContent='✦ Generate compliant version';b.disabled=false;
  }catch(e){$('rwout').innerHTML='<div class="empty">Rewrite failed.</div>';b.disabled=false;b.textContent='✦ Generate compliant version';}
}
$('go').onclick=run;
const params=new URLSearchParams(location.search);
const dm=params.get('demo');
if(dm!==null&&EX[+dm]){$('txt').value=EX[+dm];$('ptype').value='cbd';run();if(params.get('rw')==='1'&&$('rw')){doRewrite();}}

document.addEventListener("click",function(event){
  var button=event.target.closest("[data-copy-report],[data-copy-target]");
  if(!button)return;
  var target=button.getAttribute("data-copy-target");
  var value=button.hasAttribute("data-copy-report")?REPORT_TEXT:(document.getElementById(target)||{}).textContent;
  if(!value)return;
  navigator.clipboard.writeText(value).then(function(){button.textContent=button.hasAttribute("data-copy-report")?"Report copied ✓":"Copied ✓";});
});
