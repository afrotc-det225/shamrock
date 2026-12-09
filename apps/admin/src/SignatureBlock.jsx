import React,{useEffect,useId,useRef,useState} from "react";
import {flushSync} from "react-dom";
import {Field,Select} from "./components";
import {ProfileField} from "./ProfileField";
import {api} from "./api";
import SignaturePhoneField from "./SignaturePhoneField";
import {signatureBlocks,signatureDetails,signaturePhoneDigits} from "./signature-blocks.mjs";
import "./signature-block.css";

export default function SignatureBlock({workspace,notify,onMiddleNameSaved}) {
  const [defaults]=useState(()=>signatureDetails(workspace));
  const [fields,setFields]=useState(defaults.info);
  const [renderedAt,setRenderedAt]=useState(()=>new Date());
  const dutyChoices=useId();
  const [middleNameDraft,setMiddleNameDraft]=useState(null);
  const [saveStatus,setSaveStatus]=useState("");
  const timer=useRef(null);
  const latestSave=useRef(null);
  const savedMiddleName=workspace.signatureMiddleName;
  const middleName=middleNameDraft ?? savedMiddleName ?? fields.middleName;
  const signatureFields={...fields,middleName};
  const blocks=signatureBlocks(signatureFields,renderedAt);

  useEffect(()=>()=>clearTimeout(timer.current),[]);

  function saveMiddleName(value) {
    clearTimeout(timer.current);
    timer.current=null;
    if (savedMiddleName===undefined) return;
    const next=value.trim();
    const previous=latestSave.current;
    if (!previous?.failed && next===(previous?.value ?? savedMiddleName)) {
      if (!previous) setSaveStatus("");
      return;
    }
    setSaveStatus("saving");
    const promise=(previous?.promise.catch(()=>{}) ?? Promise.resolve())
      .then(()=>api("/cadet?section=signature",{middleName:next},{keepalive:true}));
    const save={value:next,promise};
    latestSave.current=save;
    promise.then(({middleName:saved})=>{
      onMiddleNameSaved(saved);
      if(latestSave.current===save && timer.current===null)setSaveStatus("saved");
    },()=>{
      if(latestSave.current!==save)return;
      save.failed=true;
      if(timer.current===null)setSaveStatus("error");
    });
  }

  function changeMiddleName(value) {
    setMiddleNameDraft(value);
    setRenderedAt(new Date());
    clearTimeout(timer.current);
    setSaveStatus("");
    if (savedMiddleName!==undefined) timer.current=setTimeout(()=>saveMiddleName(value),650);
  }
  const set=(key,value)=>{
    setRenderedAt(new Date());
    setFields(previous=>({...previous,[key]:value}));
  };
  function setDuty(value) {
    const known=defaults.duties.find(duty=>duty.title===value);
    setRenderedAt(new Date());
    setFields(previous=>({...previous,dutyTitle:value,...(known ? {officeSymbol:known.code} : {})}));
  }
  async function copy(block,event) {
    const card=event.currentTarget.closest("section");
    const now=new Date();
    const text=block.id==="paper" ? signatureBlocks(signatureFields,now).find(item=>item.id===block.id).text : block.text;
    // Keep the selectable preview current when a clipboard fallback is needed after midnight.
    if(text!==block.text) flushSync(()=>setRenderedAt(now));
    try {
      await navigator.clipboard.writeText(text);
      notify(block.label+" copied.");
    } catch {
      const preview=card.querySelector("pre");
      preview.focus({preventScroll:true});
      const range=document.createRange();
      range.selectNodeContents(preview);
      const selection=window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      notify("The block is selected. Use your device’s Copy command.","info");
    }
  }
  return <div className="signature-workspace">
    <section className="form-section signature-details" aria-label="Signature details">
      <div className="signature-heading">
        <h2>Signature details</h2>
        {savedMiddleName!==undefined && <span className="signature-save-status" role="status">
          {saveStatus==="saving" && "Saving middle name…"}
          {saveStatus==="saved" && "Saved middle name"}
          {saveStatus==="error" && <>Couldn’t save middle name. <button type="button" onClick={()=>saveMiddleName(middleName)}>Retry</button></>}
        </span>}
      </div>
      <div className="form-grid">
        <Field label="First name" value={fields.firstName} maxLength={80}
          onChange={e=>set("firstName",e.target.value)} autoComplete="given-name"/>
        <Field label="Middle name or initial" value={middleName} maxLength={80}
          placeholder={savedMiddleName===undefined ? "Optional" : "Optional · saves automatically"}
          onChange={e=>changeMiddleName(e.target.value)} onBlur={e=>saveMiddleName(e.target.value)}
          autoComplete="additional-name"/>
        <Field label="Last name" value={fields.lastName} maxLength={80}
          onChange={e=>set("lastName",e.target.value)} autoComplete="family-name"/>
        <ProfileField field="rank" label="Cadet rank" value={fields.rank} onChange={value=>set("rank",value)}/>
        <Field label="Duty title">
          <input value={fields.dutyTitle} maxLength={160} list={dutyChoices} onChange={e=>setDuty(e.target.value)}
            placeholder="Leave blank if you have no assigned duty title"/>
          <datalist id={dutyChoices}>{defaults.duties.map(duty=><option key={duty.title} value={duty.title}/>)}</datalist>
        </Field>
        <Field label="Office symbol" value={fields.officeSymbol} maxLength={64}
          onChange={e=>set("officeSymbol",e.target.value)} placeholder="Use your Flight’s symbol if your position has none"/>
        <Select label="Phone type" value={fields.phoneType} onChange={value=>setFields(previous=>{
          const digits=signaturePhoneDigits(previous.phone,previous.phoneType);
          const phone=value==="dsn" && digits.length===11 ? digits.slice(1) : digits;
          return {...previous,phoneType:value,phone};
        })}
          options={[{value:"commercial",label:"Commercial"},{value:"dsn",label:"DSN"}]}/>
        <SignaturePhoneField value={fields.phone} type={fields.phoneType} onChange={value=>set("phone",value)}/>
        <Field label="Email address" type="email" value={fields.email} onChange={e=>set("email",e.target.value)} autoComplete="email"/>
      </div>
    </section>
    <div className="signature-outputs">
      {blocks.map(block=><section key={block.id} className="form-section signature-output" aria-labelledby={dutyChoices+block.id}>
        <div className="signature-heading">
          <h2 id={dutyChoices+block.id}>{block.label}</h2>
          <button type="button" disabled={block.missing.length>0} onClick={event=>copy(block,event)}
            aria-label={"Copy "+block.label}>Copy</button>
        </div>
        {block.missing.length>0 ? <p>Enter {block.missing.join(", ")} to copy this block.</p>
          : <pre tabIndex={-1}>{block.text}</pre>}
      </section>)}
    </div>
  </div>;
}
