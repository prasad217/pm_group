"""Generate the five PAD clipboard pages. Python is a development dependency only."""
from pathlib import Path
import hashlib
ROOT=Path(__file__).resolve().parent
src=lambda n:(ROOT/'src'/n).read_text(encoding='utf-8-sig')
def literal(s):
    if "'''" in s: raise ValueError('Unsupported triple quote in script')
    return "$'''"+s.replace('\\','\\\\').replace('%','%%')+"'''"
def embed(s,variables=()):
    s=literal(s)
    for v in variables:s=s.replace('%%'+v+'%%','%'+v+'%')
    return s
def ps(s,out):
    return 'Scripting.RunPowershellScript Script: '+embed(s,['ConfigB64','FrameB64','TickB64'])+' ScriptOutput=> '+out+' ScriptError=> ScriptError\n'+"IF ScriptError <> $'''''' THEN\n    EXIT Code: 1 ErrorMessage: ScriptError\nEND\n"
def js(s,out):return 'WebAutomation.ExecuteJavascript BrowserInstance: Browser Javascript: '+embed(s,['FrameB64','RequestB64'])+' Result=> '+out+'\n'
codec="function decode(s){return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s),c=>c.charCodeAt(0))));}function encode(v){return btoa(unescape(encodeURIComponent(JSON.stringify(v))));}"
settings="""# Configure this Main action locally. Never commit real tenant or workbook settings.
$config=@{
 workbookPath=''
 sheetName='Permission Groups'
 expectedOrigin=''
 mode='Plan'
 referenceGroupId=''
 exclusionReferenceGroupId=''
 exclusionReferenceUserIds=@()
 devValidated=$false
 exclusiveWriter=$false
 reportsRoot=(Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'SFPermissionGroups')
 resumeCheckpoint=''
 priorWorkerStopped=$false
}
[Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -InputObject $config -Compress)))
"""
main=ps(settings,'ConfigB64')+"""CALL WorkbookReader
IF Boot['status'] <> $'''READY''' THEN
    EXIT Code: 1 ErrorMessage: BootJson
END
SET FrameB64 TO Boot['frameB64']
SET Origin TO Boot['origin']
WebAutomation.LaunchChrome.AttachToChromeByUrl TabUrl: Origin AttachTimeout: 30 BrowserInstance=> Browser
SET Finished TO False
LOOP EngineCycle FROM 1 TO 100000 STEP 1
    CALL Library
    CALL ReportEngine
    SET FrameB64 TO Control['frameB64']
    IF Control['status'] = $'''REQUEST''' THEN
        SET RequestB64 TO Control['requestB64']
        CALL PermissionGroupEngine
        CALL ReportEngine
        SET FrameB64 TO Control['frameB64']
    ELSE
        IF Control['status'] <> $'''CONTINUE''' THEN
            SET Finished TO True
            EXIT LOOP
        END
    END
END
IF Finished = False THEN
    EXIT Code: 1 ErrorMessage: $'''Cycle limit reached. Inspect local checkpoint and reconcile before resuming.'''
END
IF Control['status'] = $'''HALTED''' THEN
    EXIT Code: 1 ErrorMessage: ControlJson
END
IF Control['hasFailures'] = True THEN
    EXIT Code: 1 ErrorMessage: ControlJson
END
Display.ShowMessageDialog.ShowMessage Title: $'''Permission Group execution result''' Message: ControlJson Icon: Display.Icon.None Buttons: Display.Buttons.OK DefaultButton: Display.DefaultButton.Button1 IsTopMost: True ButtonPressed=> ButtonPressed
"""
(ROOT/'Main.txt').write_text(main)
bootstrap=src('workbook.ps1')+'\n'+src('state.ps1')+"\n$config=ConvertFrom-PGB64 '%ConfigB64%';try {Invoke-PGBootstrap $config|ConvertTo-Json -Depth 100 -Compress}catch{$code=$_.Exception.Message;$dir='';try{$dir=Write-PGBootFailure $config $code}catch{};@{status='BLOCKED';code=$code;runDir=$dir}|ConvertTo-Json -Compress}\n"
(ROOT/'WorkbookReader.txt').write_text(ps(bootstrap,'BootJson')+'Variables.ConvertJsonToCustomObject Json: BootJson CustomObject=> Boot\n')
build=hashlib.sha256((src('engine.js')+src('browser.js')).encode()).hexdigest()
install="if(window.__PGBuild!=='"+build+"'){\n"+src('engine.js')+'\n'+src('browser.js')+"\nwindow.__PGBuild='"+build+"';}\n"
engine='function ExecuteScript(){\n'+install+codec+"\nconst f=decode('%FrameB64%');try{PGBrowser.guard(f.config);return encode(PGEngine.tick(f));}catch(e){return encode({kind:'OUTCOME',frame:f,outcome:{status:'BROWSER_BLOCKED',code:'WRONG_ORIGIN_OR_RUNTIME',halt:true}});}\n}"
(ROOT/'Library.txt').write_text(js(engine,'TickB64'))
poll='function ExecuteScript(){\n'+install+codec+"\nconst f=decode('%FrameB64%'),p=decode('%RequestB64%');const result=PGBrowser.dispatch(f.config,p.nonce,p.request);if(result.pending)return JSON.stringify({pending:true,tickB64:''});const tickB64=encode({kind:'RECEIPT',nonce:p.nonce,response:result.response});return JSON.stringify({pending:false,tickB64});\n}"
timeout='function ExecuteScript(){'+codec+"const p=decode('%RequestB64%');return encode({kind:'RECEIPT',nonce:p.nonce,response:{status:0,body:null,code:'PAD_POLL_TIMEOUT'}});}" 
dispatch=js(timeout,'TickB64')+'LOOP PollIndex FROM 1 TO 240 STEP 1\n'
dispatch+='    '+js(poll,'PollJson')
dispatch+="""    Variables.ConvertJsonToCustomObject Json: PollJson CustomObject=> Poll
    IF Poll['pending'] = False THEN
        SET TickB64 TO Poll['tickB64']
        EXIT LOOP
    END
    WAIT 0.2
END
"""
(ROOT/'PermissionGroupEngine.txt').write_text(dispatch)
report=src('state.ps1')+"\nInvoke-PGTick '%FrameB64%' '%TickB64%' | ConvertTo-Json -Depth 100 -Compress\n"
(ROOT/'ReportEngine.txt').write_text(ps(report,'ControlJson')+'Variables.ConvertJsonToCustomObject Json: ControlJson CustomObject=> Control\n')
print('Generated Main, WorkbookReader, Library, PermissionGroupEngine, ReportEngine')
