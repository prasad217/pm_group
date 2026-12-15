"""Static clipboard structure, embedded-source equivalence and script parsing, not a PAD import test."""
import os,re,json,subprocess,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
PAGES={'Main','WorkbookReader','Library','PermissionGroupEngine','ReportEngine'}
refs=Path(os.environ['SR_REFERENCE']) if os.environ.get('SR_REFERENCE') else None
allowed={'Scripting.RunPowershellScript','WebAutomation.ExecuteJavascript','Variables.ConvertJsonToCustomObject','WebAutomation.LaunchChrome.AttachToChromeByUrl','Display.ShowMessageDialog.ShowMessage'}
assert {p.stem for p in ROOT.glob('*.txt')}==PAGES
if refs:
 reference='\n'.join(p.read_text() for p in refs.glob('*.txt'))
 for a in allowed:assert a in reference,a
scripts=[]
with tempfile.TemporaryDirectory(prefix='pg-embedded-') as tmp:
 tmp=Path(tmp);parser=tmp/'parse.ps1';parser.write_text("param([string]$Path)\n$e=$null;$t=$null;[void][Management.Automation.Language.Parser]::ParseFile($Path,[ref]$t,[ref]$e);if($e.Count){$e|Format-List;exit 1}")
 for p in sorted(ROOT.glob('*.txt')):
  text=p.read_text();stripped=re.sub(r"\$'''[\s\S]*?'''",'LITERAL',text)
  assert set(re.findall(r'^\s*CALL (\w+)',stripped,re.M))<=PAGES
  actions=set(re.findall(r'^\s*([A-Z]\w*(?:\.\w+)+) ',stripped,re.M));assert actions<=allowed,(p,actions-allowed)
  stack=[]
  for line in stripped.splitlines():
   op=line.strip().split(' ')[0]
   if op in ('IF','LOOP'):stack.append(op)
   elif op=='END':assert stack,(p,line);stack.pop()
  assert not stack,p
  leftovers=re.sub(r"%%|%(?:ConfigB64|FrameB64|TickB64|RequestB64)%",'',text);assert '%' not in leftovers,p
  for n,m in enumerate(re.finditer(r"(Scripting\.RunPowershellScript Script:|WebAutomation\.ExecuteJavascript BrowserInstance: Browser Javascript:) \$'''([\s\S]*?)'''",text)):
   code=m[2].replace('\\\\','\\').replace('%%','%')
   for v in ['ConfigB64','FrameB64','TickB64','RequestB64']:code=code.replace('%'+v+'%','e30=')
   kind='ps1' if m[1].startswith('Scripting') else 'js';path=tmp/(p.stem+str(n)+'.'+kind);path.write_text(code)
   if p.stem=='WorkbookReader':
    for source in ['workbook.ps1','state.ps1']:assert (ROOT/'src'/source).read_text(encoding='utf-8-sig') in code
   if p.stem=='ReportEngine':assert (ROOT/'src/state.ps1').read_text(encoding='utf-8-sig') in code
   if p.stem in ('Library','PermissionGroupEngine') and '__PGBuild' in code:
    for source in ['engine.js','browser.js']:assert (ROOT/'src'/source).read_text(encoding='utf-8-sig') in code
   cmd=[os.environ.get('NODE','node'),'--check',str(path)] if kind=='js' else [os.environ['PWSH'],'-NoLogo','-NoProfile','-File',str(parser),str(path)]
   r=subprocess.run(cmd,text=True,capture_output=True);assert r.returncode==0,(p,r.stdout,r.stderr);scripts.append(dict(page=p.stem,language=kind,status='PASS'))
print(json.dumps(dict(pages=5,embeddedScripts=scripts,actionNamesMatchedReference=bool(refs),nativePADImport='NOT_RUN')))
