function ExecuteScript() {
  // Configure these only after running page-discovery.js in approved DEV.
  const config = {
    expectedOrigin: "",
    framePath: "top",
    groupNameSelector: "",
    categorySelector: "",
    expectedCategoryLabel: "User",
    groupName: "DEMO_RBP_001",
    mode: "inspect" // change to draft only after confirming controls
  };
  try {
    if (!config.expectedOrigin || location.origin !== config.expectedOrigin)
      throw new Error("Set and verify exact authorized DEV origin");
    let doc = document;
    const parts = config.framePath.split(".");
    if(parts.shift() !== "top") throw new Error("Invalid frame path");
    for(const part of parts) {
      if(!/^\d+$/.test(part)) throw new Error("Invalid frame index");
      const frame=doc.querySelectorAll("iframe,frame")[Number(part)];
      if(!frame || !frame.contentDocument) throw new Error("Frame unavailable");
      doc=frame.contentDocument;
    }
    function unique(selector) {
      if(!selector) throw new Error("Selector missing");
      const matches=Array.from(doc.querySelectorAll(selector)).filter(e=>e.getClientRects().length);
      if(matches.length!==1 || matches[0].disabled || matches[0].readOnly) throw new Error("Control not uniquely writable");
      return matches[0];
    }
    const name=unique(config.groupNameSelector);
    const category=unique(config.categorySelector);
    if(name.tagName!=="INPUT" || category.tagName!=="SELECT") throw new Error("Unexpected controls");
    const options=Array.from(category.options).filter(o=>o.text.trim()===config.expectedCategoryLabel && !o.disabled);
    if(options.length!==1) throw new Error("User category ambiguous or unavailable");
    if(config.mode==="inspect") return JSON.stringify({status:"CONTROLS_READY",categoryKey:options[0].value});
    if(config.mode!=="draft" || !/^DEMO_RBP_[A-Za-z0-9_]+$/.test(config.groupName)) throw new Error("Only named DEMO drafts supported");
    if(name.value.trim() && name.value!==config.groupName) throw new Error("Refusing to overwrite existing name");
    const w=doc.defaultView;
    function set(el,prototype,value) {
      Object.getOwnPropertyDescriptor(prototype,"value").set.call(el,value);
      el.dispatchEvent(new w.Event("input",{bubbles:true}));
      el.dispatchEvent(new w.Event("change",{bubbles:true}));
    }
    set(name,w.HTMLInputElement.prototype,config.groupName);
    set(category,w.HTMLSelectElement.prototype,options[0].value);
    if(name.value!==config.groupName || category.value!==options[0].value) throw new Error("Draft readback mismatch");
    return JSON.stringify({status:"PARTIAL_DRAFT_READY",message:"Name and category only; members and save remain manual"});
  } catch(e) {return JSON.stringify({status:"BLOCKED",message:e.message});}
}
