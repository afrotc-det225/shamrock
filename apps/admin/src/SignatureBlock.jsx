import {SkeletonFields, SkeletonStatus} from "./LoadingSkeleton";
import React,{useEffect,useId,useState} from "react";
import {api} from "./api";
import {Field,Select} from "./components";
import {ProfileField} from "./ProfileField";
import {signatureBlocks,signatureDetails} from "./signature-blocks.mjs";
import "./signature-block.css";

export function WingSignatureBlock({canPrefill}) {
  const [workspace,setWorkspace]=useState(null);
  const [pending,setPending]=useState(canPrefill);
  useEffect(()=>{
    if(!canPrefill) return;
    const controller=new AbortController();
    api("/cadet?section=signature",undefined,{signal:controller.signal}).then(setWorkspace)
      .catch(()=>{}).finally(()=>{if(!controller.signal.aborted) setPending(false);});
    return ()=>controller.abort();
  },[canPrefill]);
  return pending ? <SkeletonStatus label="Loading signature details"><SkeletonFields/></SkeletonStatus> : <SignatureBlock workspace={workspace}/>;
}

export default function SignatureBlock({workspace}) {
  const [defaults]=useState(()=>signatureDetails(workspace));
  const [fields,setFields]=useState(defaults.info);
  const [status,setStatus]=useState("");
  const dutyChoices=useId();
  const blocks=signatureBlocks(fields);
  const set=(key,value)=>{
    setStatus("");
    setFields(previous=>({...previous,[key]:value}));
  };
  function setDuty(value) {
    const known=defaults.duties.find(duty=>duty.title===value);
    setStatus("");
    setFields(previous=>({...previous,dutyTitle:value,...(known ? {officeSymbol:known.code} : {})}));
  }
  async function copy(block,event) {
    const card=event.currentTarget.closest("section");
    try {
      await navigator.clipboard.writeText(block.text);
      setStatus(block.label+" copied.");
    } catch {
      const preview=card.querySelector("pre");
      preview.focus({preventScroll:true});
      const range=document.createRange();
      range.selectNodeContents(preview);
      const selection=window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      setStatus("The block is selected. Use your device’s Copy command.");
    }
  }
  return <div className="signature-workspace">
    <section className="form-section signature-details" aria-label="Signature details">
      <h2>Signature details</h2>
      <div className="form-grid">
        <Field label="Full name, including middle initial" value={fields.fullName} maxLength={160}
          onChange={e=>set("fullName",e.target.value)} autoComplete="name"/>
        <ProfileField field="rank" label="Cadet rank" value={fields.rank} onChange={value=>set("rank",value)}/>
        <Field label="Duty title">
          <input value={fields.dutyTitle} maxLength={160} list={dutyChoices} onChange={e=>setDuty(e.target.value)}
            placeholder="Leave blank if you have no assigned duty title"/>
          <datalist id={dutyChoices}>{defaults.duties.map(duty=><option key={duty.title} value={duty.title}/>)}</datalist>
        </Field>
        <Field label="Office symbol" value={fields.officeSymbol} maxLength={64}
          onChange={e=>set("officeSymbol",e.target.value)} placeholder="Use your Flight’s symbol if your position has none"/>
        <Select label="Phone type" value={fields.phoneType} onChange={value=>set("phoneType",value)}
          options={[{value:"commercial",label:"Commercial"},{value:"dsn",label:"DSN"}]}/>
        <Field label="Phone number" type="tel" value={fields.phone} onChange={e=>set("phone",e.target.value)} autoComplete="tel"/>
        <Field label="Email address" type="email" value={fields.email} onChange={e=>set("email",e.target.value)} autoComplete="email"/>
      </div>
    </section>
    <p role="status" className="signature-status">{status}</p>
    <div className="signature-outputs">
      {blocks.map(block=><section key={block.id} className="form-section signature-output" aria-labelledby={dutyChoices+block.id}>
        <div className="signature-heading">
          <h2 id={dutyChoices+block.id}>{block.label}</h2>
          <button type="button" disabled={block.missing.length>0} onClick={event=>copy(block,event)}
            aria-label={"Copy "+block.label}>Copy</button>
        </div>
        {block.missing.length>0 ? <p>Enter {block.missing.join(", ")} to copy this block.</p>
          : <pre tabIndex={-1}>{block.text}</pre>}
        {block.help && <small>{block.help}</small>}
      </section>)}
    </div>
  </div>;
}
