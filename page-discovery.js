function ExecuteScript() {
  const out = {frames: [], controls: [], categories: []};
  function scan(doc, path) {
    for (const el of doc.querySelectorAll('input,select,button,textarea,[role="button"],[role="combobox"]')) {
      if (!el.getClientRects().length || el.type === 'hidden' || el.type === 'password') continue;
      const label = (el.labels ? Array.from(el.labels).map(x=>x.textContent.trim()).join(' ') : '') || el.getAttribute('aria-label') || (el.tagName==='BUTTON' ? el.textContent.trim() : '');
      out.controls.push({frame:path,tag:el.tagName,id:el.id,name:el.name||'',type:el.type||'',label,disabled:!!el.disabled});
      if (el.tagName==='SELECT' && Array.from(el.options).some(o=>o.text.trim()==='User')) out.categories.push({frame:path,id:el.id,name:el.name,options:Array.from(el.options).map(o=>({label:o.text.trim(),key:o.value}))});
    }
    Array.from(doc.querySelectorAll('iframe,frame')).forEach((f,i)=>{
      const p=path+'.'+i;
      try { if(f.contentDocument) scan(f.contentDocument,p); else out.frames.push({frame:p,accessible:false}); } catch {out.frames.push({frame:p,accessible:false});}
    });
  }
  scan(document,'top');
  return JSON.stringify(out);
}
