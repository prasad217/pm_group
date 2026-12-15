"""Corrupt/mutate copies of the synthetic XLSX to exercise the production PowerShell reader."""
import os,json,subprocess,tempfile,zipfile,xml.etree.ElementTree as E
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
NS='http://schemas.openxmlformats.org/spreadsheetml/2006/main'
T=lambda x:'{'+NS+'}'+x
base=ROOT/'templates/SyntheticPermissionGroups.xlsx'
cases=[]
def change_cell(parts,ref,value,kind='str'):
 d=E.fromstring(parts['xl/worksheets/sheet1.xml']);c=d.find('.//'+T('c')+f'[@r="{ref}"]')
 if c is None:
  row=d.find('.//'+T('row')+f'[@r="{ref[1:]}"]');c=E.SubElement(row,T('c'),r=ref)
 c.clear();c.attrib.update(r=ref,t=kind);E.SubElement(c,T('v')).text=value
 parts['xl/worksheets/sheet1.xml']=E.tostring(d)
def cell_case(name,ref,value,expected,kind='str'):
 cases.append((name,lambda p:change_cell(p,ref,value,kind),expected))
cell_case('duplicate all occurrences','A3','demo_rbp_001','DUPLICATE_WORKBOOK_GROUP')
cell_case('NFKC duplicate','A3','ＤＥＭＯ_ＲＢＰ_001','DUPLICATE_WORKBOOK_GROUP')
for name,ref,v,expect in [('Employee required','C2','','EMPLOYEE_ONLY'),('Dynamic required','D2','Static','DYNAMIC_ONLY'),('Unlocked required','E2','Yes','UNLOCKED_ONLY'),('User category required','F2','Department','USER_CATEGORY_ONLY'),('Exclusion unsupported','H2','Synthetic Employee Three','EXCLUSIONS_UNSUPPORTED'),('Usage restricted','B2','Admin','USAGE_INVALID'),('Members required','G2','','MEMBERS_REQUIRED'),('Name required','A2','','GROUP_NAME_REQUIRED'),('Name length','A2','X'*101,'PHASE1_GROUP_NAME_LIMIT_100'),('Member bound','G2',';'.join('id:X'+str(i) for i in range(501)),'PHASE1_MEMBER_LIMIT_500')]:cell_case(name,ref,v,expect)
cell_case('Numeric member cells rejected','G2','123','TEXT_CELLS_REQUIRED','n')
cell_case('Missing header rejected','A1','Other','EXACT_PERMISSION_HEADERS_REQUIRED')
cell_case('Duplicate header rejected','B1','Group Name','DUPLICATE_HEADER')
cell_case('Comma in employee name preserved','G2','Surname, Synthetic;Second Synthetic','COMMA_PRESERVED')
cell_case('Newline list supported','G2','Synthetic One\nSynthetic Two','TWO_MEMBERS')
def mutate_xml(part,fn):
 def m(p):
  d=E.fromstring(p[part]);fn(d);p[part]=E.tostring(d)
 return m
cases+=[
 ('Hidden row is invalid',mutate_xml('xl/worksheets/sheet1.xml',lambda d:d.find('.//'+T('row')+'[@r="2"]').set('hidden','1')),'HIDDEN_ROW'),
 ('Hidden sheet rejected',mutate_xml('xl/workbook.xml',lambda d:d.find('.//'+T('sheet')).set('state','hidden')),'VISIBLE_SHEET_REQUIRED'),
 ('Formula rejected',mutate_xml('xl/worksheets/sheet1.xml',lambda d:E.SubElement(d.find('.//'+T('c')+'[@r="G2"]'),T('f'))),'FORMULA_IN_PERMISSION_SHEET'),
 ('Merged cells rejected',mutate_xml('xl/worksheets/sheet1.xml',lambda d:E.SubElement(E.SubElement(d,T('mergeCells')),T('mergeCell'),ref='A2:A3')),'MERGED_PERMISSION_CELLS_UNSUPPORTED'),
 ('Missing XML part rejected',lambda p:p.pop('xl/worksheets/sheet1.xml'),'WORKBOOK_PART_MISSING'),
 ('Expanded archive limit',lambda p:p.update({'padding':b'x'*67108865}),'EXPANDED_WORKBOOK_TOO_LARGE')]
with tempfile.TemporaryDirectory(prefix='pg-workbook-') as tmp:
 proc=subprocess.Popen([os.environ['PWSH'],'-NoLogo','-NoProfile','-File',str(ROOT/'tests/rpc.ps1')],stdin=subprocess.PIPE,stdout=subprocess.PIPE,text=True)
 try:
  for i,(name,mutate,expected) in enumerate(cases):
   with zipfile.ZipFile(base) as z:parts={n:z.read(n) for n in z.namelist()}
   mutate(parts);p=Path(tmp)/f'case{i}.xlsx'
   with zipfile.ZipFile(p,'w',zipfile.ZIP_DEFLATED) as z:
    for n,b in parts.items():z.writestr(n,b)
   proc.stdin.write(json.dumps(dict(action='read',path=str(p)))+'\n');proc.stdin.flush();r=json.loads(proc.stdout.readline())
   if expected=='COMMA_PRESERVED':assert r['ok'] and r['result'][0]['members']==['Surname, Synthetic','Second Synthetic'],r
   elif expected=='TWO_MEMBERS':assert r['ok'] and len(r['result'][0]['members'])==2,r
   elif r['ok']:
    assert any(expected in q['errors'] for q in r['result']),r
    if expected=='DUPLICATE_WORKBOOK_GROUP':assert sum(expected in q['errors'] for q in r['result'])==2,r
   else:assert expected in r['error'],r
   print('PASS:',name)
 finally:
  proc.stdin.close();assert proc.wait(timeout=10)==0
print('TOTAL_PASS='+str(len(cases)))
