'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const E=require('../src/engine.js');
const fixtures=require('./fixtures/dev-responses.json');
const clone=x=>JSON.parse(JSON.stringify(x));
function group(over={}){return {row:2,groupName:'DEMO_RBP_001',usage:'Granted',category:'User',members:['Synthetic Employee One','Synthetic Employee Two'],errors:[],...over};}
function frame(over={}){return {version:E.VERSION,phase:'PREFLIGHT',cursor:0,config:{expectedOrigin:'https://dev.invalid',mode:'Execute',referenceGroupId:'1',exclusionReferenceGroupId:'2',exclusionReferenceUserIds:['DEMO_EXCLUDED'],devValidated:true,exclusiveWriter:true},queue:[group()],trace:[],userCache:{},readbackEvidence:{version:E.VERSION,origin:'https://dev.invalid',groupId:'2',excludedIds:['DEMO_EXCLUDED']},...over};}
function expanded(name='DEMO_RBP_001',ids=['DEMO_001','DEMO_002']){const g={...E.payload(name,ids),groupID:'12',staticGroup:false,userType:null};delete g.dgExcludePools;return g;}
const users=clone(fixtures.users.d.results);
function simulate(f,options={}){
 const calls=[];let saved=options.existing?expanded():null;
 for(let n=0;n<2000;n++){
  const t=E.tick(f);f=t.frame;
  if(t.kind==='STATE')continue;
  if(t.kind!=='REQUEST')return {tick:t,calls,frame:f,saved};
  const r=t.request;calls.push(clone(r));const u=new URL(r.path,'https://dev.invalid/odata/v2/');let body,status=200;
  if(r.tag==='metadata')body={validated:true};
  else if(r.tag==='userField')body={d:{name:'user',dataType:'String',allowedOperators:{results:[{token:'eq'}]}}};
  else if(r.tag==='exclusionControlDefinition')body=clone(fixtures.exclusionControl);
  else if(r.tag.startsWith('exclusionControlMembers:'))body=clone(fixtures.exclusionControlMembership);
  else if(r.tag==='referenceDefinition')body=clone(fixtures.reference);
  else if(u.pathname.endsWith('/DynamicGroup'))body={d:{results:saved?[{groupID:'12',groupName:saved.groupName}]:[]}};
  else if(u.pathname.endsWith('/User')){
   const filter=u.searchParams.get('$filter');body={d:{results:clone(users.filter(x=>[x.userId,x.username,x.defaultFullName].some(v=>filter.includes("'"+v+"'"))))}};
  }else if(u.pathname.endsWith('/UserAccount')){const filter=u.searchParams.get('$filter');body={d:{results:users.filter(x=>filter.includes("'"+x.username+"'")).map(x=>({username:x.username,userType:'employee',accountStatus:'ACTIVE'}))}};}
  else if(u.pathname.endsWith('/upsert')){f.queue[f.cursor].intent=true;saved=expanded(r.body.groupName,r.body.dgIncludePools[0].filters[0].expressions.map(e=>e.values[0].fieldValue));body={d:[{key:'12',status:'OK',editStatus:'INSERTED',httpCode:201}]};}
  else if(u.pathname.endsWith('/getExpandedDynamicGroupById'))body={d:clone(saved||expanded('REFERENCE'))};
  else if(u.pathname.endsWith('/getUsersByDynamicGroup'))body=clone(fixtures.membership);
  else throw Error('Unhandled synthetic endpoint '+r.path);
  if(options.modify){const change=options.modify(r,body,f,calls);if(change){if(change.status!==undefined)status=change.status;if(change.body!==undefined)body=change.body;}}
  f.trace.push({tag:r.tag,write:r.write,response:{status,body}});
 }
 throw Error('Synthetic cycle limit');
}
const status=(f,o)=>simulate(f,o).tick.outcome.status;
test('Plan validates multiple users and never writes',()=>{const f=frame();f.config.mode='Plan';const r=simulate(f);assert.equal(r.tick.outcome.status,'PLANNED');assert.equal(r.calls.filter(x=>x.write).length,0);assert.deepEqual(r.frame.queue[0].ids,['DEMO_001','DEMO_002']);});
test('Execute creates once and independently verifies definition, members and name inventory',()=>{const r=simulate(frame());assert.equal(r.tick.outcome.status,'CREATED_VERIFIED');assert.equal(r.calls.filter(x=>x.write).length,1);for(const t of ['saved:definition','saved:members:0','afterSave:0'])assert(r.calls.some(x=>x.tag===t));});
test('Existing identical definition is skipped with readback and no write',()=>{const r=simulate(frame(),{existing:true});assert.equal(r.tick.outcome.status,'EXISTS_VERIFIED');assert(!r.calls.some(x=>x.write));});
test('Missing and ambiguous names fail before write',()=>{for(const ambiguous of [false,true]){const r=simulate(frame(),{modify:(q,b)=>q.tag==='resolve:0:0'?{body:{d:{results:ambiguous?[...users]:[]}}}:null});assert.equal(r.tick.outcome.status,'VALIDATION_FAILED');assert(!r.calls.some(x=>x.write));}});
test('Numeric IDs stay text and payload has no server generated identifiers',()=>{const p=E.payload('Synthetic',['00001']);assert.equal(p.dgIncludePools[0].filters[0].expressions[0].values[0].fieldValue,'00001');for(const name of ['groupID','peoplePoolId','filterId'])assert(!JSON.stringify(p).includes('"'+name+'"'));});
test('Repeated member tokens and aliases resolve to one unique ID',()=>{const r=simulate(frame({queue:[group({members:['id:DEMO_001','username:demo.one','name:Synthetic Employee Two']})]}));assert.equal(r.tick.outcome.status,'CREATED_VERIFIED');assert.equal(r.frame.queue[0].ids.length,2);});
test('All invalid workbook rows are outcomes, no requests',()=>{const r=simulate(frame({phase:'GROUPS',queue:[group({errors:['DUPLICATE_WORKBOOK_GROUP']})]}));assert.equal(r.tick.outcome.status,'INVALID_WORKBOOK_ROW');assert.equal(r.calls.length,0);});
for(const [label,change] of Object.entries({static:{staticGroup:true},external:{userType:'ONB'},workflow:{groupType:'ectworkflow'},wrongName:{groupName:'Other'},missingUserType:{userType:undefined}}))test('Reject existing '+label,()=>{const r=simulate(frame(),{existing:true,modify:(q,b)=>q.tag==='existing:definition'?{body:{d:{...b.d,...change}}}:null});assert.equal(r.tick.outcome.status,'VALIDATION_FAILED');assert(!r.calls.some(x=>x.write));});
for(const mode of ['wrongMembers','exclude','extraFilter','wrongField','operator','duplicate','deferred','empty','wrongValues'])test('Strict expanded definition rejects '+mode,()=>{const g=expanded();const filter=g.dgIncludePools[0].filters[0];if(mode==='wrongMembers')filter.expressions[0].values[0].fieldValue='OTHER';if(mode==='exclude')g.dgExcludePools=[{}];if(mode==='extraFilter')g.dgIncludePools[0].filters.push(clone(filter));if(mode==='wrongField')filter.field.name='std_username';if(mode==='operator')filter.expressions[0].operator.token='ne';if(mode==='duplicate')filter.expressions.push(clone(filter.expressions[0]));if(mode==='deferred')g.dgExcludePools={__deferred:{uri:'x'}};if(mode==='empty')filter.expressions=[];if(mode==='wrongValues')filter.expressions[0].values.push({fieldValue:'OTHER'});assert.throws(()=>E.definition(g,{groupName:g.groupName,ids:['DEMO_001','DEMO_002']},true));});
for(const [code,tag,body] of [
 ['NOT_EMPLOYEE','resolve:0:account:0',{d:{results:[{username:'demo.one',userType:'ONBOARDEE',accountStatus:'ACTIVE'}]}}],
 ['INACTIVE_ACCOUNT','resolve:0:account:0',{d:{results:[{username:'demo.one',userType:'EMPLOYEE',accountStatus:'INACTIVE'}]}}],
 ['CHANGED_MEMBERSHIP','validate:0:0',{d:{results:[]}}],
 ['SCHEMA','metadata',{validated:false}],
 ['FIELD','userField',{d:{name:'std_username',dataType:'String',allowedOperators:{results:[{token:'eq'}]}}}],
 ['DUPLICATE_TENANT','inventory:0',{d:{results:[{groupID:'12',groupName:'DEMO_RBP_001'},{groupID:'13',groupName:'demo_rbp_001'}]}}],
 ['GROUP_APPEARED','beforeSave:0',{d:{results:[{groupID:'13',groupName:'DEMO_RBP_001'}]}}]
])test(code+' prevents create',()=>{const r=simulate(frame(),{modify:q=>q.tag===tag?{body}:null});assert(!r.calls.some(x=>x.write));assert.notEqual(r.tick.outcome.status,'CREATED_VERIFIED');});
for(const bad of [401,403,404,429,500])test('HTTP '+bad+' read fails without create',()=>{const r=simulate(frame(),{modify:q=>q.tag==='inventory:0'?{status:bad}:null});assert.equal(r.tick.outcome.status,'VALIDATION_FAILED');assert(!r.calls.some(x=>x.write));});
for(const bad of [0,403,429,503])test('POST '+bad+' stays uncertain and is never repeated',()=>{const r=simulate(frame(),{modify:q=>q.tag==='create'?{status:bad}:null});assert.equal(r.tick.outcome.status,'WRITE_UNCONFIRMED');assert.equal(r.calls.filter(x=>x.write).length,1);assert(r.tick.outcome.halt);});
for(const bad of ['UPDATED','ERROR','EMPTY'])test('Upsert application result '+bad+' cannot be success',()=>{const r=simulate(frame(),{modify:q=>q.tag==='create'?{body:{d:bad==='EMPTY'?[]:[{status:'OK',editStatus:bad,httpCode:200,key:'12'}]}}:null});assert.equal(r.tick.outcome.status,'WRITE_UNCONFIRMED');});
test('Wrong persisted member set is uncertain after exactly one write',()=>{const r=simulate(frame(),{modify:q=>q.tag==='saved:members:0'?{body:{d:{results:[{userId:'DEMO_001'}]}}}:null});assert.equal(r.tick.outcome.status,'WRITE_UNCONFIRMED');assert.equal(r.calls.filter(x=>x.write).length,1);});
test('Resume intent with visible identical group reconciles without create',()=>{const r=simulate(frame({phase:'GROUPS',queue:[group({intent:true,ids:['DEMO_001','DEMO_002']})]}),{existing:true});assert.equal(r.tick.outcome.status,'RECONCILED_VERIFIED');assert(!r.calls.some(x=>x.write));});
test('Resume intent without visible group halts without create',()=>{const r=simulate(frame({phase:'GROUPS',queue:[group({intent:true,ids:['DEMO_001','DEMO_002']})]}));assert.equal(r.tick.outcome.status,'WRITE_UNCONFIRMED');assert(!r.calls.some(x=>x.write));});
test('Unsafe execution configuration cannot write',()=>{for(const prop of ['devValidated','exclusiveWriter']){const f=frame();f.config[prop]=false;const r=simulate(f);assert.equal(r.tick.outcome.status,'VALIDATION_FAILED');assert(!r.calls.some(x=>x.write));}});
test('Reference group is required before any create',()=>{const f=frame();f.config.referenceGroupId='';const r=simulate(f);assert(r.tick.outcome.halt);assert(!r.calls.some(x=>x.write));});
test('Pagination consumes all duplicate inventory entries',()=>{const r=simulate(frame(),{modify:(q)=>q.tag==='inventory:0'?{body:{d:{results:[{groupID:'12',groupName:'DEMO_RBP_001'}],__next:'DynamicGroup?$skiptoken=next'}}}:q.tag==='inventory:1'?{body:{d:{results:[{groupID:'13',groupName:'DEMO_RBP_001'}]}}}:null});assert.equal(r.tick.outcome.code,'DUPLICATE_TENANT_GROUPS');});
test('Pagination cycle fails closed',()=>{const r=simulate(frame(),{modify:q=>q.tag.startsWith('inventory:')?{body:{d:{results:[],__next:'DynamicGroup?$skiptoken=loop'}}}:null});assert.equal(r.tick.outcome.code,'PAGING_CYCLE');});
test('Unicode normalization detects equivalent names',()=>assert.equal(E.key(' ＤＥＭＯ  '),E.key('demo')));
test('Definition ignores server metadata and ordering but checks exact IDs',()=>{const g=expanded();g.dgIncludePools[0].filters[0].expressions.reverse();assert(E.definition(g,{groupName:g.groupName,ids:['DEMO_001','DEMO_002']},true));});
test('Completed queue yields completion',()=>assert.equal(E.tick(frame({phase:'GROUPS',cursor:1})).kind,'COMPLETE'));
module.exports={frame,group,simulate,expanded,users};
// DEV-reported structures are represented by synthetic fixtures, never tenant payloads.
test('DEV fixture: t + lowercase employee + object definition + array membership + omitted exclusions',()=>{
 const r=simulate(frame());assert.equal(r.tick.outcome.status,'CREATED_VERIFIED');
 assert(!Object.hasOwn(r.saved,'dgExcludePools'));assert(users.every(u=>u.userId!==u.username));
 for(const q of r.calls.filter(q=>new URL(q.path,'https://dev.invalid/odata/v2/').pathname.endsWith('/User'))){
  const filter=new URL(q.path,'https://dev.invalid/odata/v2/').searchParams.get('$filter');assert(filter.startsWith("status eq 't' and ("));assert(!filter.includes("status eq 'active'"));
 }
 const post=r.calls.find(q=>q.write);assert.deepEqual(post.body.dgIncludePools[0].filters[0].expressions.map(e=>e.values[0].fieldValue),['DEMO_001','DEMO_002']);
 assert(r.calls.findIndex(q=>q.tag==='exclusionControlDefinition')<r.calls.findIndex(q=>q.tag==='referenceDefinition'));
});
for(const returned of ['active','f','inactive','T','',null])test('Returned User.status '+JSON.stringify(returned)+' cannot pass t validation',()=>{
 const r=simulate(frame(),{modify:(q,b)=>q.tag==='resolve:0:0'?{body:{d:{results:b.d.results.map(u=>({...u,status:returned}))}}}:null});
 assert.equal(r.tick.outcome.code,'USER_ID_OR_STATUS');assert(!r.calls.some(q=>q.write));
});
for(const accountType of ['employee','EMPLOYEE','Employee',' employee '])test('Normalize employee account type '+JSON.stringify(accountType),()=>{
 const r=simulate(frame(),{modify:(q,b)=>q.tag.includes(':account:')?{body:{d:{results:b.d.results.map(a=>({...a,userType:accountType}))}}}:null});assert.equal(r.tick.outcome.status,'CREATED_VERIFIED');
});
for(const accountType of [null,{},'onboardee','employees',''])test('Reject non-employee account type '+JSON.stringify(accountType),()=>{
 const r=simulate(frame(),{modify:(q,b)=>q.tag==='resolve:0:account:0'?{body:{d:{results:b.d.results.map(a=>({...a,userType:accountType}))}}}:null});assert.equal(r.tick.outcome.code,'NOT_ACTIVE_EMPLOYEE');assert(!r.calls.some(q=>q.write));
});
test('Omitted exclusions require explicit qualification; explicit empty collections stay valid',()=>{
 const g=clone(fixtures.persisted.d),expected={groupName:g.groupName,ids:['DEMO_001','DEMO_002']};assert.throws(()=>E.definition(g,expected),/EXCLUSION_OMISSION_UNQUALIFIED/);assert(E.definition(g,expected,true));
 for(const empty of [[],{results:[]}])assert(E.definition({...g,dgExcludePools:empty},expected));
});
const invalidExclusions=[
 ['populated',fixtures.exclusionControl.d.dgExcludePools],['deferred',{__deferred:{uri:'synthetic'}}],
 ['paginated',{results:[],__next:'synthetic'}],['null pagination marker',{results:[],__next:null}],
 ['empty deferred marker',{results:[],__deferred:null}],['null',null],['empty object',{}],
 ['string',''],['wrong results type',{results:{}}],['unexpected wrapper field',{results:[],other:[]}]
];
for(const [name,value] of invalidExclusions)test('Reject '+name+' exclusions in preflight, existing and saved Phase 1 definitions',()=>{
 const g={...clone(fixtures.persisted.d),dgExcludePools:clone(value)};assert.throws(()=>E.definition(g,{groupName:g.groupName,ids:['DEMO_001','DEMO_002']},true));
 for(const stage of ['referenceDefinition','existing:definition','saved:definition']){
  const r=simulate(frame(),{existing:stage==='existing:definition',modify:(q,b)=>q.tag===stage?{body:{d:{...b.d,dgExcludePools:clone(value)}}}:null});
  assert.equal(r.tick.outcome.status,stage==='saved:definition'?'WRITE_UNCONFIRMED':stage==='referenceDefinition'?'PREFLIGHT_FAILED':'VALIDATION_FAILED');
  assert.equal(r.calls.filter(q=>q.write).length,stage==='saved:definition'?1:0);
 }
});
for(const mode of ['missingConfig','missingExpectedIds','empty','omitted','deferred','paginated','malformed','wrongIds','wrongGroupId','wrongMembership'])test('Unqualified exclusion positive control blocks all writes: '+mode,()=>{
 const f=frame();if(mode==='missingConfig')f.config.exclusionReferenceGroupId='';if(mode==='missingExpectedIds')f.config.exclusionReferenceUserIds=[];
 const r=simulate(f,{modify:(q,b)=>{
  if(q.tag==='exclusionControlDefinition'){
   const g=clone(b.d);
   if(mode==='empty')g.dgExcludePools={results:[]};if(mode==='omitted')delete g.dgExcludePools;
   if(mode==='deferred')g.dgExcludePools={__deferred:{uri:'synthetic'}};
   if(mode==='paginated')g.dgExcludePools={results:[],__next:'synthetic'};
   if(mode==='malformed')g.dgExcludePools={};if(mode==='wrongIds')g.dgExcludePools.results[0].filters.results[0].expressions.results[0].values.results[0].fieldValue='OTHER';
   if(mode==='wrongGroupId')g.groupID='3';return {body:{d:g}};
  }
  if(mode==='wrongMembership'&&q.tag.startsWith('exclusionControlMembers:'))return {body:{d:[{userId:'DEMO_EXCLUDED'}]}};
 }});assert.equal(r.tick.outcome.status,'PREFLIGHT_FAILED');assert(r.tick.outcome.halt);assert(!r.calls.some(q=>q.write));
});
test('Reference group criteria and independent membership must agree in preflight',()=>{
 const r=simulate(frame(),{modify:q=>q.tag.startsWith('referenceMembers:')?{body:{d:[{userId:'DEMO_001'}]}}:null});assert.equal(r.tick.outcome.code,'REFERENCE_MEMBERS_MISMATCH');assert(!r.calls.some(q=>q.write));
});
for(const tamper of ['origin','version','groupId','excludedIds'])test('Evidence cannot carry across changed '+tamper,()=>{
 const f=frame({phase:'GROUPS'});f.readbackEvidence[tamper]=tamper==='excludedIds'?['OTHER']:'other';const r=simulate(f);assert.equal(r.tick.outcome.code,'EXCLUSION_CONTROL_REQUIRED');assert(!r.calls.some(q=>q.write));
});
test('No-exclusion existing group reconciles independently using DEV array membership',()=>{
 const r=simulate(frame({queue:[group({intent:true,ids:['DEMO_001','DEMO_002']})]}),{existing:true});assert.equal(r.tick.outcome.status,'RECONCILED_VERIFIED');assert(!r.calls.some(q=>q.write));
});
test('DEV structures preserve strict unique resolution across username and userId',()=>{
 const r=simulate(frame({queue:[group({members:['demo.one']})]}),{modify:(q,b)=>q.tag==='resolve:0:0'?{body:{d:{results:[...b.d.results,{...users[1],username:'demo.one'}]}}}:null});assert.equal(r.tick.outcome.code,'AMBIGUOUS_USER');assert(!r.calls.some(q=>q.write));
});
test('Plan retains diagnostic capabilities with no positive control, without qualifying omissions',()=>{
 const f=frame();f.config.mode='Plan';f.config.exclusionReferenceGroupId='';const r=simulate(f);
 assert.equal(r.tick.outcome.status,'PLANNED_DIAGNOSTIC_ONLY');assert.equal(r.frame.readbackEvidence,null);
 assert.equal(r.frame.diagnostics.referenceDefinitionStatus,'EXCLUSION_OMISSION_UNQUALIFIED');assert(r.calls.some(q=>q.tag==='resolve:0:0'));assert(r.calls.some(q=>q.tag==='referenceMembers:0'));assert(!r.calls.some(q=>q.write));
});
test('Plan continues read diagnostics after a malformed positive control but never verifies omitted exclusions',()=>{
 const f=frame();f.config.mode='Plan';const r=simulate(f,{existing:true,modify:(q,b)=>q.tag==='exclusionControlDefinition'?{body:{d:{...b.d,dgExcludePools:{}}}}:null});
 assert.equal(r.tick.outcome.status,'VALIDATION_FAILED');assert.equal(r.tick.outcome.code,'EXCLUSION_OMISSION_UNQUALIFIED');assert.equal(r.frame.readbackEvidence,null);assert(!r.calls.some(q=>q.write));
});
for(const mutation of ['static','external','workflow','wrongField','wrongOperator','nestedDeferred','nestedPagination','badValues','duplicateValues'])test('Positive-control strict structure rejects '+mutation,()=>{
 const r=simulate(frame(),{modify:(q,b)=>{
  if(q.tag!=='exclusionControlDefinition')return;
  const g=clone(b.d),pool=g.dgExcludePools.results[0],filter=pool.filters.results[0],expression=filter.expressions.results[0];
  if(mutation==='static')g.staticGroup=true;if(mutation==='external')g.userType='ONB';if(mutation==='workflow')g.groupType='ectworkflow';
  if(mutation==='wrongField')filter.field.name='std_username';if(mutation==='wrongOperator')expression.operator.token='ne';
  if(mutation==='nestedDeferred')pool.__deferred={uri:'synthetic'};if(mutation==='nestedPagination')filter.__next='synthetic';
  if(mutation==='badValues')expression.values={};if(mutation==='duplicateValues')filter.expressions.results.push(clone(expression));
  return {body:{d:g}};
 }});assert.equal(r.tick.outcome.status,'PREFLIGHT_FAILED');assert(!r.calls.some(q=>q.write));
});
