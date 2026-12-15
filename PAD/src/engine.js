/* Deterministic request planner. No DWR, UI selectors, tokens or customer defaults. */
(function(root){'use strict';
const VERSION='1.0.1';
const list=x=>Array.isArray(x)?x:x&&Array.isArray(x.results)?x.results:[];
const key=s=>String(s).normalize('NFKC').trim().toLowerCase();
const same=(a,b)=>JSON.stringify([...new Set(a)].sort())===JSON.stringify([...new Set(b)].sort());
const lit=s=>"'"+String(s).replace(/'/g,"''")+"'";
const meta=n=>({uri:n});
function payload(name,ids){return {__metadata:meta('DynamicGroup'),groupName:name,groupType:'permission',dgIncludePools:[{__metadata:meta('DGPeoplePool'),filters:[{__metadata:meta('DGFilter'),field:{__metadata:meta('DGField'),name:'user'},expressions:ids.map(id=>({__metadata:meta('DGExpression'),operator:{__metadata:meta('DGFieldOperator'),token:'eq'},values:[{__metadata:meta('DGFieldValue'),fieldValue:id}]}))}]}],dgExcludePools:[]};}
function fullList(x){
 if(!x||typeof x!=='object'||Object.prototype.hasOwnProperty.call(x,'__next')||Object.prototype.hasOwnProperty.call(x,'__deferred'))throw Error('INCOMPLETE_DEFINITION_COLLECTION');
 if(Array.isArray(x))return x;
 if(Array.isArray(x.results)&&Object.keys(x).every(k=>k==='results'||k==='__metadata'))return x.results;
 throw Error('INCOMPLETE_DEFINITION_COLLECTION');
}
function assertExpandedTree(x){if(x&&typeof x==='object'){if(Object.prototype.hasOwnProperty.call(x,'__next')||Object.prototype.hasOwnProperty.call(x,'__deferred'))throw Error('INCOMPLETE_DEFINITION_COLLECTION');for(const value of Object.values(x))assertExpandedTree(value);}}
function userPoolIds(pools){
 assertExpandedTree(pools);
 const inc=fullList(pools);if(inc.length!==1)throw Error('POOL_MISMATCH');
 const fs=fullList(inc[0]?.filters);if(fs.length!==1||fs[0]?.field?.name!=='user')throw Error('USER_CATEGORY_MISMATCH');
 const ids=[];const es=fullList(fs[0].expressions);if(!es.length)throw Error('EMPTY_DEFINITION');
 for(const e of es){if(e?.operator?.token!=='eq')throw Error('OPERATOR_MISMATCH');const vs=fullList(e.values);if(vs.length!==1||typeof vs[0]?.fieldValue!=='string'||!vs[0].fieldValue||vs[0].externalCode)throw Error('VALUE_SHAPE_MISMATCH');ids.push(vs[0].fieldValue);}
 if(ids.length!==new Set(ids).size)throw Error('DEFINITION_DUPLICATE_MEMBERS');return ids;
}
function groupKind(g){if(!g||typeof g.groupName!=='string'||g.groupType!=='permission'||g.staticGroup!==false||g.userType!==null)throw Error('DEFINITION_KIND_MISMATCH');}
function noExclusions(g,allowOmission){
 if(!Object.prototype.hasOwnProperty.call(g,'dgExcludePools')){if(!allowOmission)throw Error('EXCLUSION_OMISSION_UNQUALIFIED');return;}
 if(fullList(g.dgExcludePools).length)throw Error('EXCLUSIONS_UNSUPPORTED');
}
function definition(g,expected,allowOmission=false){
 groupKind(g);if(g.groupName!==expected.groupName)throw Error('DEFINITION_KIND_MISMATCH');
 noExclusions(g,allowOmission);
 if(!same(userPoolIds(g.dgIncludePools),expected.ids))throw Error('DEFINITION_MEMBERS_MISMATCH');
 return true;
}
function exclusionControl(g,expectedIds){
 groupKind(g);
 if(!Array.isArray(expectedIds)||!expectedIds.length||expectedIds.some(x=>typeof x!=='string'||!x)||new Set(expectedIds).size!==expectedIds.length)throw Error('EXCLUSION_CONTROL_USERS_REQUIRED');
 const included=userPoolIds(g.dgIncludePools),excluded=userPoolIds(g.dgExcludePools);
 if(!same(excluded,expectedIds)||excluded.some(id=>!included.includes(id)))throw Error('EXCLUSION_CONTROL_CRITERIA_MISMATCH');
 return included.filter(id=>!excluded.includes(id));
}
function hasExclusionEvidence(f){const e=f.readbackEvidence,c=f.config;return !!e&&e.version===VERSION&&e.origin===c.expectedOrigin&&e.groupId===c.exclusionReferenceGroupId&&Array.isArray(c.exclusionReferenceUserIds)&&same(e.excludedIds,c.exclusionReferenceUserIds);}
function tick(f){
 let group=f.queue[f.cursor];
 const request=(tag,path,body)=>{const old=f.trace.find(x=>x.tag===tag);if(old){if(!old.response)throw Error('PENDING_RECEIPT');const r=old.response;if(r.status<200||r.status>=300)throw Error('HTTP_'+r.status);return r.body;}
  throw {request:{tag,path,method:body?'POST':'GET',write:!!body,body:body||null}};};
 const get=(tag,path)=>request(tag,path);
 const query=(entity,params)=>entity+'?'+Object.entries({...params,$format:'json'}).map(([k,v])=>k+'='+encodeURIComponent(v)).join('&');
 const pages=(tag,path)=>{let all=[],seen=new Set();for(let i=0;i<1000;i++){if(seen.has(path))throw Error('PAGING_CYCLE');seen.add(path);const b=get(tag+':'+i,path);if(!b||!b.d||(!Array.isArray(b.d)&&!Array.isArray(b.d.results)))throw Error('COLLECTION_SHAPE');all.push(...list(b.d));if(!b.d.__next)return all;path=b.d.__next;}throw Error('PAGING_LIMIT');};
 const single=(b)=>{if(!b||!b.d||Array.isArray(b.d)||b.d.results||b.d.__deferred)throw Error('SINGLE_SHAPE');return b.d;};
 const inventory=tag=>pages(tag,query('DynamicGroup',{$select:'groupID,groupName,groupType,staticGroup,userType'}));
 const resolve=(token,tag)=>{
  let value=token,fields=['userId','username','defaultFullName'];const p=/^(id|username|name):(.+)$/i.exec(token);if(p){value=p[2].trim();fields=[{id:'userId',username:'username',name:'defaultFullName'}[p[1].toLowerCase()]];}
  const users=pages(tag,query('User',{$select:'userId,username,defaultFullName,status',$filter:"status eq 't' and ("+fields.map(x=>x+' eq '+lit(value)).join(' or ')+')'}));
  const unique=new Map(users.map(u=>[u.userId,u]));if(unique.size!==1)throw Error(unique.size?'AMBIGUOUS_USER':'USER_NOT_FOUND');
  const u=[...unique.values()][0];if(typeof u.userId!=='string'||!u.userId||typeof u.username!=='string'||u.status!=='t')throw Error('USER_ID_OR_STATUS');
  const a=pages(tag+':account',query('UserAccount',{$select:'username,userType,accountStatus',$filter:'username eq '+lit(u.username)}));
  if(a.length!==1||a[0].username!==u.username||(typeof a[0].userType!=='string'||a[0].userType.trim().toLowerCase()!=='employee')||a[0].accountStatus!=='ACTIVE')throw Error('NOT_ACTIVE_EMPLOYEE');return u;
 };
 const verify=(id,g,tag)=>{
  if(!/^\d+$/.test(id))throw Error('INVALID_GROUP_ID');
  definition(single(get(tag+':definition',query('getExpandedDynamicGroupById',{groupId:id+'L'}))),g,hasExclusionEvidence(f));
  const members=pages(tag+':members',query('getUsersByDynamicGroup',{groupId:id+'L',activeOnly:'false'}));
  if(members.some(u=>typeof u.userId!=='string')||!same(members.map(u=>u.userId),g.ids))throw Error('PERSISTED_MEMBERS_MISMATCH');
 };
 try{
  if(f.phase==='PREFLIGHT'){
   const schema=get('metadata','$metadata');if(!schema||schema.validated!==true)throw Error('METADATA_NOT_VALIDATED');
   const field=single(get('userField',query("DGField('user')",{$expand:'allowedOperators'})));
   if(field.name!=='user'||field.dataType!=='String'||!list(field.allowedOperators).some(x=>x.token==='eq'))throw Error('USER_FIELD_NOT_SUPPORTED');
   // A failed positive control blocks writes, but Plan can still collect read-only diagnostics.
   f.readbackEvidence=null;f.diagnostics={exclusionControlStatus:'NOT_VALIDATED'};
   const controlId=f.config.exclusionReferenceGroupId;
   if(!/^\d+$/.test(f.config.referenceGroupId||''))throw Error('REFERENCE_GROUP_REQUIRED');
   try{
    if(!/^\d+$/.test(controlId||'')||controlId===f.config.referenceGroupId)throw Error('EXCLUSION_CONTROL_GROUP_REQUIRED');
    const control=single(get('exclusionControlDefinition',query('getExpandedDynamicGroupById',{groupId:controlId+'L'})));
    if(String(control.groupID)!==controlId)throw Error('EXCLUSION_CONTROL_ID_MISMATCH');
    const controlExpected=exclusionControl(control,f.config.exclusionReferenceUserIds);
    const controlMembers=pages('exclusionControlMembers',query('getUsersByDynamicGroup',{groupId:controlId+'L',activeOnly:'false'}));
    if(controlMembers.some(u=>typeof u.userId!=='string')||!same(controlMembers.map(u=>u.userId),controlExpected))throw Error('EXCLUSION_CONTROL_MEMBERS_MISMATCH');
    f.readbackEvidence={version:VERSION,origin:f.config.expectedOrigin,groupId:controlId,excludedIds:[...f.config.exclusionReferenceUserIds]};
    f.diagnostics.exclusionControlStatus='PASSED_RUNTIME_CHECK';
   }catch(e){
    if(e.request)throw e;
    f.diagnostics.exclusionControlCode=String(e.message||'EXCLUSION_CONTROL_FAILURE');
    if(f.config.mode!=='Plan')throw e;
   }
   const rg=single(get('referenceDefinition',query('getExpandedDynamicGroupById',{groupId:f.config.referenceGroupId+'L'})));
   if(String(rg.groupID)!==f.config.referenceGroupId)throw Error('REFERENCE_GROUP_ID_MISMATCH');
   groupKind(rg);userPoolIds(rg.dgIncludePools);
   if(Object.prototype.hasOwnProperty.call(rg,'dgExcludePools')||hasExclusionEvidence(f))definition(rg,{groupName:rg.groupName,ids:userPoolIds(rg.dgIncludePools)},hasExclusionEvidence(f));
   else f.diagnostics.referenceDefinitionStatus='EXCLUSION_OMISSION_UNQUALIFIED';
   const referenceMembers=pages('referenceMembers',query('getUsersByDynamicGroup',{groupId:f.config.referenceGroupId+'L',activeOnly:'false'}));
   if(referenceMembers.some(u=>typeof u.userId!=='string')||!same(referenceMembers.map(u=>u.userId),userPoolIds(rg.dgIncludePools)))throw Error('REFERENCE_MEMBERS_MISMATCH');
   inventory('initialInventory');f.phase='GROUPS';f.trace=[];return {kind:'STATE',frame:f};
  }
  if(!hasExclusionEvidence(f)&&f.config.mode!=='Plan')throw Error('EXCLUSION_CONTROL_REQUIRED');
  if(!group)return {kind:'COMPLETE',frame:f};
  if(group.errors.length)return {kind:'OUTCOME',frame:f,outcome:{status:'INVALID_WORKBOOK_ROW',code:group.errors.join(';'),halt:false}};
  if(!group.ids){
   const resolved=[];for(let i=0;i<group.members.length;i++){
    const token=group.members[i];let u=f.userCache['q:'+token];if(!u){u=resolve(token,'resolve:'+i);f.userCache['q:'+token]=u;}resolved.push(u.userId);
   }
   group.ids=[...new Set(resolved)].sort();group.payload=payload(group.groupName,group.ids);
  }
  const groups=inventory('inventory');const found=groups.filter(x=>key(x.groupName)===key(group.groupName));
  if(found.length>1)throw Error('DUPLICATE_TENANT_GROUPS');
  if(found.length){const id=String(found[0].groupID);verify(id,group,'existing');return {kind:'OUTCOME',frame:f,outcome:{status:group.intent?'RECONCILED_VERIFIED':'EXISTS_VERIFIED',groupId:id,code:'',halt:false}};}
  if(group.intent&&!f.trace.some(x=>x.tag==='create')){
   // The name may be temporarily absent after an uncertain POST. Never retry it.
   return {kind:'OUTCOME',frame:f,outcome:{status:'WRITE_UNCONFIRMED',code:'INTENT_WITHOUT_VISIBLE_GROUP',halt:true}};
  }
  // Validate membership before saving, with uncached, ID-specific reads.
  for(let i=0;i<group.ids.length;i++){const u=resolve('id:'+group.ids[i],'validate:'+i);if(u.userId!==group.ids[i])throw Error('MEMBERSHIP_CHANGED');}
  if(f.config.mode==='Plan')return {kind:'OUTCOME',frame:f,outcome:{status:hasExclusionEvidence(f)?'PLANNED':'PLANNED_DIAGNOSTIC_ONLY',code:hasExclusionEvidence(f)?'':(f.diagnostics?.exclusionControlCode||'EXCLUSION_CONTROL_REQUIRED'),halt:false}};
  if(f.config.mode!=='Execute'||f.config.devValidated!==true||f.config.exclusiveWriter!==true)throw Error('DEV_VALIDATION_OR_EXCLUSIVE_WRITER_REQUIRED');
  // Fresh complete inventory immediately before the only allowed write.
  if(inventory('beforeSave').some(x=>key(x.groupName)===key(group.groupName)))throw Error('GROUP_APPEARED_BEFORE_SAVE');
  const response=request('create','upsert',group.payload);const entries=list(response?.d);
  if(entries.length!==1||entries[0].status!=='OK'||entries[0].editStatus!=='INSERTED'||Number(entries[0].httpCode)!==201)throw Error('UPSERT_NOT_INSERTED');
  const id=String(entries[0].key);verify(id,group,'saved');
  const after=inventory('afterSave').filter(x=>key(x.groupName)===key(group.groupName));
  if(after.length!==1||String(after[0].groupID)!==id)throw Error('POST_SAVE_DUPLICATE_OR_ID_MISMATCH');
  return {kind:'OUTCOME',frame:f,outcome:{status:'CREATED_VERIFIED',groupId:id,code:'',halt:false}};
 }catch(e){
  if(e.request)return {kind:'REQUEST',frame:f,request:e.request};
  const write=f.trace.some(x=>x.write)||!!group?.intent;
  return {kind:'OUTCOME',frame:f,outcome:{status:write?'WRITE_UNCONFIRMED':f.phase==='PREFLIGHT'?'PREFLIGHT_FAILED':'VALIDATION_FAILED',code:String(e.message||'ENGINE_FAILURE'),halt:write||f.phase==='PREFLIGHT'}};
 }
}
const api={VERSION,tick,payload,definition,exclusionControl,key,same};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.PGEngine=api;
})(typeof globalThis!=='undefined'?globalThis:this);
