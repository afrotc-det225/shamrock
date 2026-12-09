import React,{useEffect,useId,useState} from "react";
import {api} from "./api";
import {Field,Select} from "./components";
import {ProfileField} from "./ProfileField";
import SignaturePhoneField from "./SignaturePhoneField";
import {inferredTypistInitials,signatureBlocks,signatureDetails,signaturePhoneDigits} from "./signature-blocks.mjs";
import "./signature-block.css";

export function WingSignatureBlock({canPrefill,notify}) {
  const [workspace,setWorkspace]=useState(null);
  const [pending,setPending]=useState(canPrefill);
  useEffect(()=>{
    if(!canPrefill) return;
    const controller=new AbortController();
    api("/cadet?section=signature",undefined,{signal:controller.signal}).then(setWorkspace)
      .catch(()=>{}).finally(()=>{if(!controller.signal.aborted) setPending(false);});
    return ()=>controller.abort();
  },[canPrefill]);
  return pending ? <p role="status">Loading signature details…</p> : <SignatureBlock workspace={workspace} notify={notify}/>;
}

export default function SignatureBlock({workspace,notify}) {
  const [defaults]=useState(()=>signatureDetails(workspace));
  const [fields,setFields]=useState(defaults.info);
  const dutyChoices=useId();
  const blocks=signatureBlocks(fields);
  const set=(key,value)=>{
    setFields(previous=>({...previous,[key]:value}));
  };
  function setDuty(value) {
    const known=defaults.duties.find(duty=>duty.title===value);
    setFields(previous=>({...previous,dutyTitle:value,...(known ? {officeSymbol:known.code} : {})}));
  }
  async function copy(block,event) {
    const card=event.currentTarget.closest("section");
    try {
      await navigator.clipboard.writeText(block.text);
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
      <h2>Signature details</h2>
      <div className="form-grid">
        <Field label="First name" value={fields.firstName} maxLength={80}
          onChange={e=>set("firstName",e.target.value)} autoComplete="given-name"/>
        <div>
          <Field label="Middle name or initial" value={fields.middleName} maxLength={80} disabled={fields.noMiddleName}
            onChange={e=>set("middleName",e.target.value)} autoComplete="additional-name"/>
          <label className="signature-no-middle"><input type="checkbox" checked={fields.noMiddleName}
            onChange={e=>set("noMiddleName",e.target.checked)}/> I don’t have a middle name</label>
        </div>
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
        {block.id==="paper" && <div className="signature-paper-fields">
          <Field label="Typist’s initials" value={fields.typistInitials} maxLength={16}
            placeholder={inferredTypistInitials(fields) || "Enter initials"}
            onChange={e=>set("typistInitials",e.target.value)}/>
          <Field label="Paper date" type="date" value={fields.paperDate} onChange={e=>set("paperDate",e.target.value)}/>
        </div>}
        {block.missing.length>0 ? <p>Enter {block.missing.join(", ")} to copy this block.</p>
          : <pre tabIndex={-1}>{block.text}</pre>}
        {block.help && <small>{block.help}</small>}
      </section>)}
    </div>
  </div>;
}
