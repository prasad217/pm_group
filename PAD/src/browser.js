/* Attach-only PAD browser transport. Authentication stays in the existing Chrome profile. */
(function(root){'use strict';
const slots=new Map();let csrf='';
function checkMetadata(xml){
 const doc=new DOMParser().parseFromString(xml,'application/xml');
 if(doc.getElementsByTagName('parsererror').length)throw Error('INVALID_METADATA_XML');
 const nodes=(node,name)=>Array.from(node.getElementsByTagNameNS('*',name));
 const entities={DynamicGroup:['groupID','groupName','groupType','staticGroup','userType'],DGField:['name','dataType'],User:['userId','username','defaultFullName','status'],UserAccount:['username','userType','accountStatus']};
 for(const [name,props] of Object.entries(entities)){
  const e=nodes(doc,'EntityType').filter(x=>x.getAttribute('Name')===name);if(e.length!==1)throw Error('METADATA_ENTITY_'+name);
  const p=nodes(e[0],'Property');if(props.some(x=>!p.some(v=>v.getAttribute('Name')===x)))throw Error('METADATA_PROPERTIES_'+name);
  for(const prop of props){const expected=name==='DynamicGroup'&&prop==='groupID'?'Edm.Int64':prop==='staticGroup'?'Edm.Boolean':'Edm.String';if(p.find(v=>v.getAttribute('Name')===prop).getAttribute('Type')!==expected)throw Error('METADATA_TYPE_'+name);}
 }
 for(const [name,parameters] of Object.entries({getExpandedDynamicGroupById:{groupId:'Edm.Int64'},getUsersByDynamicGroup:{groupId:'Edm.Int64',activeOnly:'Edm.Boolean'}})){
  const fn=nodes(doc,'FunctionImport').filter(x=>x.getAttribute('Name')===name);if(fn.length!==1)throw Error('METADATA_FUNCTION_'+name);
  const ps=nodes(fn[0],'Parameter');for(const [p,t] of Object.entries(parameters)){if(!ps.some(x=>x.getAttribute('Name')===p&&x.getAttribute('Type')===t))throw Error('METADATA_PARAMETER_'+name);}
 }
 return {validated:true};
}
function urlFor(path,origin){
 const base=origin+'/odata/v2/';const u=new URL(path,base);
 if(u.origin!==origin||u.username||u.password||!u.pathname.startsWith('/odata/v2/')||u.hash)throw Error('CROSS_ORIGIN_OR_PATH');
 const tail=u.pathname.slice('/odata/v2/'.length);
 if(!/^(\$metadata|DynamicGroup(?:\([^/]*\))?|DGField\([^/]*\)|User|UserAccount|getExpandedDynamicGroupById|getUsersByDynamicGroup|upsert)$/.test(tail))throw Error('ENDPOINT_DENIED');
 return u;
}
function guard(config){if(!/^https:\/\//.test(config.expectedOrigin)||location.origin!==config.expectedOrigin||new URL(config.expectedOrigin).origin!==config.expectedOrigin)throw Error('WRONG_AUTHENTICATED_ORIGIN');}
function dispatch(config,nonce,r){
 try{
  guard(config);if(!/^[a-f0-9]{32}$/.test(nonce))throw Error('NONCE_INVALID');
  const signature=JSON.stringify(r);if(slots.has(nonce)){const s=slots.get(nonce);if(s.signature!==signature)throw Error('NONCE_REUSED');return s.result||{pending:true};}
  const u=urlFor(r.path,config.expectedOrigin);
  if(r.method!=='GET'&&r.method!=='POST')throw Error('METHOD_DENIED');
  if(r.method==='POST'){
   if(config.mode!=='Execute'||config.devValidated!==true||config.exclusiveWriter!==true||u.pathname!=='/odata/v2/upsert'||!r.write||!r.body||r.body.groupID!==undefined||r.body.__metadata?.uri!=='DynamicGroup'||r.body.groupType!=='permission')throw Error('WRITE_GUARD');
  }else if(r.write||r.body||u.pathname==='/odata/v2/upsert')throw Error('READ_GUARD');
  for(const [old,s] of slots)if(s.result)slots.delete(old);
  const slot={signature,result:null};slots.set(nonce,slot);
  (async()=>{
   try{
    for(let attempt=0;attempt<3;attempt++){
     guard(config);const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),10000);
     let response;
     try{const headers={Accept:'application/json'};if(u.pathname.endsWith('/$metadata')){headers.Accept='application/xml';headers['X-CSRF-Token']='Fetch';}if(r.write){headers['Content-Type']='application/json';if(csrf)headers['X-CSRF-Token']=csrf;}
      response=await fetch(u.href,{method:r.method,headers,body:r.write?JSON.stringify(r.body):undefined,credentials:'same-origin',redirect:'error',cache:'no-store',signal:controller.signal});
      const token=response.headers.get('x-csrf-token');if(token&&token.toLowerCase()!=='required')csrf=token;
      if(!r.write&&[429,502,503,504].includes(response.status)&&attempt<2){const seconds=Math.min(3,Math.max(0,Number(response.headers.get('retry-after'))||1));await new Promise(resolve=>setTimeout(resolve,seconds*1000));continue;}
      let body=null;
      if(response.ok){const text=await response.text();body=u.pathname.endsWith('/$metadata')?checkMetadata(text):JSON.parse(text);}
      // Raw error bodies, cookies and tokens never leave the browser.
      slot.result={pending:false,response:{status:response.status,body,code:response.ok?'':'HTTP_REJECTED'}};return;
     }finally{clearTimeout(timer);}
    }
   }catch(e){slot.result={pending:false,response:{status:0,body:null,code:'TRANSPORT_OR_SCHEMA_FAILURE'}};}
  })();return {pending:true};
 }catch(e){return {pending:false,response:{status:0,body:null,code:'TRANSPORT_GUARD'}};}
}
function forget(nonce){slots.delete(nonce);}
const api={dispatch,guard,urlFor,checkMetadata,forget};if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.PGBrowser=api;
})(typeof globalThis!=='undefined'?globalThis:this);
