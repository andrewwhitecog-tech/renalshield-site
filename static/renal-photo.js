(() => {
  'use strict';
  const el = id => document.getElementById(id);
  let photo = '', revision = 0, busy = false, capabilities = null, previous = null, currentMode = 'meal', analysisController = null, reviewController = null;
  const fields = ['ingredients','servings','sodium','potassium','phosphorus'];
  const mode = () => document.querySelector('input[name=mode]:checked').value;
  const help = {meal:['Your meal, in focus.','Photograph your plate from above. Add sauces, drinks and portions when you review it.'],shopping:['Turn the package around.','Fill the photo with the ingredients label. Keep it flat, well lit and readable.'],cooking:['Start with what goes in.','Photograph your ingredients. Check each package separately using Shopping mode; include seasonings and sauces.']};
  function availability() { const notice = capabilities?.processing_notices?.[mode()]; if(notice)el('processing-notice').textContent=notice.text; const enabled = capabilities && (mode()==='shopping' ? capabilities.label_ocr : capabilities.meal_recognition_configured); el('availability').textContent = enabled ? 'Reader available. Review all extracted text before using it.' : 'Automatic reading is unavailable for this mode. You can still review your photo and enter the details below.'; el('analyze').disabled = busy || !photo || !el('consent').checked || !enabled; }
  function invalidate() { revision++; analysisController?.abort();reviewController?.abort();analysisController=null;reviewController=null;busy=false;el('review').disabled=false;el('confirmed').checked=false;el('result').replaceChildren();availability(); }
  function resetDetails() { el('ingredients').value=''; ['sodium','potassium','phosphorus'].forEach(id=>el(id).value=''); el('servings').value='1'; }
  function resetPhoto() { photo=''; el('preview').removeAttribute('src'); el('preview').hidden=true; el('empty').hidden=false; el('clear').hidden=true; el('consent').checked=false; }
  function remember() { previous={mode:currentMode,photo,values:Object.fromEntries(fields.map(id=>[id,el(id).value]))};el('undo-notice').hidden=false; }
  function heading() { currentMode=mode();el('capture-title').textContent=help[currentMode][0];el('mode-help').textContent=help[currentMode][1]; }
  function switchMode() { remember();invalidate();resetPhoto();resetDetails();el('camera').value='';el('upload').value='';heading();el('status').textContent='Mode changed. Undo can restore your previous photo and details.';availability(); }
  for (const input of document.querySelectorAll('input[name=mode]')) input.addEventListener('change', switchMode);
  const requested = new URLSearchParams(location.search).get('mode');
  if (Object.hasOwn(help,requested)) document.querySelector(`input[value="${requested}"]`).checked=true;
  heading();availability();
  el('undo').addEventListener('click',()=>{
    if(!previous)return;const restored=previous;previous=null;invalidate();resetPhoto();
    document.querySelector(`input[name=mode][value="${restored.mode}"]`).checked=true;heading();
    photo=restored.photo;if(photo){el('preview').src=photo;el('preview').hidden=false;el('empty').hidden=true;el('clear').hidden=false;}
    fields.forEach(id=>el(id).value=restored.values[id]);el('camera').value='';el('upload').value='';el('undo-notice').hidden=true;
    el('status').textContent='Previous photo and details restored. Check the details and confirm again before using them.';availability();
  });
  el('forget').addEventListener('click',()=>{previous=null;el('undo-notice').hidden=true;});
  async function api(path, body, controller) { const timer=setTimeout(()=>controller.abort(),95000);try{const response=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});const data=await response.json();if(!response.ok)throw new Error(typeof data.detail==='string'?data.detail:(data.error||'Check your entries and try again.'));return data;}finally{clearTimeout(timer);} }
  async function select(file) {
    if(!file)return;
    if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>25*1024*1024){el('status').textContent='Choose a JPEG, PNG or WebP photo under 25 MB. Export HEIC as JPEG.';return;}
    invalidate();const captured=revision;
    try { const bitmap=await createImageBitmap(file); const canvas=document.createElement('canvas');const scale=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));canvas.width=Math.round(bitmap.width*scale);canvas.height=Math.round(bitmap.height*scale);canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();const resized=canvas.toDataURL('image/jpeg',.88);if(captured!==revision)return;remember();invalidate();resetPhoto();resetDetails();photo=resized;el('preview').src=photo;el('preview').hidden=false;el('empty').hidden=true;el('clear').hidden=false;el('status').textContent='Photo ready. Check the processing notice, then read it.';availability(); }catch{if(captured===revision)el('status').textContent='This photo could not be opened. Your previous photo and details are unchanged.';}
  }
  ['camera','upload'].forEach(id=>el(id).addEventListener('change',event=>select(event.target.files[0])));
  el('clear').addEventListener('click',()=>{remember();invalidate();resetPhoto();resetDetails();el('camera').value='';el('upload').value='';el('status').textContent='Photo removed. Undo can restore it; discard the undo copy to forget it now.';availability();});
  el('consent').addEventListener('change',availability);
  ['ingredients','servings','sodium','potassium','phosphorus'].forEach(id=>el(id).addEventListener('input',invalidate));
  el('analyze').addEventListener('click',async()=>{
    if(!photo||!el('consent').checked||busy)return;
    // New suggestions supersede the checked details, even for the same photo.
    reviewController?.abort();reviewController=null;el('review').disabled=true;el('confirmed').checked=false;el('result').replaceChildren();
    const captured=revision,currentMode=mode(),controller=new AbortController();analysisController=controller;busy=true;availability();el('status').textContent='Reading… this can take up to 90 seconds.';
    try{const result=await api('/api/photo/analyze',{mode:currentMode,image:photo,consent:true,processing_notice:capabilities?.processing_notices?.[currentMode]?.id||''},controller);if(captured!==revision)return;el('ingredients').value=result.text;el('confirmed').checked=false;el('status').textContent=result.text?'Suggestions ready. Correct the details before checking ingredients.':'Nothing clearly recognized. Retake the photo or enter the details.';}catch(error){if(captured===revision)el('status').textContent=error.name==='AbortError'?'Reading timed out. Try again or enter the details.':error.message;}finally{if(analysisController===controller){analysisController=null;busy=false;el('review').disabled=false;availability();}}
  });
  function paragraph(parent,text,tag='p'){const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;}
  el('review').addEventListener('click',async()=>{
    if(busy)return;
    const root=el('result');root.replaceChildren();if(!el('confirmed').checked){paragraph(root,'Check the confirmation box after reviewing the details.');return;}
    const data={mode:mode(),ingredients:el('ingredients').value.trim(),confirmed:true,servings:Number(el('servings').value)};
    for(const name of ['sodium','potassium','phosphorus']){const value=el(name).value.trim();data[name+'_mg']=value===''?null:Number(value);}
    if(!data.ingredients||!Number.isFinite(data.servings)||data.servings<=0||data.servings>100||Object.entries(data).some(([key,value])=>key.endsWith('_mg')&&value!==null&&(!Number.isFinite(value)||value<0||value>100000))){paragraph(root,'Enter foods or ingredients and valid, non-negative label amounts. Servings must be greater than zero and at most 100.');return;}
    const captured=revision,controller=new AbortController();reviewController=controller;el('review').disabled=true;
    try{const result=await api('/api/photo/review',data,controller);if(captured!==revision||reviewController!==controller)return;paragraph(root,'Your checked details','h3');paragraph(root,result.summary);if(result.ingredient_flags&&result.ingredient_flags.length){const list=document.createElement('ul');result.ingredient_flags.forEach(flag=>paragraph(list,flag.label,'li'));root.append(list);}const totals=document.createElement('div');totals.className='totals';for(const name of ['sodium','potassium','phosphorus']){const row=document.createElement('div');paragraph(row,name[0].toUpperCase()+name.slice(1),'span');paragraph(row,result.totals[name+'_mg']===null?'Unknown':result.totals[name+'_mg']+' mg','strong');totals.append(row);}root.append(totals);paragraph(root,'For '+result.servings+' serving(s), using only numbers you entered.');if(Array.isArray(result.chef_swaps)&&result.chef_swaps.length){const box=document.createElement('div');box.className='chef-swap-box';const head=document.createElement('div');head.className='chef-swap-head';paragraph(head,'Chef Swap from MasterCook','strong');paragraph(head,'Zero Added Phosphates','span');box.append(head);result.chef_swaps.forEach(s=>{const card=document.createElement('div');card.className='chef-swap-card';paragraph(card,s.name,'strong');if(s.why)paragraph(card,s.why,'div');paragraph(card,`K ${s.k} mg · P ${s.p} mg · Na ${s.na} mg`,'div');box.append(card);});const more=document.createElement('div');more.className='chef-swap-more';const link=document.createElement('a');link.href='https://northstarprime.net/ckd-kitchen/';link.target='_blank';link.rel='noopener';link.textContent='Browse 200+ MasterCook recipes →';more.append(link);box.append(more);root.append(box);}paragraph(root,result.next_step);paragraph(root,result.disclaimer);}
    catch(error){if(captured===revision&&reviewController===controller)paragraph(root,error.name==='AbortError'?'The request timed out. Try again.':error.message);}finally{if(reviewController===controller){reviewController=null;el('review').disabled=false;}}
  });
  fetch('/api/photo/capabilities').then(r=>{if(!r.ok)throw new Error();return r.json();}).then(data=>{capabilities=data;availability();}).catch(()=>{el('availability').textContent='Could not reach the photo reader. Manual review remains available.';});
})();
