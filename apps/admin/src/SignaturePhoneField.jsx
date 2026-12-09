import React,{useLayoutEffect,useRef} from "react";
import {Field} from "./components";
import {signaturePhoneDigits,signaturePhoneInput} from "./signature-blocks.mjs";

export default function SignaturePhoneField({value,type,onChange}) {
  const input=useRef(null);
  const cursor=useRef(null);
  const display=signaturePhoneInput(value,type);
  useLayoutEffect(()=>{
    if(cursor.current===null) return;
    let position=0;
    let remaining=cursor.current;
    while(position<display.length && remaining>0) {
      if(/[0-9]/.test(display[position])) remaining--;
      position++;
    }
    input.current.setSelectionRange(position,position);
    cursor.current=null;
  });
  function change(event) {
    const element=event.currentTarget;
    cursor.current=element.value.slice(0,element.selectionStart).replace(/[^0-9]/g,"").length;
    onChange(signaturePhoneDigits(element.value,type));
  }
  function deleteThroughFormatting(event) {
    const backward=event.key==="Backspace";
    if(!backward && event.key!=="Delete") return;
    const {selectionStart:start,selectionEnd:end}=event.currentTarget;
    if(start===null || start!==end) return;
    const adjacent=display[backward ? start-1 : start];
    if(!adjacent || /[0-9]/.test(adjacent)) return;
    const digitsBefore=display.slice(0,start).replace(/[^0-9]/g,"").length;
    const digits=signaturePhoneDigits(display,type);
    const index=backward ? digitsBefore-1 : digitsBefore;
    if(index<0 || index>=digits.length) return;
    event.preventDefault();
    cursor.current=index;
    onChange(digits.slice(0,index)+digits.slice(index+1));
  }
  return <Field label="Phone number">
    <input ref={input} type="tel" inputMode="numeric" autoComplete="tel"
      placeholder={type==="dsn" ? "DSN digits" : "(202) 555-0100"}
      value={display} onChange={change} onKeyDown={deleteThroughFormatting}/>
  </Field>;
}
