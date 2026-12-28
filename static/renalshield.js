// RenalShield client application. Kept external so CSP can reject inline scripts.
const $=id=>document.getElementById(id);
// One bounded attempt per action. Retries are explicit; POSTs are never replayed.
async function API(path,options={}){
  const {timeoutMs=path==='/api/coach'?45000:15000,...request}=options;
  const controller=new AbortController();
  let timer;
  try{
    return await Promise.race([
      (async()=>{
        const r=await fetch(path,{...request,signal:controller.signal});
        let j;
        try{j=await r.json();}catch(_){throw new Error('The service returned an unreadable response. Please try again.');}
        if(!j||typeof j!=='object')throw new Error('The service returned an unreadable response. Please try again.');
        if(!r.ok){
          const detail=Array.isArray(j.detail)?j.detail.map(item=>item?.msg).filter(Boolean).join('; '):(typeof j.detail==='string'?j.detail:'');
          throw new Error(j.error||detail||`Request failed (${r.status}). Please try again.`);
        }
        return j;
      })(),
      new Promise((_,reject)=>{timer=setTimeout(()=>{
        reject(new Error('The request took too long. Please try again when your connection is available.'));
        controller.abort();
      },timeoutMs);})
    ]);
  }catch(error){
    if(error instanceof TypeError)throw new Error('Could not connect to RenalShield. Check your connection, then try again.');
    throw error;
  }finally{clearTimeout(timer);}
}
const POST=(p,b)=>API(p,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});
const num=v=>{const text=String(v??'').trim();if(!text)return null;const value=Number(text);return Number.isFinite(value)?value:null;};
const hasNegativeValue=values=>values.some(value=>value!==null&&value<0);
const fmt=v=>Math.round(Number(v||0));
let PRESETS={foods:[],limits:[],recipes:[],xref:{},cookbook_sources:[]};
let COOKBOOK={recipes:[],sources:[],summary:{},xref_edges:[]};
let MIGRATION={items:[],summary:{}};
let IMPORTS={items:[],summary:{}};
let BUSINESS=null;
let PREFLIGHT=null;
let screenPresetId='';
const HEALTH_STORAGE_KEY='renalshield_private_health_v1';
const LIMIT_STATE=window.RenalLimitState;
const PRIVATE_BACKUP_MAX_BYTES=2*1024*1024;
const PRIVATE_BACKUP_FORMAT='renalshield-private-health';
const FOOD_NUTRIENT_FORMAT='explicit-null-v1';
function foodFluid(item){return num(Object.prototype.hasOwnProperty.call(item,'fluid_ml')?item.fluid_ml:item.fluid);}
function nutrientText(value){const amount=num(value);return amount===null?'Unknown':fmt(amount);}
function invalidNutrientFields(ids){return ids.some(id=>{const input=$(id);return input.validity?.badInput||String(input.value).trim()!==''&&num(input.value)===null;});}
function foodLogMessage(name,item){return `${name} added to today's browser-local log.${[item.k,item.p,item.na,foodFluid(item)].some(value=>num(value)===null)?' Some nutrient or fluid amounts remain Unknown.':''}`;}

function freshHealthState(){return LIMIT_STATE.freshState();}
function healthState(){
  try{
    const parsed=JSON.parse(localStorage.getItem(HEALTH_STORAGE_KEY)||'null');
    const normalized=LIMIT_STATE.normalizeState(parsed);
    if(parsed&&parsed.version!==LIMIT_STATE.STATE_VERSION)saveHealthState(normalized);
    return normalized;
  }catch(e){return freshHealthState();}
}
function saveHealthState(state){
  try{localStorage.setItem(HEALTH_STORAGE_KEY,JSON.stringify(state));return true;}
  catch(e){return false;}
}
function eraseHealthState(){
  try{localStorage.removeItem(HEALTH_STORAGE_KEY);return localStorage.getItem(HEALTH_STORAGE_KEY)===null;}
  catch(e){return false;}
}
function localDay(){return new Date().toLocaleDateString('en-CA');}
function healthEntryDay(entry){
  const savedDay=String(entry?.day||'');
  if(/^\d{4}-\d{2}-\d{2}$/.test(savedDay))return savedDay;
  const date=new Date(entry?.ts||'');
  return Number.isNaN(date.getTime())?'Saved date unavailable':date.toLocaleDateString('en-CA');
}
function nextHealthId(state){const id=Math.max(1,Number(state.next_id)||1);state.next_id=id+1;return id;}
function addLocalFood(item){
  const state=healthState();
  state.food_log.unshift({id:nextHealthId(state),day:localDay(),ts:new Date().toISOString(),name:String(item.name||'Food').slice(0,200),verdict:String(item.verdict||'logged').slice(0,40),score:Number(item.score||0),k:num(item.k),p:num(item.p),na:num(item.na),fluid_ml:foodFluid(item),servings:Number(item.servings||1),nutrient_format:FOOD_NUTRIENT_FORMAT});
  state.food_log=state.food_log.slice(0,500);
  return saveHealthState(state);
}
function localToday(){
  const state=healthState(),day=localDay(),items=state.food_log.filter(x=>x.day===day);
  const totals={k:0,p:0,na:0,fluid:0},completeness={};
  for(const [key,field] of [['k','k'],['p','p'],['na','na'],['fluid','fluid_ml']]){
    let missing=0,legacy=0,known=0;
    for(const item of items){
      const value=num(item[field]);
      if(value===null)missing+=1;else {totals[key]+=value;known+=1;}
      if(item.nutrient_format!==FOOD_NUTRIENT_FORMAT)legacy+=1;
    }
    completeness[key]={missing,legacy,known,partial:missing>0||legacy>0};
  }
  const limits=LIMIT_STATE.hasClinicPlan(state)?{k:state.limits.k_limit,p:state.limits.p_limit,na:state.limits.na_limit,fluid:state.limits.fluid_limit_ml}:null;
  return {day,items,totals,limits,completeness};
}

function escapeHTML(s){return String(s??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));}
function byId(list,id){return (list||[]).find(x=>x.id===id);}
function nutrients(x){return `<div class="nutri"><span class="pill">K ${nutrientText(x.k)}</span><span class="pill">P ${nutrientText(x.p)}</span><span class="pill">Na ${nutrientText(x.na)}</span><span class="pill">Fluid ${nutrientText(foodFluid(x))} ml</span></div>`;}

function activateView(view,{updateHistory=false,focus=false}={}){
  const buttons=[...document.querySelectorAll('nav button[data-v]')];
  const button=buttons.find(item=>item.dataset.v===view);
  if(!button)return false;
  buttons.forEach(item=>{item.classList.toggle('on',item===button);item.setAttribute('aria-current',item===button?'page':'false');});
  document.querySelectorAll('.view').forEach(panel=>panel.classList.toggle('on',panel.id==='v-'+view));
  if(updateHistory&&location.hash!=='#'+view)history.pushState(null,'','#'+view);
  if(view==='today')loadToday();
  if(view==='journal')loadJournal();
  if(view==='business')loadBusiness();
  if(view==='shop')renderShop();
  if(view==='more'){loadSettings();loadRecipes();loadMigrationQueue();}
  if(focus){const heading=$('v-'+view).querySelector('h2');if(heading){heading.tabIndex=-1;heading.focus();}}
  return true;
}
function requestedView(){
  const value=location.hash.slice(1)||new URLSearchParams(location.search).get('tab')||location.pathname.replace(/^\/+/, '').split('/')[0];
  return value==='plans'?'business':value;
}
document.querySelectorAll('nav button[data-v]').forEach(button=>button.onclick=()=>activateView(button.dataset.v,{updateHistory:true,focus:true}));
window.addEventListener('popstate',()=>activateView(requestedView()||'screen'));
window.addEventListener('hashchange',()=>activateView(requestedView()||'screen'));
let presetsLoading=false;
async function loadPresets(){
  if(presetsLoading)return;
  presetsLoading=true;
  const status=$('presets_status'),retry=$('presets_retry');
  status.textContent='Loading the optional food library…';retry.hidden=true;retry.disabled=true;
  try{
    const data=await API('/api/presets');
    if(!data||!Array.isArray(data.foods)||!Array.isArray(data.categories)||!Array.isArray(data.limits))throw new Error('The food library response was incomplete.');
    PRESETS=data;
    renderPresetSelects();renderFoodLibrary();renderLimitPresets();
    status.textContent='Choose a food to load its example label. You can also enter your own label.';
  }catch(error){
    status.textContent='The food library is unavailable. You can still enter a label; screening needs a connection. '+error.message;
    retry.hidden=false;
  }finally{presetsLoading=false;retry.disabled=false;}
}
$('presets_retry').onclick=loadPresets;
function renderPresetSelects(){
  const opts=['<option value="">Choose a common food or risk pattern…</option>'].concat(PRESETS.foods.map(f=>`<option value="${f.id}">${escapeHTML(f.category)} — ${escapeHTML(f.name)}</option>`)).join('');
  $('s_preset').innerHTML=opts;
  $('t_preset').innerHTML='<option value="">Choose food/drink preset…</option>'+PRESETS.foods.map(f=>`<option value="${f.id}">${escapeHTML(f.name)} · K ${nutrientText(f.k)} P ${nutrientText(f.p)} Na ${nutrientText(f.na)}</option>`).join('');
  $('s_category').innerHTML='<option value="">All categories</option>'+PRESETS.categories.map(c=>`<option value="${escapeHTML(c)}">${escapeHTML(c)}</option>`).join('');
  renderCookbookControls();
}
function renderCookbookControls(){
  $('r_food').innerHTML='<option value="">All food presets and swaps</option>'+PRESETS.foods.map(f=>`<option value="${f.id}">${escapeHTML(f.category)} — ${escapeHTML(f.name)}</option>`).join('');
}
function renderFoodLibrary(){
  const q=($('s_filter').value||'').trim().toLowerCase();
  const cat=$('s_category').value||'';
  const filtered=PRESETS.foods.filter(f=>{
    const hay=[f.name,f.category,f.note,f.ingredients].join(' ').toLowerCase();
    return (!cat||f.category===cat)&&(!q||hay.includes(q));
  });
  $('s_count').textContent=`${filtered.length} of ${PRESETS.foods.length} presets`;
  const groups={};
  filtered.forEach(f=>(groups[f.category]=groups[f.category]||[]).push(f));
  $('s_quick').innerHTML=filtered.length?Object.entries(groups).map(([cat,foods])=>`<div class="lib-section"><div class="lib-title">${escapeHTML(cat)}</div>${foods.map(f=>`
    <button class="preset-card" data-screen-preset="${f.id}" type="button">
      <b>${escapeHTML(f.name)}</b><small>${escapeHTML(f.note)}</small>${nutrients(f)}
    </button>`).join('')}</div>`).join(''):'<div class="empty">No presets match that filter.</div>';
}
function renderLimitPresets(){
  $('c_presets').innerHTML=PRESETS.limits.map(p=>`<button class="mini-btn choice" data-limit-preset="${p.id}" type="button">
    <b>${escapeHTML(p.name)} — educational example</b><small>K ${p.k_limit} · P ${p.p_limit} · Na ${p.na_limit} · Fluid ${p.fluid_limit_ml}</small>
  </button>`).join('');
}
document.addEventListener('click',e=>{
  const sp=e.target.closest('[data-screen-preset]'); if(sp){fillScreenPreset(sp.dataset.screenPreset,true);}
  const lp=e.target.closest('[data-limit-preset]'); if(lp){fillLimitPreset(lp.dataset.limitPreset);}
  const recipe=e.target.closest('[data-log-recipe]'); if(recipe){logRecipe(recipe.dataset.logRecipe);}
  const viewRecipe=e.target.closest('[data-view-recipe]'); if(viewRecipe){document.querySelector('nav button[data-v="more"]').click();setTimeout(()=>document.getElementById('recipe-'+viewRecipe.dataset.viewRecipe)?.scrollIntoView({behavior:'smooth',block:'center'}),60);}
  const biz=e.target.closest('[data-business-action]'); if(biz){businessAction(biz.dataset.businessAction,biz.dataset.planId);}
  const bizSubmit=e.target.closest('[data-business-submit]'); if(bizSubmit){submitBusinessInquiry(bizSubmit.dataset.planId);}
});
$('s_preset').onchange=e=>{if(e.target.value)fillScreenPreset(e.target.value,false);};
$('t_preset').onchange=e=>{const f=byId(PRESETS.foods,e.target.value); if(f)fillTodayPreset(f);};
$('s_filter').oninput=renderFoodLibrary;
$('s_category').onchange=renderFoodLibrary;
$('r_filter').oninput=loadRecipes;
$('r_food').onchange=loadRecipes;
$('m_filter').oninput=loadMigrationQueue;

function fillScreenPreset(id,runNow){
  const f=byId(PRESETS.foods,id); if(!f)return;
  screenPresetId=id; $('s_preset').value=id;
  $('s_name').value=f.name; $('s_ing').value=f.ingredients||'';
  $('s_k').value=f.k??''; $('s_p').value=f.p??''; $('s_na').value=f.na??''; $('s_fl').value=f.fluid??'';
  if(runNow)doScreen();
}
function fillTodayPreset(f){
  $('t_name').value=f.name; $('t_k').value=f.k??''; $('t_p').value=f.p??''; $('t_na').value=f.na??''; $('t_fl').value=f.fluid??'';
}
function fillLimitPreset(id){
  const p=byId(PRESETS.limits,id); if(!p)return;
  $('c_k').value=p.k_limit; $('c_p').value=p.p_limit; $('c_na').value=p.na_limit; $('c_fl').value=p.fluid_limit_ml;
  $('c_clinic_confirm').checked=false;
  $('c_limit_status').textContent='Educational example loaded into the form. It is not saved or treated as your personal target.';
}

function recipeXrefHTML(refs, food, sc){
  let matchedRefs = refs || [];
  if((!matchedRefs || !matchedRefs.length) && (sc?.verdict==='avoid' || sc?.verdict==='caution')){
    const fn = (food?.name || '').toLowerCase();
    matchedRefs = (PRESETS.recipes || []).filter(r => {
      const rId = r.id;
      if (fn.includes('soup') || fn.includes('broth') || fn.includes('noodle')) return rId === 'moroccan_lemon_tagine' || rId === 'sage_chicken_apple_pan' || rId === 'japanese_ginger_haddock';
      if (fn.includes('nugget') || fn.includes('tender') || fn.includes('fry') || fn.includes('fried') || fn.includes('crisp')) return rId === 'crispy_cornstarch_tenders' || rId === 'smoky_red_pepper_sauce';
      if (fn.includes('turkey') || fn.includes('deli') || fn.includes('ham') || fn.includes('bacon')) return rId === 'parsley_turkey_patties' || rId === 'crispy_cornstarch_tenders';
      if (fn.includes('fish') || fn.includes('seafood') || fn.includes('tuna') || fn.includes('cod')) return rId === 'japanese_ginger_haddock' || rId === 'lemon_paprika_haddock' || rId === 'lemon_dill_cod_parchment';
      if (fn.includes('chicken') || fn.includes('poultry')) return rId === 'crispy_cornstarch_tenders' || rId === 'orange_rosemary_chicken' || rId === 'moroccan_lemon_tagine';
      if (fn.includes('taco') || fn.includes('beef') || fn.includes('burger')) return rId === 'stuffed_zucchini_boats' || rId === 'parsley_turkey_patties';
      if (fn.includes('chip') || fn.includes('sauce') || fn.includes('ketchup') || fn.includes('dip') || fn.includes('bbq')) return rId === 'smoky_red_pepper_sauce' || rId === 'crispy_cornstarch_tenders';
      return false;
    }).slice(0, 2);
  }
  if(!matchedRefs||!matchedRefs.length)return '';
  const hasInorgPhos = sc?.flags && sc.flags.some(f => f.kind === 'inorganic_phosphate' || (f.label && f.label.toLowerCase().includes('phosphate')));
  return `<div class="xref chef-swap-container">
    <div class="chef-swap-header">
      <h4>Chef Swap from MasterCook</h4>
      <span class="chef-swap-badge">Zero Added Phosphates</span>
    </div>
    ${hasInorgPhos ? '<div class="chef-callout"><strong>Culinary Note:</strong> Whole-food cuts seasoned with fresh herbs and lemon keep phosphate absorption organic (~40–60%) instead of artificial additives (90–100%).</div>' : ''}
    <div class="xref-list">${matchedRefs.map(r=>`
      <div class="xref-item chef-card">
        <div class="chef-card-meta"><b>${escapeHTML(r.name)}</b>${r.source_name?`<span class="source-tag">${escapeHTML(r.source_name)}</span>`:''}</div>
        <div class="mini">${escapeHTML(r.why || 'Renal-friendly whole food swap with crisp aromatics and balanced electrolytes.')}</div>${nutrients(r)}
        <div class="xref-actions"><button class="btn sec" data-view-recipe="${r.id}" type="button">Open recipe</button><button class="btn ghost" data-log-recipe="${r.id}" type="button">Log meal</button></div>
      </div>`).join('')}</div></div>`;
}
function verdictHTML(sc, food){
  let h=`<div class="verdict ${sc.verdict}"><div class="vhead"><span class="badge">${sc.verdict}</span><p class="vsum">${escapeHTML(sc.summary)}</p></div>`;
  if(sc.flags.length){h+='<ul class="flags">';for(const f of sc.flags){h+=`<li class="flag"><span class="dot ${f.severity}"></span><div><b>${escapeHTML(f.label)}</b><small>${escapeHTML(String(f.kind).replace(/_/g,' '))} · ${escapeHTML(f.detail)}</small></div></li>`;}h+='</ul>';}
  if(sc.swaps&&sc.swaps.length){h+='<div class="swaps"><h4>Smarter swaps</h4><ul>'+sc.swaps.map(s=>`<li>${escapeHTML(s)}</li>`).join('')+'</ul></div>';}
  h+=recipeXrefHTML(food?.presetId?PRESETS.xref[food.presetId]:[], food, sc);
  if(food&&[food.k,food.p,food.na,foodFluid(food)].some(value=>num(value)===null)){h+='<p class="mini">Missing nutrient or fluid amounts remain Unknown; they are not measured zero.</p>';}
  if(food){h+=`<button class="btn rs-u030" id="screen_add_today" type="button">Add to today</button>`;}
  if(sc.verdict==='avoid'||sc.verdict==='caution'){
    h+=`<div class="xref rs-u031"><h4>Need kidney-safe meals?</h4><p class="mini rs-u032">The CKD Kitchen Cookbook has renal-friendly recipes built around limits like these.</p><a class="btn sec rs-u033" href="#shop" data-nav-target="shop">Browse Renal Resources →</a></div>`;
  }
  h+=`<p class="disc">${escapeHTML(sc.disclaimer)}</p></div>`;
  return h;
}
async function addToToday(food){
  if(!addLocalFood({name:food.name,k:food.k,p:food.p,na:food.na,fluid_ml:foodFluid(food),servings:1,verdict:food.verdict,score:food.score})){$('s_result').insertAdjacentHTML('beforeend','<div class="card" role="status">This food could not be saved in this browser. The screening result remains on this page.</div>');return;}
  document.querySelector('nav button[data-v="today"]').click();todayStatus(foodLogMessage(food.name||'Food',food));
}

async function doScreen(){
  if(invalidNutrientFields(['s_k','s_p','s_na','s_fl'])){$('s_result').innerHTML='<div class="card" role="status">Enter a valid number for each amount, or leave it blank when unknown. Screening was not run and nothing was saved.</div>';return;}
  const b=$('s_go'),k=num($('s_k').value),p=num($('s_p').value),na=num($('s_na').value),fl=num($('s_fl').value);if(hasNegativeValue([k,p,na,fl])){$('s_result').innerHTML='<div class="card" role="status">Nutrition and fluid amounts cannot be negative. Screening was not run and nothing was saved.</div>';return;}b.disabled=true;b.textContent='Screening…';
  try{
    const sc=await POST('/api/screen',{food_name:$('s_name').value,ingredients:$('s_ing').value,potassium_mg:k,phosphorus_mg:p,sodium_mg:na});
    const preset=byId(PRESETS.foods,screenPresetId);
    const food={presetId:screenPresetId,name:$('s_name').value||'Food',k,p,na,fluid:fl,verdict:sc.verdict,score:sc.score,recipe_ids:preset?.recipe_ids||[]};
    $('s_result').innerHTML=verdictHTML(sc,food);
    const fn=$('s_name').value.trim();
    if(fn){$('s_result').innerHTML+=`<div class="rs-u009"><button class="btn sec" id="swap_go">Find renal-friendly swaps</button><div id="swap_out"></div></div>`;
      $('swap_go').onclick=()=>doSwaps(fn);}
    const addButton=$('screen_add_today');if(addButton)addButton.addEventListener('click',()=>addToToday(food));
    setTimeout(()=>$('s_result').scrollIntoView({behavior:'smooth',block:'start'}),20);
  }catch(e){$('s_result').innerHTML=`<div class="card" role="status"><b>Screening could not finish</b><p>${escapeHTML(e.message)}</p><p class="muted">Your label is still in the form. No screening result was produced. Use the button below the form to try again.</p></div>`;}
  b.disabled=false;b.textContent='Screen this food';
}
async function doSwaps(name){
  const b=$('swap_go');if(b){b.disabled=true;b.textContent='Finding…';}
  try{
    const d=await API('/api/swaps?name='+encodeURIComponent(name));
    if(d.error){$('swap_out').innerHTML=`<div class="card">${escapeHTML(d.error)}</div>`;}
    else{let h=`<div class="card"><b>${escapeHTML(d.note)}</b>`;
      (d.swaps||[]).forEach(s=>{h+=`<div class="row rs-u034"><span>${escapeHTML(s.name)}</span><span class="mono">K ${s.k} · P ${s.p} · Na ${s.na}</span></div>`;});
      if(!(d.swaps||[]).length&&!d.message_only)h+='<div class="rs-u035">No clearly-lower swap in this category.</div>';
      $('swap_out').innerHTML=h+'</div>';}
  }catch(e){$('swap_out').innerHTML='<div class="card">Swap lookup failed.</div>';}
  if(b){b.disabled=false;b.textContent='Find renal-friendly swaps';}
}
$('s_go').onclick=doScreen;
$('s_name').addEventListener('input',()=>{screenPresetId='';$('s_preset').value='';});

async function lookup(code){
  $('scan_status').textContent='Looking up '+code+'…';
  try{
    const r=await API('/api/lookup?barcode='+encodeURIComponent(code));
    $('scan_status').textContent=r.food.name+(r.food.ingredients?'':' — no ingredient list on file; try the Screen tab.');
    const food={...r.food,verdict:r.screen.verdict,score:r.screen.score};
    $('scan_result').innerHTML=verdictHTML(r.screen,food);
  }catch(e){$('scan_status').textContent=e.message;$('scan_result').innerHTML='';}
}
$('bc_go').onclick=()=>{const c=$('bc').value.trim();if(c)lookup(c);};
let stream=null,detector=null,scanning=false;
$('cam_btn').onclick=async()=>{
  if(!('BarcodeDetector'in window)){$('scan_status').textContent="Live camera scan is not supported on this browser. Type the barcode number instead.";return;}
  if(scanning){stopCam();return;}
  try{
    detector=detector||new BarcodeDetector({formats:['ean_13','ean_8','upc_a','upc_e']});
    stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}});
    $('cam').srcObject=stream;$('cam').hidden=false;await $('cam').play();
    $('cam_btn').textContent='Stop camera';scanning=true;tick();$('scan_status').textContent='Point at a barcode…';
  }catch(e){$('scan_status').textContent='Camera unavailable: '+e.message;}
};
async function tick(){if(!scanning)return;try{const codes=await detector.detect($('cam'));if(codes.length){const c=codes[0].rawValue;stopCam();$('bc').value=c;lookup(c);return;}}catch(e){}requestAnimationFrame(tick);}
function stopCam(){scanning=false;$('cam').hidden=true;$('cam_btn').textContent='Use camera to scan';if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}}

function meter(label,val,lim,unit,completeness={}){
  if(completeness.partial){
    const subtotal=completeness.legacy?'Recorded subtotal':'Known subtotal';
    const summary=completeness.known===0?'Unknown · no recorded amount':`${subtotal} (partial): ${fmt(val)} ${unit}`;
    const target=Number.isFinite(Number(lim))&&Number(lim)>0?`Care-team target: ${lim} ${unit}.`:'No care-team target saved.';
    const legacy=completeness.legacy?` Completeness unverified for ${completeness.legacy} legacy ${completeness.legacy===1?'entry':'entries'}; saved zeros may be true zero or previously unknown.`:'';
    return `<div class="meter"><div class="top"><span>${label}</span><b>${summary}</b></div><div class="mini">Incomplete total · ${completeness.missing} ${completeness.missing===1?'entry has':'entries have'} an Unknown amount.${legacy} ${target} A complete total cannot be determined from this log.</div></div>`;
  }
  if(!Number.isFinite(Number(lim))||Number(lim)<=0){
    return `<div class="meter"><div class="top"><span>${label}</span><b>${fmt(val)} ${unit}</b></div><progress class="budget-progress" max="100" value="0" aria-label="${label} total; no care-team target saved"></progress><div class="mini">No care-team target saved</div></div>`;
  }
  const pct=Math.min(100,Math.round(val/lim*100));
  const cls=val>=lim?'over':(val>=lim*.8?'warn':'');
  return `<div class="meter"><div class="top"><span>${label}</span><b>${fmt(val)} / ${lim} ${unit}</b></div><progress class="budget-progress ${cls}" max="100" value="${pct}" aria-label="${label} usage"></progress></div>`;
}
async function loadToday(){
  const d=localToday();$('t_day').textContent=d.day;
  $('t_meters').innerHTML=meter('Potassium',d.totals.k,d.limits?.k,'mg',d.completeness.k)+meter('Phosphorus',d.totals.p,d.limits?.p,'mg',d.completeness.p)+meter('Sodium',d.totals.na,d.limits?.na,'mg',d.completeness.na)+meter('Fluid',d.totals.fluid,d.limits?.fluid,'ml',d.completeness.fluid);
  $('t_items').innerHTML=d.items.length?d.items.map(it=>`<div class="logitem"><span class="badge ${escapeHTML(it.verdict)}">${escapeHTML(it.verdict)}</span><div class="n">${escapeHTML(it.name)}<div class="mini">K ${nutrientText(it.k)} · P ${nutrientText(it.p)} · Na ${nutrientText(it.na)} · Fluid ${nutrientText(it.fluid_ml)}${it.nutrient_format!==FOOD_NUTRIENT_FORMAT?'<br>Legacy entry · completeness unverified; saved zeros may be true zero or previously unknown.':''}</div></div><button class="del" data-del-item="${it.id}" type="button" aria-label="Delete ${escapeHTML(it.name)} from today">×</button></div>`).join(''):'<div class="empty">Nothing logged yet today.</div>';
  $('t_items').querySelectorAll('[data-del-item]').forEach(button=>button.addEventListener('click',()=>delItem(button.dataset.delItem)));
}
function todayStatus(message){const status=$('today_status');status.textContent=message;revealActionStatus(status);}
async function delItem(id){
  const state=healthState(),item=state.food_log.find(entry=>Number(entry.id)===Number(id));
  if(!item){todayStatus('Food log entry was not found.');return;}
  if(!window.confirm(`Delete ${item.name||'this food'} from today's browser-local log? This cannot be undone.`)){todayStatus('Food log deletion canceled.');return;}
  state.food_log=state.food_log.filter(entry=>Number(entry.id)!==Number(id));
  if(!saveHealthState(state)){todayStatus('Food log entry could not be deleted in this browser.');return;}
  loadToday();todayStatus(`${item.name||'Food'} deleted from today's browser-local log.`);
}
$('t_add').onclick=async()=>{
  let name=$('t_name').value.trim();if(!name){todayStatus('Enter a food or drink name before adding it.');return;}
  if(invalidNutrientFields(['t_k','t_p','t_na','t_fl'])){todayStatus('Enter a valid number for each amount, or leave it blank when unknown. Nothing was saved.');return;}
  let k=num($('t_k').value),p=num($('t_p').value),na=num($('t_na').value),fl=num($('t_fl').value);
  if(hasNegativeValue([k,p,na,fl])){todayStatus('Nutrient and fluid amounts cannot be negative. Nothing was saved.');return;}
  if(k===null&&p===null&&na===null&&fl===null){try{const wf=await API('/api/wholefood?name='+encodeURIComponent(name));name=String(wf.food?.name||name).trim().slice(0,200)||name;k=num(wf.food?.k);p=num(wf.food?.p);na=num(wf.food?.na);fl=num(wf.food?.fluid);if([k,p,na,fl].some(value=>value===null)||hasNegativeValue([k,p,na,fl]))throw new Error('The built-in food record is incomplete');$('t_name').value=name;}catch(error){const reason=String(error?.message||'lookup unavailable').replace(/[.\s]+$/,'');todayStatus(`Automatic lookup could not add this item: ${reason}. Nothing was saved.`);return;}}
  if(!addLocalFood({name,k,p,na,fluid_ml:fl,servings:1})){todayStatus('Food could not be saved in this browser.');return;}
  $('t_name').value=$('t_k').value=$('t_p').value=$('t_na').value=$('t_fl').value='';$('t_preset').value='';loadToday();
  todayStatus(foodLogMessage(name,{k,p,na,fluid_ml:fl}));
};
async function logRecipe(id){
  const r=byId(PRESETS.recipes,id); if(!r)return;
  if(!addLocalFood({name:r.name,k:r.k,p:r.p,na:r.na,fluid_ml:foodFluid(r),servings:1}))return;
  document.querySelector('nav button[data-v="today"]').click();
  todayStatus(foodLogMessage(r.name,r));
}

function revealActionStatus(status){requestAnimationFrame(()=>{status.scrollIntoView({block:'end'});window.scrollBy({top:70});});}
function journalStatus(message){const status=$('journal_status');status.textContent=message;revealActionStatus(status);}
$('j_save').onclick=async()=>{
  const entry={weight_kg:num($('j_w').value),bp_sys:num($('j_bps').value),bp_dia:num($('j_bpd').value),energy:num($('j_energy').value),swelling:num($('j_swell').value),notes:$('j_notes').value.trim().slice(0,2000)};
  if([entry.weight_kg,entry.bp_sys,entry.bp_dia,entry.energy,entry.swelling].every(value=>value===null)&&!entry.notes){journalStatus('Enter at least one check-in value or note. Nothing was saved.');return;}
  if(hasNegativeValue([entry.weight_kg,entry.bp_sys,entry.bp_dia])||(entry.energy!==null&&![1,2,3,4,5].includes(entry.energy))||(entry.swelling!==null&&![0,1,2,3].includes(entry.swelling))){journalStatus('Check-in numbers cannot be negative, and energy or swelling must use the listed options. Nothing was saved.');return;}
  const state=healthState();entry.id=nextHealthId(state);entry.day=localDay();entry.ts=new Date().toISOString();state.symptoms.unshift(entry);state.symptoms=state.symptoms.slice(0,30);
  if(!saveHealthState(state)){journalStatus('Check-in could not be saved in this browser. Your form was kept.');return;}
  ['j_w','j_bps','j_bpd','j_notes','j_energy','j_swell'].forEach(id=>$(id).value='');loadJournal();journalStatus('Check-in saved privately in this browser.');
};
$('l_save').onclick=async()=>{
  const entry={potassium:num($('l_k').value),phosphorus:num($('l_p').value),calcium:num($('l_ca').value),albumin:num($('l_alb').value),kt_v:num($('l_ktv').value),hemoglobin:num($('l_hgb').value)};
  if(Object.values(entry).every(value=>value===null)){journalStatus('Enter at least one lab value. Nothing was saved.');return;}
  if(hasNegativeValue(Object.values(entry))){journalStatus('Lab values cannot be negative. Nothing was saved.');return;}
  const state=healthState();entry.id=nextHealthId(state);entry.date=localDay();state.labs.unshift(entry);state.labs=state.labs.slice(0,30);
  if(!saveHealthState(state)){journalStatus('Lab note could not be saved in this browser. Your form was kept.');return;}
  ['l_k','l_p','l_ca','l_alb','l_ktv','l_hgb'].forEach(id=>$(id).value='');loadJournal();journalStatus('Lab note saved privately in this browser.');
};
function deleteJournalEntry(collection,id,label){
  const state=healthState(),records=state[collection];
  if(!Array.isArray(records)||!records.some(item=>Number(item.id)===Number(id))){journalStatus(`${label} was not found.`);return;}
  if(!window.confirm(`Delete this ${label.toLowerCase()} from this browser? This cannot be undone.`)){journalStatus(`${label} deletion canceled.`);return;}
  state[collection]=records.filter(item=>Number(item.id)!==Number(id));
  if(!saveHealthState(state)){journalStatus(`${label} could not be deleted in this browser.`);return;}
  loadJournal();journalStatus(`${label} deleted from this browser.`);
}
function hasJournalValue(value){return value!==null&&typeof value!=='undefined'&&value!=='';}
function labEntryParts(l){
  return [["K",l.potassium],["P",l.phosphorus],["Ca",l.calcium],["Albumin",l.albumin],["Kt/V",l.kt_v],["Hgb",l.hemoglobin]]
    .filter(([,value])=>hasJournalValue(value)).map(([label,value])=>`${label} ${value}`);
}
function checkinEntryParts(s){
  const hasSys=hasJournalValue(s.bp_sys),hasDia=hasJournalValue(s.bp_dia);
  const bp=hasSys&&hasDia?`BP ${s.bp_sys}/${s.bp_dia}`:hasSys?`BP sys ${s.bp_sys}`:hasDia?`BP dia ${s.bp_dia}`:'';
  return [hasJournalValue(s.weight_kg)?`weight ${s.weight_kg} kg`:'',bp,
    hasJournalValue(s.energy)?`energy ${s.energy}`:'',hasJournalValue(s.swelling)?`swelling ${s.swelling}`:'',s.notes].filter(Boolean);
}
async function loadJournal(){
  const state=healthState(),j={labs:state.labs,symptoms:state.symptoms};let h='';
  if(j.labs.length){h+='<div class="mini rs-u036">LABS</div>';h+=j.labs.map(l=>`<div class="logitem"><div class="n">${escapeHTML(l.date)}<div class="mini">${labEntryParts(l).map(escapeHTML).join(' · ')}</div></div><button class="del" data-del-lab="${l.id}" type="button" aria-label="Delete lab note from ${escapeHTML(l.date||'saved date')}">×</button></div>`).join('');}
  if(j.symptoms.length){h+='<div class="mini rs-u037">CHECK-INS</div>';h+=j.symptoms.map(s=>{const day=healthEntryDay(s);return `<div class="logitem"><div class="n">${escapeHTML(day)}<div class="mini">${checkinEntryParts(s).map(escapeHTML).join(' · ')}</div></div><button class="del" data-del-checkin="${s.id}" type="button" aria-label="Delete check-in from ${escapeHTML(day)}">×</button></div>`;}).join('');}
  $('j_list').innerHTML=h||'<div class="empty">No entries yet.</div>';
  $('j_list').querySelectorAll('[data-del-lab]').forEach(button=>button.addEventListener('click',()=>deleteJournalEntry('labs',button.dataset.delLab,'Lab note')));
  $('j_list').querySelectorAll('[data-del-checkin]').forEach(button=>button.addEventListener('click',()=>deleteJournalEntry('symptoms',button.dataset.delCheckin,'Check-in')));
}

async function loadSettings(){
  const state=healthState(),s=state.limits;
  $('c_k').value=s?.k_limit??'';$('c_p').value=s?.p_limit??'';$('c_na').value=s?.na_limit??'';$('c_fl').value=s?.fluid_limit_ml??'';
  $('c_source_note').value=state.limits_source_note||'';
  const clinic=LIMIT_STATE.hasClinicPlan(state);
  $('c_clinic_confirm').checked=clinic;
  $('c_limit_status').textContent=clinic?'Saved as user-confirmed care-team targets. RenalShield has not independently verified them.':
    state.limits_status===LIMIT_STATE.LIMIT_STATUS.LEGACY?'Older saved values were preserved but marked unverified. Confirm their source before RenalShield treats them as care-team targets.':'No personal targets are saved.';
  $('co_limits').disabled=!clinic;
  if(!clinic)$('co_limits').checked=false;
}
$('c_save').onclick=async()=>{
  const values={k_limit:num($('c_k').value),p_limit:num($('c_p').value),na_limit:num($('c_na').value),fluid_limit_ml:num($('c_fl').value)};
  const limits=LIMIT_STATE.cleanLimits(values);
  if(!limits){$('c_limit_status').textContent='Enter a positive number for all four targets. No values were saved.';return;}
  if(!$('c_clinic_confirm').checked){$('c_limit_status').textContent='Confirm that these targets came from your kidney or dialysis care team before saving. No values were saved.';return;}
  const state=healthState();state.limits=limits;state.limits_status=LIMIT_STATE.LIMIT_STATUS.CLINIC;
  state.limits_confirmed_by='user_attestation';state.limits_confirmed_at=new Date().toISOString();
  state.limits_source_note=String($('c_source_note').value||'').slice(0,200);state.selected_education_template=null;
  if(!saveHealthState(state)){$('c_limit_status').textContent='These targets could not be saved in this browser.';return;}
  $('c_save').textContent='Saved privately in this browser';setTimeout(()=>$('c_save').textContent='Save care-team targets',1600);
  loadSettings();loadToday();
};
for(const id of ['c_k','c_p','c_na','c_fl'])$(id).addEventListener('input',()=>{
  if($('c_clinic_confirm').checked){
    $('c_clinic_confirm').checked=false;
    $('c_limit_status').textContent='A target changed. Reconfirm that all four current values came from your kidney or dialysis care team before saving.';
  }
});

function privateDataStatus(message){const status=$('private_data_status');status.textContent=message;revealActionStatus(status);}
function exportPrivateHealthData(){
  const payload={format:PRIVATE_BACKUP_FORMAT,format_version:3,nutrient_format:FOOD_NUTRIENT_FORMAT,exported_at:new Date().toISOString(),source:'RenalShield browser-local health data',health_state:healthState()};
  const blob=new Blob([JSON.stringify(payload,null,2)+'\n'],{type:'application/json'});
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download=`renalshield-private-data-${localDay()}.json`;
  document.body.appendChild(link);link.click();link.remove();URL.revokeObjectURL(url);
  privateDataStatus('Private JSON backup downloaded. Protect it like other health information.');
}
function importedNutrient(value,label,strict=false){
  if(value===null||typeof value==='undefined')return null;
  if(!strict&&typeof value==='string'&&!value.trim())return null;
  if(strict?typeof value!=='number':typeof value!=='number'&&typeof value!=='string')throw new Error(`${label} is not a valid number.`);
  return importedNumber(value,label,{optional:true});
}
function importedNumber(value,label,{optional=false,min=0,max=10000000}={}){
  if(optional&&(value===null||value===''||typeof value==='undefined'))return null;
  const result=Number(value);
  if(!Number.isFinite(result)||result<min||result>max)throw new Error(`${label} is not a valid number.`);
  return result;
}
function importedText(value,maxLength){return String(value??'').slice(0,maxLength);}function importedRequiredText(value,label,maxLength){const text=String(value??'').trim().slice(0,maxLength);if(!text)throw new Error(`${label} is missing.`);return text;}function importedDay(value,label){const text=importedText(value,20).trim(),date=new Date(`${text}T00:00:00Z`);if(!/^\d{4}-\d{2}-\d{2}$/.test(text)||Number.isNaN(date.getTime())||date.toISOString().slice(0,10)!==text)throw new Error(`${label} is not a valid date.`);return text;}function importedTimestamp(value,label,{optional=false}={}){const text=importedText(value,40).trim();if(optional&&!text)return null;if(!/^\d{4}-\d{2}-\d{2}T/.test(text)||Number.isNaN(Date.parse(text)))throw new Error(`${label} is not a valid timestamp.`);return text;}function importedRecordDay(value,timestamp,label){const text=importedText(value,20).trim();if(text)return importedDay(text,label);const stamp=importedTimestamp(timestamp,`${label} timestamp`,{optional:true});if(!stamp)throw new Error(`${label} is missing.`);return new Date(stamp).toISOString().slice(0,10);}
function normalizePrivateBackup(payload){
  if(payload?.format&&payload.format!==PRIVATE_BACKUP_FORMAT)throw new Error('This file belongs to a different backup format.');
  if(payload?.format_version&&![1,2,3].includes(payload.format_version))throw new Error('This RenalShield backup version is not supported.');
  const source=payload&&typeof payload==='object'&&!Array.isArray(payload)?payload.health_state:null;
  if(!source||![1,2].includes(source.version))throw new Error('This is not a supported RenalShield private-data backup.');
  if(source.version===1&&(!source.limits||typeof source.limits!=='object'))throw new Error('The legacy backup is missing daily limits.');
  for(const key of ['food_log','symptoms','labs'])if(!Array.isArray(source[key]))throw new Error(`The backup is missing ${key}.`);
  if(source.food_log.length>500||source.symptoms.length>30||source.labs.length>30)throw new Error('The backup contains more records than RenalShield can safely restore.');
  let limits=null;
  if(source.limits){
    limits={};
    for(const key of LIMIT_STATE.LIMIT_KEYS)limits[key]=importedNumber(source.limits[key],key,{min:1,max:10000000});
  }
  const sourceRecords=[...source.food_log,...source.symptoms,...source.labs];
  const highestPreferredId=sourceRecords.reduce((highest,item)=>{
    if(!item||typeof item!=='object'||Array.isArray(item)||item.id===null||item.id===''||typeof item.id==='undefined')return highest;
    return Math.max(highest,Math.trunc(importedNumber(item.id,'record id',{min:1,max:Number.MAX_SAFE_INTEGER})));
  },0);
  const usedRecordIds=new Set();
  let fallbackRecordId=highestPreferredId<Number.MAX_SAFE_INTEGER?highestPreferredId+1:1;
  const advanceFallback=()=>{fallbackRecordId=fallbackRecordId>=Number.MAX_SAFE_INTEGER?1:fallbackRecordId+1;};
  const recordId=value=>{
    if(value!==null&&value!==''&&typeof value!=='undefined'){
      const preferred=Math.trunc(importedNumber(value,'record id',{min:1,max:Number.MAX_SAFE_INTEGER}));
      if(!usedRecordIds.has(preferred)){usedRecordIds.add(preferred);return preferred;}
    }
    while(usedRecordIds.has(fallbackRecordId))advanceFallback();
    const assigned=fallbackRecordId;usedRecordIds.add(assigned);advanceFallback();return assigned;
  };
  const food_log=source.food_log.map(item=>{
    if(!item||typeof item!=='object'||Array.isArray(item))throw new Error('The backup contains an invalid food entry.');
    const verdict=['avoid','caution','ok','logged'].includes(item.verdict)?item.verdict:'logged';
    return {id:recordId(item.id),day:importedRecordDay(item.day,item.ts,'food date'),ts:importedTimestamp(item.ts,'food timestamp',{optional:true})??'',name:importedRequiredText(item.name,'food name',200),verdict,score:importedNumber(item.score,'food score',{optional:true})??0,k:importedNutrient(item.k,'food potassium',payload.format_version===3),p:importedNutrient(item.p,'food phosphorus',payload.format_version===3),na:importedNutrient(item.na,'food sodium',payload.format_version===3),fluid_ml:importedNutrient(item.fluid_ml,'food fluid',payload.format_version===3),servings:importedNumber(item.servings,'food servings',{optional:true,min:0,max:1000})??1,...(payload.format_version===3&&source.version===2&&item.nutrient_format===FOOD_NUTRIENT_FORMAT?{nutrient_format:FOOD_NUTRIENT_FORMAT}:{})};
  });
  const symptoms=source.symptoms.map(item=>{
    if(!item||typeof item!=='object'||Array.isArray(item))throw new Error('The backup contains an invalid check-in entry.');
    return {id:recordId(item.id),day:importedRecordDay(item.day,item.ts,'check-in date'),ts:importedTimestamp(item.ts,'check-in timestamp',{optional:true})??'',weight_kg:importedNumber(item.weight_kg,'weight',{optional:true}),bp_sys:importedNumber(item.bp_sys,'systolic blood pressure',{optional:true}),bp_dia:importedNumber(item.bp_dia,'diastolic blood pressure',{optional:true}),energy:importedNumber(item.energy,'energy',{optional:true,min:1,max:5}),swelling:importedNumber(item.swelling,'swelling',{optional:true,min:0,max:3}),notes:importedText(item.notes,2000)};
  });
  const labs=source.labs.map(item=>{
    if(!item||typeof item!=='object'||Array.isArray(item))throw new Error('The backup contains an invalid lab entry.');
    return {id:recordId(item.id),date:importedDay(item.date,'lab date'),potassium:importedNumber(item.potassium,'lab potassium',{optional:true}),phosphorus:importedNumber(item.phosphorus,'lab phosphorus',{optional:true}),calcium:importedNumber(item.calcium,'lab calcium',{optional:true}),albumin:importedNumber(item.albumin,'lab albumin',{optional:true}),kt_v:importedNumber(item.kt_v,'Kt/V',{optional:true}),hemoglobin:importedNumber(item.hemoglobin,'hemoglobin',{optional:true})};
  });
  const maxId=[...food_log,...symptoms,...labs].reduce((highest,item)=>Math.max(highest,item.id),0);
  let nextId=maxId<Number.MAX_SAFE_INTEGER?maxId+1:1;while(usedRecordIds.has(nextId))nextId+=1;
  return LIMIT_STATE.normalizeState({version:source.version,next_id:nextId,limits,
    limits_status:source.limits_status,limits_confirmed_by:source.limits_confirmed_by,
    limits_confirmed_at:source.limits_confirmed_at,limits_source_note:importedText(source.limits_source_note,200),
    selected_education_template:source.selected_education_template,food_log,symptoms,labs});
}
function privateRecordSummary(state){
  const label=(count,singular)=>`${count} ${singular}${count===1?'':'s'}`;
  return `${label(state.food_log.length,'food log')}, ${label(state.symptoms.length,'check-in')}, and ${label(state.labs.length,'lab note')}`;
}
function privateBackupDate(payload){
  const date=new Date(payload?.exported_at||'');
  return Number.isNaN(date.getTime())?'Export date unavailable':`Exported ${date.toLocaleString()}`;
}
async function restorePrivateHealthData(file){
  try{
    if(!file) return;
    if(file.size>PRIVATE_BACKUP_MAX_BYTES)throw new Error('The backup is larger than the 2 MB safety limit.');
    const payload=JSON.parse(await file.text()),restored=normalizePrivateBackup(payload),current=healthState();
    const backupName=importedText(file.name||'Selected JSON file',120);
    const confirmed=window.confirm(`Restore this backup?\n\n${backupName}\n${privateBackupDate(payload)}\nSelected backup: ${privateRecordSummary(restored)}.\nCurrent browser: ${privateRecordSummary(current)}.\n\nThis replaces current health data in this browser and cannot be undone. VIP access is not affected.`);
    if(!confirmed){privateDataStatus('Restore canceled. Your browser-local health data was not changed.');return;}
    if(!saveHealthState(restored))throw new Error('This browser could not save the restored health data.');
    loadSettings();loadToday();loadJournal();
    privateDataStatus(`Private backup restored: ${privateRecordSummary(restored)}. VIP access was not changed.`);
  }catch(error){privateDataStatus(`Backup not restored: ${error.message}`);}
}
function erasePrivateHealthData(){
  const confirmed=window.confirm('Erase all RenalShield food logs, daily limits, check-ins, and lab notes from this browser? This cannot be undone. VIP access is not affected.');
  if(!confirmed){privateDataStatus('Erase canceled. Your browser-local health data was not changed.');return;}
  if(!eraseHealthState()){
    privateDataStatus("RenalShield could not verify that this browser's health data was erased. Your screen was left unchanged; check this browser's site data before relying on deletion.");
    return;
  }
  loadSettings();loadToday();loadJournal();
  privateDataStatus('Browser-local health data erased. VIP access was not changed.');
}
$('private_export').addEventListener('click',exportPrivateHealthData);
$('private_import').addEventListener('click',()=>$('private_import_file').click());
$('private_import_file').addEventListener('change',async event=>{await restorePrivateHealthData(event.target.files[0]);event.target.value='';});
$('private_erase').addEventListener('click',erasePrivateHealthData);

async function loadRecipes(){
  if(!PRESETS.recipes.length)await loadPresets();
  const params=new URLSearchParams();
  const q=($('r_filter').value||'').trim();
  const foodId=$('r_food').value||'';
  if(q)params.set('q',q);
  if(foodId)params.set('food_id',foodId);
  try{COOKBOOK=await API('/api/cookbook'+(params.toString()?`?${params.toString()}`:''));}
  catch(e){COOKBOOK={recipes:PRESETS.recipes,sources:PRESETS.cookbook_sources||[],summary:{recipe_count:PRESETS.recipes.length,total_recipes:PRESETS.recipes.length},xref_edges:[]};}
  renderCookbookPanel(COOKBOOK);
  const recipes=COOKBOOK.recipes||[];
  const summary=COOKBOOK.summary||{};
  $('r_count').textContent=`${recipes.length} of ${summary.total_recipes||PRESETS.recipes.length} cookbook items`;
  $('cookbook_hint').textContent=COOKBOOK.selected_food?`Showing swaps for ${COOKBOOK.selected_food.name}.`:`${summary.xref_edge_count||0} food-to-recipe XREF edges indexed.`;
  $('recipes').innerHTML=recipes.length?recipes.map(x=>{
    const tags=x.tags||[];
    const ingredients=x.ingredients||[];
    const sources=(x.sources||[]).map(s=>`<a class="pill good" href="${escapeHTML(s.href)}" target="_blank" rel="noopener">${escapeHTML(s.name)}</a>`).join('');
    return `<div class="card" id="recipe-${x.id}"><b>${escapeHTML(x.name)}</b><div class="rs-u038">${tags.map(t=>`<span class="pill">${escapeHTML(t)}</span>`).join('')}${sources}</div><div class="muted">${escapeHTML(x.why)}</div>${nutrients(x)}<div class="panel rs-u009"><b class="mini">Ingredients</b><div class="mini">${ingredients.map(escapeHTML).join(' · ')}</div></div><button class="btn sec" data-log-recipe="${x.id}" type="button">Log this meal</button></div>`;
  }).join(''):'<div class="card empty">No recipes match that search.</div>';
}
function renderCookbookPanel(data){
  const summary=data.summary||{};
  $('cookbook_status').innerHTML=[
    `<span class="pill good">${fmt(summary.recipe_count)} visible recipes</span>`,
    `<span class="pill">${fmt(summary.food_preset_count)} food presets</span>`,
    `<span class="pill">${fmt(summary.xref_edge_count)} XREF edges</span>`,
    `<span class="pill">${fmt(summary.source_count)} sources</span>`
  ].join('');
  const sources=data.sources||[];
  $('cookbook_sources').innerHTML=sources.map(s=>`<a class="source-link" href="${escapeHTML(s.href)}" target="_blank" rel="noopener"><b>${escapeHTML(s.name)}</b><small>${escapeHTML(s.kind)} · ${escapeHTML(s.note)}</small></a>`).join('');
}
async function loadMigrationQueue(){
  const params=new URLSearchParams();
  const q=($('m_filter').value||'').trim();
  if(q)params.set('q',q);
  params.set('limit','10');
  const candidateParams=new URLSearchParams();
  if(q)candidateParams.set('q',q);
  candidateParams.set('limit','6');
  try{[MIGRATION,IMPORTS]=await Promise.all([API('/api/cookbook/migration?'+params.toString()),API('/api/cookbook/import-candidates?'+candidateParams.toString())]);}
  catch(e){MIGRATION={items:[],summary:{},error:e.message};IMPORTS={items:[],summary:{},error:e.message};}
  renderMigrationQueue(MIGRATION);
  renderImportCandidates(IMPORTS);
}
function renderMigrationQueue(data){
  const summary=data.summary||{};
  $('migration_status').innerHTML=[
    `<span class="pill good">${fmt(summary.import_first)} import-first</span>`,
    `<span class="pill">${fmt(summary.parse_next)} parse-next</span>`,
    `<span class="pill">${fmt(summary.supporting_lists)} supporting lists</span>`,
    `<span class="pill">${fmt(summary.reference_or_hold)} reference/hold</span>`
  ].join('');
  const items=data.items||[];
  $('migration_items').innerHTML=items.length?items.map(item=>`<div class="migration-item">
    <b>${escapeHTML(item.title)}</b>
    <small>${escapeHTML(item.priority)} · ${escapeHTML(item.status)} · ${escapeHTML(item.kind)}</small>
    <div class="statline">
      <span class="pill">${fmt(item.recipe_signal_count)} recipe signals</span>
      <span class="pill">K ${fmt(item.term_counts?.potassium)}</span>
      <span class="pill">P ${fmt(item.term_counts?.phosphorus)}</span>
      <span class="pill">Na ${fmt(item.term_counts?.sodium)}</span>
    </div>
    <small>${escapeHTML(item.path)}</small>
  </div>`).join(''):`<div class="empty">${escapeHTML(data.error||'No source files match that filter.')}</div>`;
}
function renderImportCandidates(data){
  const summary=data.summary||{};
  $('candidate_status').innerHTML=[
    `<span class="pill good">${fmt(summary.candidate_count)} candidates</span>`,
    `<span class="pill">${fmt(summary.html_recipe_cards)} recipe cards</span>`,
    `<span class="pill">${fmt(summary.markdown_sections)} sections</span>`,
    `<span class="pill">${fmt(summary.sources_seen)} sources</span>`
  ].join('');
  const items=data.items||[];
  $('candidate_items').innerHTML=items.length?items.map(item=>`<div class="migration-item">
    <b>${escapeHTML(item.title)}</b>
    <small>${escapeHTML(item.kind)} · ${escapeHTML(item.status)} · ${escapeHTML(item.source_id)}</small>
    <div class="statline">
      ${item.k!==null&&item.k!==undefined?`<span class="pill">K ${fmt(item.k)}</span>`:''}
      ${item.p!==null&&item.p!==undefined?`<span class="pill">P ${fmt(item.p)}</span>`:''}
      ${item.na!==null&&item.na!==undefined?`<span class="pill">Na ${fmt(item.na)}</span>`:''}
      <span class="pill">${(item.ingredients||[]).length} ingredients</span>
    </div>
    <small>${escapeHTML(item.source_path)}#${escapeHTML(item.anchor)}</small>
  </div>`).join(''):`<div class="empty">${escapeHTML(data.error||'No structured candidates match that filter.')}</div>`;
}

// ---- Free Renal Resources (aligned with open free-first education catalog) ----
const SHOP_PRODUCTS=[
  {name:"The Whole Plate Builder",price:"Free",tag:"Combine foods & sides in quarter-serving steps to see total K, P, Na & fluid live",url:"/plate/",img:"/static/shop/bundle.png",best:true},
  {name:"RENALWISE Printable Bundle",price:"Free",tag:"Diet cards, trackers & fridge charts, ready to print via Gumroad",url:"https://andrewcog.gumroad.com/l/hfpzxt",img:"/static/shop/printable.png"},
  {name:"CKD Kitchen 200+ Recipe Archive",price:"Free",tag:"Renal-friendly recipes & flavor craft with low-sodium seasoning guides",url:"https://northstarprime.net/ckd-kitchen/",img:"/static/shop/cookbook.png"},
  {name:"Kidney & Dialysis Guides",price:"Free",tag:"Plain-language guides covering groceries, blood pressure, trials & assistance",url:"/guides",img:"/static/shop/newly.png"},
  {name:"Diabetes + Kidney Toolkit",price:"Free",tag:"Low-glucose & sick-day cautions, clinic questions, and browser-local pattern log",url:"/diabetes-kidney",img:"/static/shop/esrd.png"},
  {name:"Chairside Comfort Sanctuary",price:"Free",tag:"7-hour circadian audio session arc & paced breathing built for dialysis days",url:"/chairside",img:"/static/shop/partner.png"}
];
function renderShop(){
  $('shop_grid').innerHTML=SHOP_PRODUCTS.map(p=>`
    <div class="preset-card shop-card ${p.best?'best-value':''}">
      <div class="rs-u039">
        <img src="${p.img}" alt="${escapeHTML(p.name)}" loading="lazy" class="rs-u040" data-hide-on-error>
        ${p.best?'<span class="pill good rs-u041">New tool</span>':''}
      </div>
      <div class="rs-u042">
        <b class="rs-u043">${escapeHTML(p.name)}</b>
        <small class="rs-u044">${escapeHTML(p.tag)}</small>
        <div class="row rs-u045">
          <span class="rs-u046">${p.price}</span>
          <a class="btn sec rs-u047" href="${p.url}"${p.url.startsWith('http')?' target="_blank" rel="noopener"':''}>Open →</a>
        </div>
      </div>
    </div>`).join('');
  $('shop_grid').querySelectorAll('[data-hide-on-error]').forEach(image=>image.addEventListener('error',()=>image.hidden=true));
}

// ---- Renal Coach (grounded AI Q&A) ----
const COACH_EXAMPLES=[
  'Is a banana ok on dialysis? What could I eat instead?',
  'Is a crunchy taco or a bean burrito the better pick at Taco Bell?',
  'Are sour candies really ok on a renal diet?',
  'How do energy drinks fit my fluid limit on dialysis days?'
];
$('co_examples').innerHTML=COACH_EXAMPLES.map(q=>`<button class="mini-btn" data-coach-q="${escapeHTML(q)}" type="button">${escapeHTML(q)}</button>`).join('');
let coachMode='standard';
// mode toggle
$('co_mode').querySelectorAll('button').forEach(btn=>btn.onclick=()=>{
  coachMode=btn.dataset.mode;
  $('co_mode').querySelectorAll('button').forEach(x=>{x.classList.toggle('on',x===btn);x.setAttribute('aria-pressed',x===btn);});
});
// language picker (loaded from the glossary endpoint's language list)
(async()=>{try{const g=await API('/api/glossary');const langs=g.languages||{en:'English'};
  $('co_lang').innerHTML=Object.entries(langs).map(([c,n])=>`<option value="${c}">${escapeHTML(n)}</option>`).join('');
}catch(e){}})();
// wrap known glossary terms with hover tooltips (first hit per paragraph)
function withGlossary(escaped,gloss){
  (gloss||[]).forEach(g=>{
    const re=new RegExp('\\b('+g.term.replace(/[.*+?^${}()|[\\]\\\\]/g,'\\$&')+')\\b','i');
    escaped=escaped.replace(re,`<span class="gloss" title="${escapeHTML(g.definition)}" tabindex="0">$1</span>`);
  });
  return escaped;
}
function coachAnswerHTML(text,gloss){
  return String(text||'').split(/\n{2,}/).map(p=>escapeHTML(p.trim())).filter(Boolean)
    .map(p=>{let h=p.replace(/\*\*(.+?)\*\*/g,'<b>$1</b>').replace(/\n/g,'<br>');
      return '<p class="rs-u048">'+withGlossary(h,gloss)+'</p>';}).join('');
}
async function askCoach(){
  const q=$('co_q').value.trim(); if(!q)return;
  const b=$('co_go');b.disabled=true;b.textContent='Thinking…';
  $('co_out').innerHTML='<div class="card empty">The coach is reading your question…</div>';
  try{
    const useLimits=$('co_limits').checked;
    const state=healthState(),clinicPlan=LIMIT_STATE.hasClinicPlan(state);
    const r=await POST('/api/coach',{question:q,use_my_limits:useLimits&&clinicPlan,personal_limits:useLimits&&clinicPlan?state.limits:null,limits_provenance:useLimits&&clinicPlan?LIMIT_STATE.LIMIT_STATUS.CLINIC:'none',mode:coachMode,lang:$('co_lang').value||'en'});
    const showExtras=r.marketing_allowed!==false;
    const grounded=showExtras?(r.grounded_foods||[]).map(f=>`<span class="pill good">${escapeHTML(f)}</span>`).join(''):'';
    const recipes=showExtras?(r.recipes||[]).map(n=>`<span class="recipe-pick">${escapeHTML(n)}</span>`).join(''):'';
    const meta=showExtras?[r.model?`<span class="pill">${escapeHTML(r.model.split('/').pop())}</span>`:'',
      r.mode&&r.mode!=='standard'?`<span class="pill">${escapeHTML(r.mode)} mode</span>`:'',
      (r.pii_stripped||[]).length?`<span class="pill warn">personal details scrubbed</span>`:''].filter(Boolean).join(''):'';
    const provenance=showExtras&&r.clinical_status==='clinically_reviewed'&&Array.isArray(r.source_ids)&&r.source_ids.length
      ?`<details class="panel rs-u009"><summary><b>Reviewed sources</b></summary><div class="mini">Content version: ${escapeHTML(r.content_version||'unknown')}<br>Source IDs: ${r.source_ids.map(escapeHTML).join(' · ')}</div></details>`:'';
    const answerTitle=r.safety_route==='emergency'?'Urgent safety guidance':r.safety_route==='urgent_clinic'?'Contact your dialysis team':r.safety_route==='medication_boundary'?'Medication safety':r.safety_route==='lab_boundary'?'Lab-result safety':r.clinical_status==='review_required'?'Clinical review pending':r.safety_route==='safety_unavailable'?'Coach unavailable':"Coach's answer";
    const educationFooter=r.safety_route==='general_education'&&r.clinical_status!=='review_required'
      ?'<p class="disc">Educational only — not medical advice. Your potassium, phosphorus, sodium, and fluid limits are personal: confirm changes with your nephrologist or renal dietitian.</p>':'';
    $('co_out').innerHTML=`<div class="card" role="${r.urgency==='emergency'?'alert':'status'}"><h3>${escapeHTML(answerTitle)}</h3>${coachAnswerHTML(r.answer,r.glossary)}
      ${recipes?`<div class="statline rs-u015"><span class="mini rs-u049">From the cookbook:</span>${recipes}</div>`:''}
      ${grounded?`<div class="statline rs-u012"><span class="mini rs-u049">Grounded on:</span>${grounded}</div>`:''}
      ${meta?`<div class="statline rs-u050">${meta}</div>`:''}
      ${provenance}${educationFooter}
      ${showExtras?'<p class="mini rs-u010">Want a whole book of kidney-aware meal ideas? <a href="#shop" data-nav-target="shop" class="rs-u051">Browse Renal Resources →</a></p>':''}</div>`;
  }catch(e){$('co_out').innerHTML=`<div class="card"><b>The coach is unavailable</b><p>${escapeHTML(e.message||'Please try again later.')}</p><p class="muted">Your question is still in the form. Screening and the coach need an internet connection. Your existing browser-local notes remain available in Today and Journal.</p></div>`;}
  b.disabled=false;b.textContent='Ask the coach';
}
$('co_go').onclick=askCoach;
$('co_q').addEventListener('keydown',e=>{if(e.key==='Enter'&&(e.ctrlKey||e.metaKey))askCoach();});

// ---- VIP / family access ----
function vipState(){try{return JSON.parse(localStorage.getItem('rs_vip')||'null');}catch(e){return null;}}
function renderVip(){
  const v=vipState(), s=$('vip_status'); if(!s)return;
  const hint=$('vip_hint');
  if(v&&v.valid&&v.trialExpiry&&Date.now()>v.trialExpiry){   // 24h trial ran out
    localStorage.removeItem('rs_vip'); s.innerHTML=''; document.body.classList.remove('is-vip');
    if(hint){hint.hidden=false;hint.innerHTML='Your trial has ended. Your free tools are still available. <a href="#business" data-nav-target="business" class="rs-u051">Review access options</a>';}
    return;
  }
  if(v&&v.valid){
    const isTrial=v.tier==='trial'; let sub='';
    if(isTrial&&v.trialExpiry){const h=Math.max(0,Math.round((v.trialExpiry-Date.now())/3600000));sub=` <span class="mini rs-u052">trial · ~${h}h left</span>`;}
    else if(v.expires){sub=` <span class="mini rs-u052">through ${escapeHTML(v.expires)}</span>`;}
    s.innerHTML=`<div class="pill good rs-u053">★ ${isTrial?'TRIAL':'VIP'} · ${escapeHTML(v.label||'Member')}${sub}</div>`;
    if(hint)hint.hidden=true;
    document.body.classList.add('is-vip');
  }else{s.innerHTML='';document.body.classList.remove('is-vip');}
}
async function redeemVip(){
  const code=($('vip_code').value||'').trim(); if(!code)return;
  const b=$('vip_go');b.disabled=true;b.textContent='…';
  try{
    const r=await POST('/api/vip/redeem',{code});
    if(r.trial_hours){r.trialExpiry=Date.now()+r.trial_hours*3600*1000;}
    localStorage.setItem('rs_vip',JSON.stringify(r));
    const kind=r.tier==='trial'?`${r.trial_hours}-hour trial`:'Premium';
    $('vip_msg').innerHTML=`<span class="rs-u054">Welcome, ${escapeHTML(r.label||'VIP')}! ${kind} unlocked.</span>`;
    renderVip();
  }catch(e){$('vip_msg').innerHTML=`<span class="rs-u055">${escapeHTML(e.message||'That code did not work.')}</span>`;}
  b.disabled=false;b.textContent='Redeem';
}
if($('vip_go')){$('vip_go').onclick=redeemVip;$('vip_code').addEventListener('keydown',e=>{if(e.key==='Enter')redeemVip();});renderVip();}

function businessPlanActionHTML(plan){
  if(plan.payment==='stripe_subscription')return '<a class="btn sec rs-u029" href="/pricing">See subscription availability</a>';
  if(plan.payment==='manual_invoice')return `<button class="btn sec" data-business-action="inquiry" data-plan-id="${escapeHTML(plan.id)}" type="button">Ask about ${escapeHTML(plan.name)}</button>`;
  return '<a class="btn ghost rs-u029" href="#screen" data-nav-target="screen">Open the free screener</a>';
}

function businessInquiryFormHTML(payload){
  if(payload.mode!=='renalshield-license-inquiry-v1'||!payload.allowed)return '';
  return `<div class="panel rs-u009">
    <b class="mini">Manual inquiry intake</b>
    <div class="row rs-u010">
      <div><label for="biz_contact_name">Your name</label><input id="biz_contact_name" autocomplete="name"></div>
      <div><label for="biz_contact_email">Email</label><input id="biz_contact_email" autocomplete="email" inputmode="email"></div>
    </div>
    <div class="row rs-u015">
      <div><label for="biz_org">Organization</label><input id="biz_org" autocomplete="organization"></div>
      <div><label for="biz_role">Role</label><input id="biz_role" placeholder="dietitian, clinic admin, researcher"></div>
    </div>
    <label for="biz_use">Intended use</label><select id="biz_use">
      <option value="">Choose...</option>
      <option>Renal dietitian education workflow</option>
      <option>Clinic or organization pilot</option>
      <option>Research or nonprofit partnership</option>
      <option>API or dataset evaluation</option>
      <option>Commercial partner discussion</option>
    </select>
    <div class="row rs-u015">
      <div><label for="biz_seats">Approx. seats</label><input id="biz_seats" type="number" min="1" placeholder="optional"></div>
      <div><label for="biz_timeline">Timeline</label><input id="biz_timeline" placeholder="optional"></div>
    </div>
    <div class="row rs-u010">
      <label class="mini rs-u056"><input id="biz_data_involved" type="checkbox" class="rs-u057"> Patient/client data may be involved later</label>
      <label class="mini rs-u056"><input id="biz_security_review" type="checkbox" class="rs-u057"> Security/privacy review needed</label>
    </div>
    <label for="biz_notes">Non-sensitive notes</label><textarea id="biz_notes" placeholder="Keep this high-level. Do not include patient names, lab values, MRNs, insurance IDs, or medical records."></textarea>
    <label class="mini rs-u058"><input id="biz_no_phi" type="checkbox" class="rs-u057"> I confirm this inquiry does not include protected health information or patient identifiers.</label>
    <button class="btn" data-business-submit="1" data-plan-id="${escapeHTML(payload.plan_id)}" type="button">Submit manual inquiry</button>
  </div>`;
}

function renderBusinessAction(payload){
  const box=$('business_action_result');box.hidden=false;
  const inquiry=payload.mode==='renalshield-license-inquiry-v1';
  box.innerHTML=`<h3 class="plan-title">${escapeHTML(payload.plan_name||'Professional inquiry')}</h3>
    <p class="muted">${inquiry&&payload.allowed?'Tell us about the educational workflow you need. An inquiry does not purchase or activate a license.':'This inquiry is unavailable right now. Please use the contact page for a non-sensitive site question.'}</p>
    ${inquiry&&payload.allowed?businessInquiryFormHTML(payload):'<a href="/contact">Contact RenalShield</a>'}`;
}
async function businessAction(action,planId){
  if(action==='free'){activateView('screen',{updateHistory:true,focus:true});return;}
  if(action!=='inquiry')return;
  const box=$('business_action_result');box.hidden=false;
  box.innerHTML='<p role="status">Opening the inquiry form…</p>';
  try{renderBusinessAction(await API('/api/license-inquiry/'+encodeURIComponent(planId)));}
  catch(_){box.innerHTML='<p role="status">The inquiry form could not load. Try the inquiry button again, or <a href="/contact">open the contact page</a>. Do not send patient information.</p>';}
}

let businessSubmitting=false;
async function submitBusinessInquiry(planId){
  if(businessSubmitting)return;
  businessSubmitting=true;
  const submit=document.querySelector('[data-business-submit]');
  if(submit)submit.disabled=true;
  const box=$('business_action_result');
  const payload={
    contact_name:$('biz_contact_name')?.value||'',
    contact_email:$('biz_contact_email')?.value||'',
    organization:$('biz_org')?.value||'',
    role:$('biz_role')?.value||'',
    intended_use:$('biz_use')?.value||'',
    seats:num($('biz_seats')?.value),
    data_involved:!!$('biz_data_involved')?.checked,
    security_review_needed:!!$('biz_security_review')?.checked,
    timeline:$('biz_timeline')?.value||'',
    notes:$('biz_notes')?.value||'',
    attest_no_phi:!!$('biz_no_phi')?.checked
  };
  try{
    const r=await API('/api/license-inquiry/'+encodeURIComponent(planId),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const mailBlock=r.mailto?`<div class="row rs-u010"><a class="btn rs-u029" href="${escapeHTML(r.mailto)}">Open Email Draft →</a></div><pre class="panel mini" style="white-space:pre-wrap;margin-top:8px">${escapeHTML(r.summary||'')}</pre>`:'';
    box.innerHTML=`<b>${r.static_handoff?'Non-PHI inquiry brief ready':'Inquiry stored for manual review'}</b><p class="muted">${escapeHTML(r.message)}</p><div class="statline"><span class="pill good">ready</span><span class="pill">id ${fmt(r.inquiry?.id)}</span><span class="pill">${escapeHTML(r.inquiry?.plan_name||planId)}</span></div>${mailBlock}`;
  }catch(e){
    let status=$('inquiry_status');
    if(!status){box.insertAdjacentHTML('afterbegin','<div class="panel rs-u060" id="inquiry_status" role="status"></div>');status=$('inquiry_status');}
    status.textContent='We could not confirm submission. Your form is still here. '+e.message+' If the connection failed, check with us before submitting again to avoid a duplicate.';
  }finally{businessSubmitting=false;if(submit)submit.disabled=false;}
}

let businessLoading=false;
async function loadBusiness(){
  if(businessLoading)return;
  businessLoading=true;
  const summary=$('business_summary'),retry=$('business_retry');
  summary.textContent='Checking subscription availability…';retry.hidden=true;retry.disabled=true;
  try{
    const [business,availability]=await Promise.all([API('/api/business'),API('/api/launch-gates')]);
    if(!Array.isArray(business?.plans)||typeof availability?.paid_checkout_enabled!=='boolean')throw new Error('Incomplete availability');
    BUSINESS=business;PREFLIGHT=availability;
    summary.textContent=availability.paid_checkout_enabled?'Consumer Plus checkout is available on the pricing page. Review the plan and terms before subscribing.':'Consumer Plus is not available to purchase right now. The free tools remain available.';
    $('business_plans').innerHTML=business.plans.filter(plan=>plan.payment==='manual_invoice').map(businessPlanActionHTML).join('');
  }catch(_){
    summary.textContent='Subscription availability could not be checked. No purchase has been started. You can use the free tools or check again.';
    retry.hidden=false;
  }finally{businessLoading=false;retry.disabled=false;}
}
$('business_retry').onclick=loadBusiness;
function boot(){
  // Route before any network work: a delayed optional library cannot trap a deep link.
  activateView(requestedView()||'screen');
  loadSettings();loadToday();
  loadPresets();
}

$('screen_food_link').addEventListener('click',()=>setTimeout(()=>$('s_name').focus(),0));
document.addEventListener('click',event=>{
  const bizBtn=event.target.closest('[data-business-action]');
  if(bizBtn){event.preventDefault();businessAction(bizBtn.dataset.businessAction,bizBtn.dataset.planId);return;}
  const bizSubmit=event.target.closest('[data-business-submit]');
  if(bizSubmit){event.preventDefault();submitBusinessInquiry(bizSubmit.dataset.planId);return;}
  const link=event.target.closest('[data-nav-target]');
  if(!link)return;
  const button=document.querySelector(`nav button[data-v="${link.dataset.navTarget}"]`);
  if(button){event.preventDefault();button.click();}
});
boot();
