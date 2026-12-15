"""Run reproducible offline checks. Set NODE (20+), PWSH, CHROME_PATH and optional SR_REFERENCE."""
import os,sys,json,subprocess,time,re
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
node=os.environ.get('NODE','node');ps=os.environ.get('PWSH')
if not ps:raise SystemExit('Set PWSH to a PowerShell executable')
checks=[
 ('engine',[node,'--test','--test-reporter=tap',str(ROOT/'tests/engine.test.cjs')]),
 ('browser',[node,'--test','--test-reporter=tap',str(ROOT/'tests/browser.test.cjs')]),
 ('powershell_state',[ps,'-NoLogo','-NoProfile','-File',str(ROOT/'tests/state.tests.ps1')]),
 ('workbook_negative',[sys.executable,str(ROOT/'tests/workbook_test.py')]),
 ('integration',[node,str(ROOT/'tests/integration.cjs')]),
 ('embedded_pages',[sys.executable,str(ROOT/'tests/validate_pages.py')])]
subprocess.run([sys.executable,str(ROOT/'build.py')],check=True)
results=[]
for name,cmd in checks:
 start=time.perf_counter();r=subprocess.run(cmd,capture_output=True,text=True);output=r.stdout+r.stderr
 entry={'check':name,'status':'PASS' if r.returncode==0 else 'FAIL','seconds':round(time.perf_counter()-start,3)}
 if name in ('engine','browser'):
  for k in ('tests','pass','fail','skipped'):
   m=re.search(r'^# '+k+r' (\d+)',output,re.M)
   if m:entry[k]=int(m[1])
 elif name in ('powershell_state','workbook_negative'):
  m=re.search(r'TOTAL_PASS=(\d+)',output)
  if m:entry['assertions']=int(m[1])
 elif r.returncode==0:entry['detail']=json.loads(r.stdout.strip())
 results.append(entry);print(name,entry['status'],flush=True)
 if r.returncode:print(output[-12000:]);break
summary={'scope':'Offline synthetic tests only. Read-only DEV findings supplied by requester; no live SAP execution by the test runner or Windows PAD import.','runtimes':{'node':subprocess.check_output([node,'--version'],text=True).strip(),'powershell':subprocess.check_output([ps,'-NoLogo','-NoProfile','-Command','$PSVersionTable.PSVersion.ToString()'],text=True).strip()},'checks':results,'nativePADImport':'NOT_RUN','windowsPowerShell51Runtime':'NOT_RUN','liveSAP':'NOT_RUN','liveCreation':'NOT_VALIDATED','populatedExclusionsDEV':'PENDING_POSITIVE_CONTROL','devReadDiagnostics':'CONFIRMED_BY_REQUESTER','originalWorkbook':'UNAVAILABLE_USER_AUTHORIZED_SYNTHETIC'}
(ROOT/'results').mkdir(exist_ok=True);(ROOT/'results/offline-tests.json').write_text(json.dumps(summary,indent=2)+'\n')
if len(results)!=len(checks) or any(r['status']!='PASS' for r in results):raise SystemExit(1)
