'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {chromium}=require('playwright');
let browser,page;const script=fs.readFileSync(require.resolve('../src/browser.js'),'utf8');
const metadata=()=>`<edmx:Edmx xmlns:edmx="http://schemas.microsoft.com/ado/2007/06/edmx"><edmx:DataServices><Schema xmlns="http://schemas.microsoft.com/ado/2008/09/edm" Namespace="SFOData">${Object.entries({DynamicGroup:['groupID','groupName','groupType','staticGroup','userType'],DGField:['name','dataType'],User:['userId','username','defaultFullName','status'],UserAccount:['username','userType','accountStatus']}).map(([n,p])=>`<EntityType Name="${n}">${p.map(x=>`<Property Name="${x}" Type="${n==='DynamicGroup'&&x==='groupID'?'Edm.Int64':x==='staticGroup'?'Edm.Boolean':'Edm.String'}"/>`).join('')}</EntityType>`).join('')}<EntityContainer Name="C"><FunctionImport Name="getExpandedDynamicGroupById"><Parameter Name="groupId" Type="Edm.Int64"/></FunctionImport><FunctionImport Name="getUsersByDynamicGroup"><Parameter Name="groupId" Type="Edm.Int64"/><Parameter Name="activeOnly" Type="Edm.Boolean"/></FunctionImport></EntityContainer></Schema></edmx:DataServices></edmx:Edmx>`;
test.before(async()=>{browser=await chromium.launch({headless:true,executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'});page=await browser.newPage();await page.route('**/*',r=>r.fulfill({status:200,contentType:'text/html',body:'<html><body>Synthetic offline test</body></html>'}));await page.goto('https://dev.invalid');});
test.after(async()=>{if(browser)await browser.close();});
test.beforeEach(async()=>{await page.evaluate(script);});
test('Real DOMParser accepts complete synthetic metadata',async()=>assert.deepEqual(await page.evaluate(xml=>PGBrowser.checkMetadata(xml),metadata()),{validated:true}));
for(const mutation of ['missingEntity','wrongParameter','missingProperty','wrongType','html'])test('Metadata rejects '+mutation,async()=>{let xml=metadata();if(mutation==='missingEntity')xml=xml.replace('Name="User"','Name="Other"');if(mutation==='wrongParameter')xml=xml.replace('Name="activeOnly" Type="Edm.Boolean"','Name="activeOnly" Type="Edm.String"');if(mutation==='missingProperty')xml=xml.replace('Name="defaultFullName"','Name="Other"');if(mutation==='wrongType')xml=xml.replace('Name="groupID" Type="Edm.Int64"','Name="groupID" Type="Edm.String"');if(mutation==='html')xml='<html>Login page</html>';assert(await page.evaluate(xml=>{try{PGBrowser.checkMetadata(xml);return false}catch{return true}},xml));});
for(const path of ['https://evil.invalid/odata/v2/User','/odata/v2/../upsert','/rest/iam/scim/v2/Groups','https://dev.invalid@evil.invalid/odata/v2/User','https://dev.invalid/odata/v2/User#x','/odata/v2/DeleteUser'])test('URL guard rejects '+path,async()=>assert(await page.evaluate(path=>{try{PGBrowser.urlFor(path,'https://dev.invalid');return false}catch{return true}},path)));
test('Same origin absolute next link is accepted',async()=>assert.equal(await page.evaluate(()=>PGBrowser.urlFor('https://dev.invalid/odata/v2/User?$skiptoken=x','https://dev.invalid').origin),'https://dev.invalid'));
async function dispatch({method='GET',status=200,body={d:{results:[]}},throwNetwork=false,config={},writeBody=null,path='User',repeat=true}){
 return page.evaluate(async opts=>{
  const config={expectedOrigin:'https://dev.invalid',mode:'Execute',devValidated:true,exclusiveWriter:true,...opts.config};let calls=0;
  window.fetch=async(url,options)=>{calls++;window.__options=options;if(opts.throwNetwork)throw Error('synthetic secret');return {status:opts.status,ok:opts.status>=200&&opts.status<300,headers:new Headers(),text:async()=>JSON.stringify(opts.body)}};
  const r={method:opts.method,path:opts.path,write:opts.method==='POST',body:opts.writeBody};const nonce='a'.repeat(32);let result=PGBrowser.dispatch(config,nonce,r);if(opts.repeat)PGBrowser.dispatch(config,nonce,r);
  for(let i=0;result.pending&&i<30;i++){await new Promise(r=>setTimeout(r,10));result=PGBrowser.dispatch(config,nonce,r);}
  return {calls,result,options:window.__options?{credentials:window.__options.credentials,redirect:window.__options.redirect,method:window.__options.method}:null};
 },{method,status,body,throwNetwork,config,writeBody,path,repeat});
}
test('Polling does not dispatch duplicate network reads',async()=>{const r=await dispatch({});assert.equal(r.calls,1);assert.equal(r.result.response.status,200);assert.deepEqual(r.options,{credentials:'same-origin',redirect:'error',method:'GET'});});
test('Network errors return sanitized failures',async()=>{const r=await dispatch({throwNetwork:true});assert.equal(r.calls,1);assert.equal(r.result.response.status,0);assert(!JSON.stringify(r.result).includes('synthetic secret'));});
test('401 response body is not exported',async()=>{const r=await dispatch({status:401,body:{secret:'synthetic-secret'}});assert.equal(r.result.response.body,null);assert(!JSON.stringify(r.result).includes('synthetic-secret'));});
const writeBody={__metadata:{uri:'DynamicGroup'},groupName:'DEMO',groupType:'permission'};
test('POST is never retried on 503',async()=>{const r=await dispatch({method:'POST',status:503,path:'upsert',writeBody});assert.equal(r.calls,1);assert.equal(r.result.response.status,503);});
for(const config of [{mode:'Plan'},{devValidated:false},{exclusiveWriter:false},{expectedOrigin:'https://other.invalid'}])test('Write guard blocks '+JSON.stringify(config),async()=>{const r=await dispatch({method:'POST',path:'upsert',writeBody,config});assert.equal(r.calls,0);assert.equal(r.result.response.status,0);});
test('POST with groupID cannot replace existing group',async()=>{const r=await dispatch({method:'POST',path:'upsert',writeBody:{...writeBody,groupID:'12'}});assert.equal(r.calls,0);});
test('Nonce cannot be reused for different request',async()=>{const r=await page.evaluate(()=>{const c={expectedOrigin:'https://dev.invalid'};window.fetch=()=>new Promise(()=>{});PGBrowser.dispatch(c,'a'.repeat(32),{path:'User',method:'GET',write:false,body:null});return PGBrowser.dispatch(c,'a'.repeat(32),{path:'UserAccount',method:'GET',write:false,body:null});});assert.equal(r.response.code,'TRANSPORT_GUARD');});
test('CSRF fetched in metadata preflight stays browser-local and accompanies synthetic POST',async()=>{
 const r=await page.evaluate(async xml=>{
  const c={expectedOrigin:'https://dev.invalid',mode:'Execute',devValidated:true,exclusiveWriter:true};const seen=[];
  window.fetch=async(url,o)=>{seen.push({url,headers:o.headers});return {status:200,ok:true,headers:new Headers({'x-csrf-token':'synthetic-csrf-token'}),text:async()=>url.endsWith('/$metadata')?xml:JSON.stringify({d:[]})};};
  async function settle(nonce,request){let r=PGBrowser.dispatch(c,nonce,request);for(let i=0;r.pending&&i<30;i++){await new Promise(resolve=>setTimeout(resolve,10));r=PGBrowser.dispatch(c,nonce,request);}return r;}
  const read=await settle('b'.repeat(32),{path:'$metadata',method:'GET',write:false,body:null});
  const write=await settle('c'.repeat(32),{path:'upsert',method:'POST',write:true,body:{__metadata:{uri:'DynamicGroup'},groupName:'DEMO',groupType:'permission'}});
  return {requested:seen[0].headers['X-CSRF-Token']==='Fetch',forwarded:seen[1].headers['X-CSRF-Token']==='synthetic-csrf-token',leaked:JSON.stringify({read,write}).includes('synthetic-csrf-token')};
 },metadata());assert.deepEqual(r,{requested:true,forwarded:true,leaked:false});
});
