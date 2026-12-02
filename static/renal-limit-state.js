(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.RenalLimitState=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';

  const STATE_VERSION=2;
  const LIMIT_KEYS=['k_limit','p_limit','na_limit','fluid_limit_ml'];
  const LIMIT_STATUS={UNSET:'unset',LEGACY:'legacy_unverified',CLINIC:'user_entered_clinic_plan'};

  function cleanLimits(value){
    if(!value||typeof value!=='object'||Array.isArray(value))return null;
    const limits={};
    for(const key of LIMIT_KEYS){
      const number=Number(value[key]);
      if(!Number.isFinite(number)||number<=0)return null;
      limits[key]=number;
    }
    return limits;
  }

  function freshState(){
    return {version:STATE_VERSION,next_id:1,limits:null,limits_status:LIMIT_STATUS.UNSET,
      limits_confirmed_by:null,limits_confirmed_at:null,limits_source_note:'',
      selected_education_template:null,food_log:[],symptoms:[],labs:[]};
  }

  function normalizeState(source){
    const state=freshState();
    if(!source||typeof source!=='object'||Array.isArray(source))return state;
    state.next_id=Math.max(1,Math.trunc(Number(source.next_id)||1));
    for(const key of ['food_log','symptoms','labs'])state[key]=Array.isArray(source[key])?source[key]:[];

    const limits=cleanLimits(source.limits);
    if(limits){
      state.limits=limits;
      const isAttested=source.version===STATE_VERSION&&
        source.limits_status===LIMIT_STATUS.CLINIC&&
        source.limits_confirmed_by==='user_attestation';
      if(isAttested){
        state.limits_status=LIMIT_STATUS.CLINIC;
        state.limits_confirmed_by='user_attestation';
        state.limits_confirmed_at=String(source.limits_confirmed_at||'').slice(0,40)||null;
        state.limits_source_note=String(source.limits_source_note||'').slice(0,200);
      }else{
        state.limits_status=LIMIT_STATUS.LEGACY;
      }
    }
    state.selected_education_template=typeof source.selected_education_template==='string'
      ?source.selected_education_template.slice(0,80):null;
    return state;
  }

  function hasClinicPlan(state){
    return Boolean(state&&state.limits_status===LIMIT_STATUS.CLINIC&&
      state.limits_confirmed_by==='user_attestation'&&cleanLimits(state.limits));
  }

  return {STATE_VERSION,LIMIT_KEYS,LIMIT_STATUS,cleanLimits,freshState,normalizeState,hasClinicPlan};
});
