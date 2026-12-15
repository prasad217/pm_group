/* End-to-end offline integration: real workbook + JS engine + PowerShell checkpoints/reports. */
const {spawn}=require('node:child_process'),rl=require('node:readline'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
const E=require('../src/engine.js');
const ps=process.env.PWSH;if(!ps)throw Error('Set PWSH to PowerShell executable');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'pg-integration-'));
const child=spawn(ps,['-NoLogo','-NoProfile','-File',path.join(__dirname,'rpc.ps1')],{stdio:['pipe','pipe','inherit']});
const waiting=[];rl.createInterface({input:child.stdout}).on('line',line=>{const p=waiting.shift();if(!p)throw Error(line);try{const r=JSON.parse(line);if(!r.ok)p.reject(Error(r.error));else p.resolve(r.result);}catch(e){p.reject(e);}});
function rpc(p){return new Promise((resolve,reject)=>{waiting.push({resolve,reject});child.stdin.write(JSON.stringify(p)+'\n');});}
const encode=x=>Buffer.from(JSON.stringify(x)).toString('base64'),decode=s=>JSON.parse(Buffer.from(s,'base64').toString('utf8'));
const fixtures=require('./fixtures/dev-responses.json');
const users=fixtures.users.d.results;
const definitions=new Map();let writes=0,requests=0;
function response(r){
 requests++;let b;const u=new URL(r.path,'https://dev.invalid/odata/v2/');
 const expanded=(name,id)=>{const g={...E.payload(name,users.map(x=>x.userId)),groupID:id,staticGroup:false,userType:null};delete g.dgExcludePools;return g;};
 if(r.tag==='metadata')b={validated:true};
 else if(r.tag==='userField')b={d:{name:'user',dataType:'String',allowedOperators:{results:[{token:'eq'}]}}};
 else if(r.tag==='exclusionControlDefinition')b=fixtures.exclusionControl;
 else if(r.tag.startsWith('exclusionControlMembers:'))b=fixtures.exclusionControlMembership;
 else if(r.tag==='referenceDefinition')b={d:expanded('REFERENCE','1')};
 else if(u.pathname.endsWith('/DynamicGroup'))b={d:{results:[...definitions.values()]}};
 else if(u.pathname.endsWith('/User')){const filter=u.searchParams.get('$filter');b={d:{results:users.filter(x=>[x.userId,x.username,x.defaultFullName].some(v=>filter.includes("'"+v+"'")))}};}
 else if(u.pathname.endsWith('/UserAccount')){const filter=u.searchParams.get('$filter');b={d:{results:users.filter(x=>filter.includes("'"+x.username+"'")).map(x=>({username:x.username,userType:'employee',accountStatus:'ACTIVE'}))}};}
 else if(u.pathname.endsWith('/upsert')){writes++;const id=String(writes+100);definitions.set(id,expanded(r.body.groupName,id));b={d:[{key:id,status:'OK',editStatus:'INSERTED',httpCode:201}]};}
 else if(u.pathname.endsWith('/getExpandedDynamicGroupById')){const id=u.searchParams.get('groupId').slice(0,-1);b={d:definitions.get(id)};}
 else if(u.pathname.endsWith('/getUsersByDynamicGroup'))b=fixtures.membership;
 else throw Error('Unexpected endpoint');
 return {status:200,body:b,code:''};
}
async function run(mode){const config={workbookPath:path.resolve(__dirname,'../templates/SyntheticPermissionGroups.xlsx'),sheetName:'Permission Groups',expectedOrigin:'https://dev.invalid',mode,referenceGroupId:'1',exclusionReferenceGroupId:'2',exclusionReferenceUserIds:['DEMO_EXCLUDED'],devValidated:true,exclusiveWriter:true,reportsRoot:root,resumeCheckpoint:'',priorWorkerStopped:false};
 let control=await rpc({action:'boot',config});assert.equal(control.status,'READY');
 for(let n=0;n<2000;n++){
  const frame=decode(control.frameB64);const tick=E.tick(frame);
  control=await rpc({action:'tick',frameB64:control.frameB64,tickB64:encode(tick)});
  if(control.status==='COMPLETE'){
   const saved=JSON.parse(fs.readFileSync(path.join(control.runDir,'execution.json'),'utf8'));assert.equal(saved.results.length,3);assert(saved.results.every(x=>x.status===(mode==='Plan'?'PLANNED':'CREATED_VERIFIED')));assert(fs.readFileSync(path.join(control.runDir,'failures.csv'),'utf8').trim().split('\n').length===1);return saved;
  }
  assert.notEqual(control.status,'HALTED',JSON.stringify(decode(control.frameB64).results));
  if(control.status==='REQUEST'){
   const pending=decode(control.requestB64);
   if(pending.request.write){const disk=JSON.parse(fs.readFileSync(path.join(control.runDir,'checkpoint.json'),'utf8'));assert(disk.queue[disk.cursor].intent);assert(fs.existsSync(path.join(control.runDir,disk.cursor+'.intent.json')));}
   control=await rpc({action:'tick',frameB64:control.frameB64,tickB64:encode({kind:'RECEIPT',nonce:pending.nonce,response:response(pending.request)})});
  }
 }
 throw Error('Cycle bound');
}
(async()=>{try{await run('Plan');assert.equal(writes,0);await run('Execute');assert.equal(writes,3);console.log(JSON.stringify({status:'PASS',groupsPlanned:3,groupsCreatedInSyntheticServer:3,requests,writes,liveSAP:'NOT_RUN'}));}finally{child.stdin.end();fs.rmSync(root,{recursive:true,force:true});}})().catch(e=>{console.error(e);process.exitCode=1;});
