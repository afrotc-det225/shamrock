import SignatureBlock from "./SignatureBlock";
import {PageSkeleton, SkeletonStatus, SkeletonTable} from "./LoadingSkeleton";
import React, { useEffect, useState, useRef, useMemo, useId } from "react";
import WorkspaceNotice, { useWorkspaceNotice } from "./WorkspaceNotice";
import { compareCadetsForDisplay } from "../../../packages/domain/src/cadet-display-order";
import { api, logout, eventTypes } from "./api";
import { Drawer, Empty, Field, Heading, Select, Status, Table } from "./components";
import Excusals from "./Excusals";
import {usePhone} from "./use-phone";
import {eventZone} from "./time";
import {pageFromUrl, workspaceFromUrl, writePageUrl} from "./page-url";
import { ProfileField } from "./ProfileField";
import { DirectoryPhoto } from "./DirectoryPhoto";
import WorkspaceShell, {PageLink} from "./WorkspaceShell";
import { changeView, previewEnded, previewUnavailable, viewAsStatus } from "./ViewAs";
import { retryWorkspaceRequest } from "./workspace-retry";
import {schoolForEmail} from "../../../packages/domain/src/school-account";
import {pageLabel, personalHome, personalPages} from "./site-navigation";
import {SignInHelp} from "./SignInHelp";
import { ArrowLeft, ExternalLink, Plus, Settings, X } from "lucide-react";
import { attendanceMeanings } from "./AttendanceMatrix";
import {loadReportDraft, restoreSelections, rosterSignature} from "./report-draft";
import {Overview} from "./Secondary";
import CadetDirectory from "./CadetDirectory";
import { cellStyle, yearColors, rateStyle } from "./roster-colors";
import ContactCard from "./ContactCard";
import { FlightAttendance, FlightContactName } from "./FlightHome";
import { calculateAttendanceCredit } from "../../../packages/domain/src/frontend-reporting";
import { hasDecisionNote } from "./attendance-events.mjs";
import { ATTENDANCE_CODES } from "../../../packages/domain/src/index";
import { selfServiceRoles } from "../../../packages/domain/src/flight-roles";
import { AS_YEARS } from "../../../packages/domain/src/admin";

const eventDate = new Intl.DateTimeFormat("en-US", {timeZone:eventZone, month:"short", day:"numeric", year:"numeric"});
const fields = [
  ["firstName", "First name"],
  ["lastName", "Last name"],
  ["classYear", "Graduation year"],
  ["phone", "Phone", "tel"],
  ["dateOfBirth", "Date of birth", "date"],
  ["dorm", "Residence"],
  ["homeTown", "Hometown"],
  ["homeState", "Home state"],
  ["cipBroadArea", "CIP broad area"],
  ["cipCode", "CIP code"],
  ["afsc", "AFSC"],
  ["photoLink", "Photo link", "url"],
];
const required = new Set([
  "firstName",
  "lastName",
  "classYear",
  "phone",
  "dateOfBirth",
  "homeTown",
  "homeState",
]);
function AccountSettingsButton() {
  return <button type="button" className="profile-account-settings" aria-haspopup="dialog"
    onClick={()=>window.dispatchEvent(new Event("shamrock-account"))}>
    <Settings size={16} aria-hidden="true"/>Account settings
  </button>;
}

function ProfilePhoto({profile, showAccountSettings}) {
  return <div className="profile-identity">
    <DirectoryPhoto value={profile.photoLink} person={profile} personId={null} portrait/>
    <div><h2>{[profile.firstName,profile.lastName].filter(Boolean).join(" ")}</h2>
      {(profile.rank || profile.asYear || profile.university) && <p className="profile-details">
        {profile.rank && <span>{profile.rank}</span>}
        {profile.asYear && <span>{profile.asYear}</span>}
        {profile.university && <span>{profile.university}</span>}
      </p>}
      {profile.email && <p>{profile.email}</p>}
      {showAccountSettings && <AccountSettingsButton/>}
    </div>
  </div>;
}

function Profile({ state, save, disabled, showAccountSettings }) {
  const [form, set] = useState(() => ({
    ...state.profile,
    university: state.profile?.university || (state.registration ? state.school : "") || "",
    asYear: state.profile?.asYear || "",
    flightId: state.profile?.flightId || "",
  }));
  const [step, setStep] = useState(0);
  const register = state.registration,
    pick = (key, value) => set((old) => ({ ...old, [key]: value }));
  const editableFields = register ? fields : [...fields, ["university","University"], ["asYear","AS year"], ["rank","Rank"], ["role","Role"], ["contactEmail","Contact email"]];
  const flight = state.flights.find(f=>f.flightId === form.flightId);
  const roles = flight ? selfServiceRoles(flight.label) : [""];
  const managerRole = !roles.includes(state.profile?.role || "");
  const visible = register
    ? step === 0
      ? fields.slice(0, 5)
      : fields.slice(5)
    : editableFields;
  const groups = [["Contact information", ["firstName","lastName","contactEmail","phone","dateOfBirth","dorm","homeTown","homeState"]], ["Academics and career", ["university","classYear","cipBroadArea","cipCode","afsc"]], ...(!register ? [["Cadet information", ["asYear","rank","role"]]] : []), ...(register ? [["Directory photo", ["photoLink"]]] : [])];
  const changes = Object.fromEntries(
    editableFields
      .map(([k]) => [k, form[k]?.trim() || (k === "dateOfBirth" ? null : "")])
      .filter(([k, v]) => register || (state.profile[k]?.trim() || (k === "dateOfBirth" ? null : "")) !== v),
  );
  const hasChanges = Object.keys(changes).length > 0;
  const stepTitle = useRef(null);
  function changeStep(next) {
    setStep(next);
    stepTitle.current?.focus();
    stepTitle.current?.scrollIntoView({block:"center"});
  }
  function submit(e) {
    e.preventDefault();
    if (register && step === 0) {
      changeStep(1);
      return;
    }
    if (!register && !hasChanges) return;
    save(
      register ? "register" : "profile",
      register
        ? {
            ...changes,
            university: form.university,
            asYear: form.asYear,
            flightId: form.flightId,
          }
        : { changes, version: state.profile.version },
    );
  }
  return (
    <form onSubmit={submit} className="cadet-form profile-form">
      {!register && <div className="profile-header">
        <ProfilePhoto profile={state.profile} showAccountSettings={showAccountSettings}/>
        <fieldset disabled={disabled}><ProfileField field="photoLink" label="Directory photo link"
          original={state.profile.photoLink} value={form.photoLink || ""} onChange={value=>pick("photoLink",value)}/></fieldset>
      </div>}
      {register && <div className="registration-heading">
        <div>
          <h2 ref={stepTitle} tabIndex={-1}>Step {step+1} of 2</h2>
          <p>{step === 0 ? "Fill in every field. If you don’t know your Flight, ask the person who invited you." :
            "Enter your hometown and home state. You can fill in the rest later in My profile."}</p>
        </div>
        {showAccountSettings && <AccountSettingsButton/>}
      </div>}
      <fieldset disabled={disabled && !register}>
        {register && step === 0 && (
          <div className="cadet-fields">
              <ProfileField field="university" label="University" required value={form.university} onChange={v=>pick("university",v)}/>
              <Select
                label="AS year"
                required
                value={form.asYear}
                onChange={(v) => pick("asYear", v)}
                options={[{ value: "", label: "Choose your AS year" }, ...AS_YEARS]}
              />
              <Select
                label="Flight"
                required
                value={form.flightId}
                onChange={(v) => pick("flightId", v)}
                options={[
                  { value: "", label: "Choose your Flight" },
                  ...state.flights.map((f) => ({
                    value: f.flightId,
                    label: f.label,
                  })),
                ]}
              />
          </div>
        )}
        {groups.map(([title, keys]) => {
          const members = visible.filter(([key]) => keys.includes(key));
          return members.length > 0 && <section key={title} className="profile-section"><h3>{title}</h3><div className="cadet-fields">
          {members.map(([key,label]) => <div className="profile-input" data-field={key} data-guide-target={{university:"university",contactEmail:"contact-email"}[key]} key={key}>
            {key === "asYear" ? <Select label={label} value={form.asYear} required onChange={v=>pick(key,v)} options={[{value:"",label:"Choose your AS year"}, ...AS_YEARS]}/> : key === "role" ? <Select label={label} value={form.role || ""} disabled={managerRole || !flight} onChange={v=>pick(key,v)}
              options={[{value:"",label:"No Flight position"}, ...roles.filter(Boolean), ...(managerRole ? [state.profile.role] : [])]}/> : <ProfileField field={key === "contactEmail" ? "email" : key} label={key === "afsc" ? "Air Force Specialty Code (AFSC)" : label}
              broadArea={key === "cipCode" ? form.cipBroadArea : undefined} originalBroadArea={key === "cipCode" ? state.profile?.cipBroadArea : undefined}
              original={state.profile?.[key]} required={required.has(key) && (register || !!state.profile?.[key])}
              value={form[key] || ""} onChange={value=>pick(key,value)}/>}
            {key === "role" && <small>Ask the Directory manager to change a command assignment.</small>}
            {key === "contactEmail" && <small>Other cadets see this address in the directory. To change how you sign in, open Account settings.</small>}
            {key === "cipCode" && <a className="field-resource" href="https://nces.ed.gov/ipeds/cipcode/" target="_blank" rel="noreferrer">Find your major’s CIP code <ExternalLink size={14}/></a>}
            {key === "afsc" && <a className="field-resource" href="https://tmd.texas.gov/Data/Sites/1/media/tmd-jobs/ang-dsg-vacancy/fy26/quarter-3/air-force-officer-classification-directory-afocd-30-april-2025.pdf" target="_blank" rel="noreferrer">Officer classification directory (DAFOCD) <ExternalLink size={14}/></a>}
          </div>)}
        </div>
        </section>;
        })}
      </fieldset>
      <div className="profile-actions">{register && step === 1 && (
        <button type="button" onClick={() => changeStep(0)}>
          Back
        </button>
      )}
      <button
        className="primary"
        disabled={register ? disabled && step === 1 : disabled || !hasChanges}
      >
        {register
          ? step === 0
            ? "Continue"
            : "Create profile"
          : "Save changes"}
      </button></div>
    </form>
  );
}
function EventPicker({events, label, choose, type, setType, eventId, typeLabel="Event type", guideTarget}) {
  return <>
    <Select label={typeLabel} data-guide-target={guideTarget} value={type} onChange={value=>{setType(value);choose("");}} required
      options={[{value:"",label:"Choose an event"},...Object.entries(eventTypes).filter(([key])=>events.some(e=>e.eventType===key)).map(([value,label])=>({value,label}))]}/>
    {type && <Field label={label}><select name="event" value={eventId} onChange={e=>choose(e.target.value)} required disabled={!type}>
      <option value="">{type==="other" ? "Choose an event" : "Choose a training week"}</option>
      {events.filter(e=>e.eventType===type).map(e=><option key={e.eventId} value={e.eventId}>{e.label}</option>)}
    </select></Field>}
  </>;
}
function ExcusalEventPicker({ id, groups, type, value, selected, onChange, selectRef, guideTarget }) {
  const group = groups.find(item => item.type === type);
  const available = event => event.eventId === value?.eventId || !selected.has(event.eventId);
  const typeOptions = groups.filter(item => item !== group).map(item => (
    <option key={item.type} value={`type:${item.type}`} disabled={!item.events.some(available)}>
      {item.label}
    </option>
  ));
  const currentValue = value ? `event:${value.eventId}` : "";
  const prompt = group ? (group.type === "other" ? "Choose an event" : `Choose a week for ${group.label}`)
    : groups.length ? "Choose an event" : "No events available";

  return (
    <div className="excusal-select">
      <select id={id} data-guide-target={guideTarget} required disabled={!groups.length} value={currentValue} ref={selectRef}
        onChange={event => {
          const choice = event.target.value;
          onChange(choice.startsWith("type:")
            ? { type: choice.slice(5), eventId: "" }
            : { type: "", eventId: choice.slice(6) });
        }}>
        <option value={currentValue} disabled hidden>
          {value?.label || prompt}
        </option>
        {group ? (
          <>
            <optgroup label={`${group.label} events`}>
              {group.events.map(item => (
                <option key={item.eventId} value={`event:${item.eventId}`} disabled={!available(item)}>
                  {item.label}
                </option>
              ))}
            </optgroup>
            {typeOptions.length > 0 && <optgroup label="Choose a different event">{typeOptions}</optgroup>}
          </>
        ) : typeOptions}
      </select>
    </div>
  );
}
function ExcusalSubmission({ events, save, disabled, clearReceipt }) {
  const [rows, setRows] = useState([{ id: 0, type: "", eventId: "" }]);
  const fieldId = useId();
  const nextRowId = useRef(1);
  const focusRow = useRef(null);
  const eventsById = new Map(events.map(event => [event.eventId, event]));
  const eventGroups = Object.entries(eventTypes)
    .map(([type, label]) => ({ type, label, events: events.filter(event => event.eventType === type) }))
    .filter(group => group.events.length);
  const selected = new Set(rows.map(row => row.eventId));
  const multiple = rows.length > 1;
  const allSelected = rows.every(row => eventsById.has(row.eventId));
  const canAdd = rows.length < Math.min(events.length, 25);

  function addEvent() {
    const id = nextRowId.current++;
    focusRow.current = id;
    setRows(current => [...current, { id, type: "", eventId: "" }]);
  }

  function removeEvent(index) {
    focusRow.current = (rows[index + 1] || rows[index - 1]).id;
    setRows(current => current.filter(row => row.id !== rows[index].id));
  }

  function submit(event) {
    event.preventDefault();
    if (!allSelected) return;
    const element = event.currentTarget;
    const form = new FormData(element);
    save("excusal", {
      events: rows.map(row => {
        const { eventId, version } = eventsById.get(row.eventId);
        return { eventId, version };
      }),
      outcome: form.get("outcome"),
      reason: form.get("reason"),
    }, () => {
      element.reset();
      setRows([{id:nextRowId.current++, type:"", eventId:""}]);
    });
  }

  return (
    <section className="cadet-compose">
      <h3>Request an excusal</h3>
      <form className="cadet-form" onChange={clearReceipt} onSubmit={submit}>
        <fieldset disabled={disabled}>
          <div className="excusal-event-list">
            {rows.map((row, index) => {
              const label = multiple ? `Event ${index + 1}` : "Event";
              const id = `${fieldId}-${row.id}`;
              return (
                <div className="excusal-event-row" key={row.id}>
                  <label htmlFor={id}>{label}</label>
                  <div className="excusal-event-input">
                    <ExcusalEventPicker id={id} groups={eventGroups} type={row.type}
                      guideTarget={index === 0 ? "excusal-event" : "additional-event"}
                      value={eventsById.get(row.eventId)} selected={selected}
                      selectRef={select => {
                        if (select && focusRow.current === row.id) {
                          select.focus();
                          focusRow.current = null;
                        }
                      }}
                      onChange={choice => setRows(current =>
                        current.map(item => item.id === row.id ? { ...item, ...choice } : item))}/>
                    {index > 0 && (
                      <button type="button" className="remove-excusal-event" aria-label={`Remove event ${index + 1}`}
                        title={`Remove event ${index + 1}`} onClick={() => removeEvent(index)}>
                        <X size={18} aria-hidden="true"/>
                      </button>
                    )}
                    {canAdd && index === 0 && (
                      <button type="button" aria-label="Add event"
                        title="Add event" onClick={addEvent}>
                        <Plus size={18} aria-hidden="true"/>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <Field label="Requested code">
            <div className="excusal-select">
              <select aria-label="Requested code" name="outcome" defaultValue="E">
                <option value="E">E for excused</option>
                <option value="ES">ES for sports</option>
                <option value="MED">MED for medical reasons</option>
                <option value="P">P for present</option>
                <option value="T">T for tardy</option>
              </select>
            </div>
          </Field>
          <Field label="Reason">
            <textarea name="reason" required maxLength={500} />
          </Field>
          <button className="primary" disabled={!allSelected}>Submit</button>
        </fieldset>
      </form>
    </section>
  );
}
function AttendanceCorrectionFields({label, codes, canClear=false, singleLine=false}) {
  const [code,setCode]=useState("");
  function rememberPosition(event) {
    // Safari pans the attendance table behind the fixed correction form.
    // Restore the selected week only if the keyboard shifted the viewport.
    if (!window.matchMedia("(max-width: 640px)").matches) return;
    const top=window.scrollY;
    event.currentTarget.addEventListener("blur",()=>{
      if (window.visualViewport?.offsetTop>0) window.scrollTo({top,behavior:"instant"});
    },{once:true});
  }
  // If every remaining event already has this mark, require a fresh choice.
  if (code && !codes.includes(code) && !(canClear && code==="clear")) setCode("");
  return <>
    <Field label={label}><select name="code" required value={code} onChange={e=>setCode(e.target.value)}>
      <option value="" disabled>Choose a code</option>
      {codes.map(code=><option key={code} value={code}>{code} ({attendanceMeanings[code]})</option>)}
      {canClear && <option value="clear">Clear attendance</option>}
    </select></Field>
    <Field label="Reason">{singleLine ? <input name="reason" required maxLength={500} onFocus={rememberPosition}/> :
      <textarea name="reason" required maxLength={500} onFocus={rememberPosition}/>}</Field>
  </>;
}

function PersonalAttendance({state, flags, save, disabled}) {
  const [selected,setSelected]=useState([]);
  const anchor=useRef(null), touch=useRef(false);
  const [formVersion,resetForm]=useState(0);
  function dismiss(){setSelected([]);anchor.current=null;}
  const events=state.attendance || [];
  const cells=events.map(e=>({effectiveCode:e.code,eligible:true}));
  function credit(list){
    const value=calculateAttendanceCredit(list);
    return <dd style={rateStyle(value.noCountedAttendance ? null : value.percentage)}>{value.noCountedAttendance ? "—" : (value.percentage*100).toFixed(1)+"%"}</dd>;
  }
  function select(event,index,click){
    if(click.shiftKey && anchor.current!==null){
      setSelected(events.slice(Math.min(index,anchor.current),Math.max(index,anchor.current)+1));
    }else if(click.ctrlKey || click.metaKey || (click.detail && (touch.current || click.nativeEvent.pointerType==="touch"))){
      setSelected(old=>old.includes(event)?old.filter(e=>e!==event):[...old,event]);anchor.current=index;
    }else{
      if(selected.length && !selected.includes(event))resetForm(n=>n+1);
      setSelected([event]);anchor.current=index;
    }
  }
  return <section>
    {events.length ? <>
      <dl className="personal-credit" data-guide-target="attendance-credit"><div><dt>Overall</dt>{credit(cells)}</div>
        <div><dt>LLAB</dt>{credit(cells.filter((_,i)=>events[i].eventType==="llab"))}</div></dl>
      <table className="personal-events" aria-label="Attendance"><thead><tr><th>Event</th><th>Attendance</th></tr></thead>
      <tbody>{events.map((event,i)=><tr key={event.eventId}><th scope="row">{event.label}</th><td className="personal-mark" data-mark={event.code || ""}>
        <button type="button" data-event={event.eventId} data-guide-target="attendance-mark" disabled={disabled} aria-pressed={selected.includes(event)}
          aria-label={event.label+", "+(event.code?event.code+", ":"")+(attendanceMeanings[event.code] || "Unmarked")+", request correction"}
          onKeyDown={key=>{
            if(!["ArrowDown","ArrowUp"].includes(key.key))return;
            const next=i+(key.key==="ArrowDown"?1:-1);
            const button=key.currentTarget.closest("tbody").rows[next]?.querySelector("button");
            if(!button)return;
            key.preventDefault();button.focus();
            if(key.shiftKey){if(anchor.current===null)anchor.current=i;select(events[next],next,key);}
          }}
          onPointerDown={e=>{touch.current=e.pointerType==="touch";}}
          onPointerCancel={()=>{touch.current=false;}}
          onClick={click=>{select(event,i,click);touch.current=false;}}>{event.code && <strong>{event.code} </strong>}{attendanceMeanings[event.code] || "Unmarked"}</button>
        {event.needsReview && <small>Needs review</small>}</td></tr>)}</tbody></table>
    </> : <Empty>No attendance events for this semester.</Empty>}
    {selected.length>0 && <Drawer title="Request correction" bottomSheet onClose={dismiss}><form key={formVersion} className="cadet-form" onSubmit={e=>{
      e.preventDefault();
      const fields=new FormData(e.currentTarget), code=fields.get("code");
      const requests=selected.filter(event=>event.code!==code).map(event=>({
        eventId:event.eventId,eventVersion:event.version,baseVersion:event.baseVersion,code,detail:fields.get("reason")
      }));
      if(requests.length)save("flag",requests,dismiss);
    }}><h2>{new Intl.ListFormat("en").format(selected.map(event=>event.label))}</h2>
      <AttendanceCorrectionFields label="Requested code" codes={ATTENDANCE_CODES.filter(code=>selected.some(event=>event.code!==code))}/>
      <button className="primary" disabled={disabled}>Send for Flight review</button></form></Drawer>}
    {flags.length>0 && <section><h2>My correction requests</h2>{flags.map(a=><article key={a.actionId} className="form-section">
      <h3>{a.event} {a.change && <span className="code-label" data-mark={a.change.code}>{a.change.code}</span>}</h3>
      <p>{a.detail}</p>
      <p>{a.resolution || "Awaiting review"}</p>
    </article>)}</section>}
  </section>;
}

function CorrectionReview({request, flights, save, disabled, mayReview=true, onSaved}) {
  const [decision,setDecision]=useState(null);
  const approving=decision==="Approved";
  const flight=flights.find(f=>f.flightId===request.flightId)?.label;
  const mark=code=>code ? <><strong className="code-label" data-mark={code}>{code}</strong> {attendanceMeanings[code]}</> : "Unmarked";
  const details=<>
    <p><strong>{request.event}</strong>{flight && " for "+flight+" Flight"}</p>
    <p>Current mark: {request.currentCode===undefined ? "Unavailable" : mark(request.currentCode)}</p>
    <p>Requested mark: {mark(request.change.code)}</p>
    <p>{request.detail}</p>
  </>;
  return <>
    <div data-guide-target="correction-detail">{details}</div>
    {mayReview ? <div className="section-actions">
      <button type="button" disabled={disabled} onClick={()=>setDecision("Approved")}>Approve correction</button>
      <button type="button" disabled={disabled} onClick={()=>setDecision("Denied")}>Deny request</button>
    </div> : <p>Awaiting Squadron review</p>}
    {decision && <Drawer title={approving?"Approve this correction?":"Deny this request?"} modal onClose={()=>setDecision(null)}>
      <div className="fields">
        <h3>{request.person}</h3>
        <div>{details}</div>
        <p>{approving ? "This changes the cadet’s attendance for this event." : "The cadet’s attendance will stay the same."}</p>
      </div>
      <footer><div className="actions">
        <button type="button" onClick={()=>setDecision(null)}>Cancel</button>
        <button type="button" className="primary" disabled={disabled} onClick={()=>{
          setDecision(null);
          save("reviewFlag",{parentId:request.actionId,decision},onSaved);
        }}>{approving?"Confirm approval":"Confirm denial"}</button>
      </div></footer>
    </Drawer>}
  </>;
}

function AttendanceReviews({state,save,disabled}) {
  const queue=state.actions.filter(a=>a.change && a.change.squadronId===state.squadronId && !a.resolution);
  return queue.length ? queue.map(a=><section className="form-section" key={a.actionId}>
    <h2>{a.person}</h2>
    <CorrectionReview request={a} flights={state.flights} save={save} disabled={disabled}/>
  </section>) : <Empty className="queue-empty">No attendance corrections awaiting Squadron review.</Empty>;
}
function FlightReport({ state, save, disabled, previewId, onReportChange, clearReceipt, notify }) {
  const phone = usePhone();
  const key = "shamrock.reportDraft.v1." + (previewId ? "preview."+previewId+"." : "") + state.profile.personId;
  const storage = () => previewId ? sessionStorage : localStorage;
  const [draft,setDraft] = useState(()=>loadReportDraft(storage,key));
  const events=state.reportEvents || [];
  const initialEvent=events.find(event=>event.eventId===draft?.eventId);
  const [type,setType]=useState(initialEvent?.eventType || ""), [eventId,setEvent]=useState(initialEvent?.eventId || "");
  // Keep the review the same height while the user changes checkmarks below it.
  const [reviewRows,setReviewRows]=useState(0);
  const reviewing=reviewRows>0;
  const [showAll,setShowAll]=useState(!!initialEvent && draft?.showAll===true);
  const restore=useRef(draft);
  const [details,setDetails]=useState(null), [error,setError]=useState(""), [attempt,retry]=useState(0);
  const [present,setPresent]=useState([]);
  const [search,setSearch]=useState("");
  const event=events.find(e=>e.eventId===eventId);
  function choose(id){
    restore.current=id===draft?.eventId ? draft : null;notify("");
    setEvent(id);setShowAll(id===draft?.eventId && draft?.showAll===true);
    setDetails(null);setError("");setPresent([]);setSearch("");setReviewRows(0);
  }
  useEffect(()=>{
    if(!eventId)return;
    const controller=new AbortController();
    api("/cadet?section="+encodeURIComponent((showAll ? "report-all:" : "report:")+eventId),undefined,{signal:controller.signal})
      .then(v=>{
        if(controller.signal.aborted)return;
        const saved=restore.current;
        if(saved?.eventId===eventId){
          const selection=restoreSelections(saved,v);
          setPresent(selection.present);
          if (selection.changed) notify("The roster changed. Review the names before submitting.", "info");
          restore.current=null;
        }
        const eligible=new Set(v.reportRoster.map(cadet=>cadet.personId));
        setPresent(ids=>ids.filter(id=>eligible.has(id)));
        setDetails(v);
      })
      .catch(e=>{if(!controller.signal.aborted)setError(e.message);});
    return ()=>controller.abort();
  },[eventId,attempt,showAll,notify]);
  const roster=useMemo(()=>[...(details?.reportRoster || [])].sort(compareCadetsForDisplay),[details]);
  const signature=useMemo(()=>details ? rosterSignature(details) : "",[details]);
  const eligible=new Map(roster.map(cadet=>[cadet.personId,cadet]));
  const cadets=showAll ? [...(details?.reportDirectory || [])].sort(compareCadetsForDisplay) : roster;
  const flightLabels=new Map((details?.flights || state.flights).map(f=>[f.flightId,f.label]));
  const groups=new Map();
  const words=search.trim().toLowerCase().split(/[\s,]+/);
  for(const cadet of cadets){
    const name=(cadet.firstName+" "+cadet.lastName).toLowerCase();
    if(!words.every(word=>name.includes(word)))continue;
    const year=cadet.asYear || "Unassigned AS year";
    if(!groups.has(year))groups.set(year,[]);
    groups.get(year).push(cadet);
  }
  const campus=roster[0]?.campus;
  const flight=flightLabels.get(state.profile.flightId);
  function toggleRoster(){
    const extra = present.map(id=>eligible.get(id)).filter(person=>person?.automatic===0);
    if(showAll && extra.length){
      const names = new Intl.ListFormat("en").format(extra.slice(0,3).map(p=>p.firstName+" "+p.lastName));
      notify("Uncheck "+names+(extra.length>3 ? " and "+(extra.length-3)+" more" : "")+
        " before switching back, or stay here to include everyone you checked.", "info");
      return;
    }
    notify("");setDetails(null);setError("");setReviewRows(0);setShowAll(value=>!value);
  }
  function currentDraft(){
    return {eventId,present:[...present].sort(),roster:signature,...(showAll ? {showAll:true} : {})};
  }
  function storeDraft(){
    const next={...currentDraft(),id:crypto.randomUUID()};
    try {
      storage().setItem(key,JSON.stringify(next));
      setDraft(next);notify("");
    } catch {notify("This browser could not save the draft.", "info");}
  }
  function forgetDraft(expected){
    try {
      if(JSON.stringify(loadReportDraft(storage,key))===JSON.stringify(expected))storage().removeItem(key);
      setDraft(loadReportDraft(storage,key));notify("");
    } catch {notify("This browser could not clear the saved draft.", "info");}
  }
  const savedEvent=events.find(e=>e.eventId===draft?.eventId);
  const savedHere=draft && draft.eventId===eventId;
  const matches=savedHere && details && draft.roster===signature && !draft.complete && (draft.showAll===true)===showAll
    && JSON.stringify(draft.present)===JSON.stringify([...present].sort());
  const draftAction = matches ? "Draft saved" : savedHere ? "Save changes" : draft ? "Replace saved draft" : "Save for later";
  const returnLabel = type==="secondary" ? "Roster" : type==="mando" && campus ? "My school" : "My Flight";
  const rosterAction = showAll ? "Return to event roster" : "Show all cadets";
  const shortDraft = matches ? "Draft saved" : draft && !savedHere ? "Replace" : "Save draft";
  const rosterLabel = showAll ? "All active cadets" : type==="secondary" ? "All Flights"
    : type==="mando" && campus ? "All Flights at "+campus : flight ? flight+" Flight" : "Event roster";
  const multipleFlights = new Set(roster.map(person=>person.flightId)).size>1;
  const hasEvent=!!event, hasSearch=!!search.trim(), checkedCount=present.length;
  useEffect(()=>{
    onReportChange({type, campus, showAll, draftAction, shortDraft, hasEvent, hasSearch, checkedCount, reviewing});
  },[type, campus, showAll, draftAction, shortDraft, hasEvent, hasSearch, checkedCount, reviewing, onReportChange]);
  return <section><form className="cadet-form" onChange={clearReceipt} onSubmit={e=>{
    e.preventDefault();
    if(disabled || !event || !roster.length || !present.length)return;
    save("report",{eventId,version:roster[0].version,rosterVersions:Object.fromEntries(details.flights.map(f=>[f.flightId,f.rosterVersion])),
      present:[...present].sort(),completeness:"partial",...(showAll ? {showAll:true} : {})},()=>{
        if(savedHere)forgetDraft(draft);
        choose(""); setType("");
      }, matches ? draft.id : undefined);
  }}>
    {draft && !savedHere && <div className="draft-banner">
      <span title={savedEvent?.label}>Draft for {savedEvent?.label || "an unavailable event"}</span>
      {savedEvent && <button type="button" aria-label="Resume draft" onClick={()=>{
        clearReceipt();setType(savedEvent.eventType);choose(draft.eventId);
      }}>Resume</button>}
      <button type="button" aria-label="Discard draft" onClick={()=>forgetDraft(draft)}>Discard</button>
    </div>}
    <EventPicker guideTarget="report-event" label="Attendance event" {...{events,type,setType,eventId,choose}}/>
    {event && <div className="cadet-inline-actions attendance-report-actions">
      <button className="primary" aria-label="Submit attendance" disabled={disabled || !details || !present.length}>
        <span className="attendance-action-full">Submit attendance</span>
        <span className="attendance-action-short">Submit</span>
      </button>
      <button type="button" data-guide-target="report-draft" aria-label={phone ? shortDraft : draftAction} disabled={disabled || !roster.length || matches} onClick={storeDraft}>
        <span className="attendance-action-full">{draftAction}</span>
        <span className="attendance-action-short">{shortDraft}</span>
      </button>
      <button type="button" data-guide-target="report-roster" aria-label={phone ? (showAll ? returnLabel : "All cadets") : rosterAction} aria-pressed={showAll} disabled={disabled || (!details && !error)} onClick={toggleRoster}>
        <span className="attendance-action-full">{rosterAction}</span>
        <span className="attendance-action-short">{showAll ? returnLabel : "All cadets"}</span>
      </button>
    </div>}
    {error && <p role="alert">{error} <button type="button" onClick={()=>{setError("");retry(n=>n+1);}}>Retry</button></p>}
    {event && !error && (!details || cadets.length>0) && <>
      <div className="report-roster-heading">
        <h2>{rosterLabel}</h2>
        <button type="button" className="text-button" data-guide-target="report-checked" disabled={!checkedCount && !reviewing}
          aria-expanded={reviewing} onClick={()=>setReviewRows(reviewing ? 0 : Math.min(5,checkedCount))}>
          <span aria-live="polite">{checkedCount} checked</span>
        </button>
      </div>
      {reviewing && details && <ul className="report-review" aria-label="Cadets marked present" style={{"--review-rows":reviewRows}}>
        {!checkedCount && <li>No cadets marked present.</li>}
        {roster.filter(person=>present.includes(person.personId)).map(person=>
          <li key={person.personId}>{person.firstName} {person.lastName}
            {(showAll || multipleFlights) && flightLabels.has(person.flightId) && <small>{flightLabels.get(person.flightId)} Flight</small>}
          </li>)}
      </ul>}
      <Field label="Find a cadet"><input type="search" data-guide-target="report-search" disabled={!details} value={search} onChange={e=>setSearch(e.target.value)}
        onKeyDown={e=>{
          // The Search key on a phone must never submit the attendance form.
          if(e.key==="Enter"){e.preventDefault();return;}
          if(e.key==="Escape" && search){e.preventDefault();setSearch("");}
        }}/></Field>
    </>}
    {event && !details && !error && <SkeletonStatus label="Loading event roster"><SkeletonTable columns={2} rows={4}/></SkeletonStatus>}
    {event && details && (cadets.length ? <div className="report-results">
      {!groups.size && <Empty className="roster-no-matches">
        {showAll ? "No matches. Check the spelling or try part of the name." : <>
          {rosterLabel==="Event roster" || type==="secondary" ? "No matches on this roster." : "No matches in "+rosterLabel+"."}{" "}
          <button type="button" className="text-button" onClick={toggleRoster} disabled={disabled}>
            <span className="attendance-action-full">Show all cadets</span>
            <span className="attendance-action-short">All cadets</span>
          </button>
        </>}
      </Empty>}
      {Array.from(groups,([year,people])=><fieldset className="report-checklist" key={year}><legend style={cellStyle(yearColors(year))}>{year}</legend>{people.map(r=><label key={r.personId}>
        <input type="checkbox" disabled={!eligible.has(r.personId)} checked={present.includes(r.personId)} onChange={e=>{
          const checked=e.currentTarget.checked;
          setPresent(ids=>checked ? [...new Set([...ids,r.personId])] : ids.filter(id=>id!==r.personId));
        }}/>
        <span>{r.lastName}, {r.firstName}{showAll && flightLabels.has(r.flightId) &&
          <small className="report-cadet-scope">{flightLabels.get(r.flightId)}</small>}</span></label>)}</fieldset>)}
    </div> : <Empty>No eligible cadets for this event.</Empty>)}
  </form></section>;
}
function Flight({ state, save, disabled }) {
  const [contact,setContact]=useState(null);
  const [correction,setCorrection]=useState(null);
  const [attendanceRevision,refreshAttendance]=useState(0);
  const flight=state.flights.find(f=>f.flightId===state.profile.flightId)?.label;
  return (<>
      <FlightAttendance onSelect={setContact} onCorrect={state.flightCommander ? setCorrection : undefined}
        correction={correction} disabled={disabled} attendanceRevision={attendanceRevision}/>
      <section className="flight-flags"><h2 data-guide-target="flight-flags">Flagged attendance</h2>
      {!state.actions.some(a=>a.kind==="flag" && a.flightId===state.profile.flightId && !a.resolution) && <Empty>No open Flight flags.</Empty>}
      {state.actions
        .filter((a) => a.kind === "flag" && a.flightId===state.profile.flightId && !a.resolution)
        .map((a) => {
          const member=state.roster.find(person=>person.personId===a.personId);
          return <form
            key={a.actionId}
            className="cadet-form"
            onSubmit={(e) => {
              e.preventDefault();
              save("resolve", {
                parentId: a.actionId,
                detail: new FormData(e.currentTarget).get("resolution"),
              });
            }}
          >
            <strong>
              {member ? <FlightContactName person={member} onSelect={setContact}>{a.person}</FlightContactName> : a.person}
            </strong>
            {a.change ? <CorrectionReview request={a} flights={state.flights} save={save} disabled={disabled}
              mayReview={!!member} onSaved={()=>refreshAttendance(n=>n+1)}/> : <>
            <p>{a.event}</p>
            <p>{a.detail}</p>
            <Field label="Resolution">
              <input name="resolution" required maxLength={500} />
            </Field>
            <button disabled={disabled}>Mark reviewed</button></>}
          </form>;
        })}

      </section>
      {contact && <ContactCard contact={contact} flight={flight} onClose={()=>setContact(null)}/>}
      {correction && <Drawer title="Correct attendance" bottomSheet onClose={()=>setCorrection(null)}>
        <form className="cadet-form" onSubmit={e=>{
          e.preventDefault();
          const fields=new FormData(e.currentTarget);
          const {member,event}=correction;
          save("correctAttendance",{personId:member.personId,eventId:event.eventId,
            expectedBaseVersion:member.baseVersion,expectedEventVersion:member.eventVersion,
            code:fields.get("code")==="clear" ? null : fields.get("code"),reason:fields.get("reason").trim()},()=>{
              setCorrection(null);refreshAttendance(n=>n+1);
            });
        }}>
          <h2>{correction.member.lastName}, {correction.member.firstName} for {correction.event.label}</h2>
          <AttendanceCorrectionFields label="Attendance code" codes={ATTENDANCE_CODES.filter(code=>code!==correction.member.code)}
            canClear={!!correction.member.code} singleLine/>
          <button className="primary" disabled={disabled}>Save correction</button>
        </form>
      </Drawer>}
    </>
  );
}
const Resources = React.lazy(()=>import("./Resources"));
const Feedback = React.lazy(()=>import("./Feedback"));
const sectionAuthority = state => JSON.stringify([
  state.profile?.personId, state.linked, state.registration, state.readOnly,
  state.flightCommander, state.squadron, state.profile?.flightId, state.writable,
]);
export default function CadetWorkspace({ session, requireSignIn }) {
  const [loaded, setLoaded] = useState(null),
    [sections, setSections] = useState(() => new Map()),
    [tab, setTab] = useState(() => pageFromUrl("cadet") || personalHome),
    [error, setError] = useState(""),
    [notice, setNotice] = useWorkspaceNotice(),
    [receipt, setReceipt] = useState(null),
    [reportInfo, setReportInfo] = useState(null),
    [busy, setBusy] = useState(false),
    [exiting, setExiting] = useState(false);
  const leaving = useRef(false);
  const pending = useRef(null),
    active = useRef(false),
    preview = !!session.viewAs;
  const section = tab==="Overview" ? "overview" : tab==="Cadets" ? "directory" : tab==="Leadership" ? "leadership" : tab==="Excusals" ? "excusals" : ["My profile","My feedback","Flight assignments"].includes(tab) ? "profile" : tab==="Resources" ? "resources" : tab==="Signature Block" ? "signature" : tab==="Submit attendance" ? "report" : tab==="My attendance" ? "attendance" : "";
  const currentSection=useRef(section);
  currentSection.current=section;
  const [readError,setReadError] = useState(null);
  const [readAttempt,setReadAttempt] = useState(0);
  const exitView = async () => {
    if (leaving.current || active.current) return;
    leaving.current = true;
    setExiting(true);
    setError("");
    try {
      await changeView(null, session.viewAs.entryAuditId);
      location.replace("/overview");
    } catch (e) {
      if (e.code === "SIGN_IN_REQUIRED") requireSignIn();
      else setError("SHAMROCK couldn’t return to your account. Please try Exit view again.");
      leaving.current = false;
      setExiting(false);
    }
  };
  const load = async (signal) => {
    const path="/cadet"+(section?"?section="+section:"");
    const read = () => api(path,undefined,{signal});
    const s = await (preview ? retryWorkspaceRequest(read, signal) : read());
    if (!signal?.aborted && currentSection.current === section) {
      setLoaded(s);
      setSections(previous => {
        const last = previous.values().next().value;
        const next = last && sectionAuthority(last) === sectionAuthority(s) ? new Map(previous) : new Map();
        next.set(section, s);
        return next;
      });
      setReadError(null);
    }
    return s;
  };
  useEffect(() => {
    if (preview && session.viewAs.status !== "ready") return;
    const controller=new AbortController();
    let loading = false;
    const read = async () => {
      if (loading) return;
      loading = true;
      setReadError(null);
      try {
        await load(controller.signal);
      } catch (e) {
        if(controller.signal.aborted || currentSection.current!==section || e.code==="WORKSPACE_SWITCHED") return;
        if (e.status === 401 || e.status === 403 || previewEnded(e)) {
          setLoaded(null);
          setSections(new Map());
        }
        if (e.code === "SIGN_IN_REQUIRED") { requireSignIn(); return; }
        setReadError({section,error:e});
        if (preview && previewEnded(e)) await exitView();
      } finally {
        loading = false;
      }
    };
    read();
    if (preview) window.addEventListener("online",read);
    return () => { controller.abort(); window.removeEventListener("online",read); };
  }, [section, session.viewAs?.status, readAttempt]);
  const cached = sections.get(section);
  const state = cached || loaded;
  const waiting = !cached;
  const sectionError = readError?.section === section ? readError.error : null;
  function confirmSubmission(guide, message) {
    setReceipt({guide, message});
    setNotice(message);
  }
  function clearReceipt() {
    setReceipt(null);
    setNotice("");
  }
  useEffect(() => { setNotice(""); setReceipt(null); if (tab!=="Submit attendance") setReportInfo(null); }, [tab]);
  async function save(kind, fields, done, savedId) {
    if (active.current || leaving.current || !state?.writable || (preview && state?.readOnly !== false)) return;
    active.current = true;
    setBusy(true);
    setError("");
    setNotice("");
    const signature = JSON.stringify([kind, fields]);
    if (pending.current?.signature !== signature)
      pending.current = { signature, actions: (Array.isArray(fields) ? fields : [fields]).map(item=>({kind,fields:item,id:savedId || crypto.randomUUID()})), next:0 };
    const batch=pending.current;
    try {
      while(batch.next<batch.actions.length){
        const action=batch.actions[batch.next];
        await api("/cadet", preview ? {entryAuditId:session.viewAs.entryAuditId, action} : action);
        batch.next++;
      }
      // A successful submission stands even if reloading the request list fails.
      if (kind==="report" || kind==="excusal") {
        pending.current = null;
        if (currentSection.current !== section) return;
        done?.();
        if (kind==="report") {
          const event = state.reportEvents.find(item=>item.eventId===fields.eventId);
          const count = fields.present.length;
          confirmSubmission("report-attendance",
            `You submitted attendance for ${count} ${count===1?"cadet":"cadets"} at ${event?.label || "this event"}.`);
        } else {
          const labels = fields.events.map(e=>state.events.find(item=>item.eventId===e.eventId)?.label);
          const summary = labels.length<=3 && labels.every(Boolean)
            ? new Intl.ListFormat("en").format(labels) : labels.length+" events";
          confirmSubmission("request-excusal", `You requested an excusal for ${summary}.`);
          try { await load(); }
          catch { setError("Your request went through. Refresh My excusals to see it."); }
        }
        return;
      }
      if (currentSection.current === section) await load();
      pending.current = null;
      done?.();
      if (currentSection.current === section) {
        if (kind==="register") setNotice("Your SHAMROCK profile is ready.");
        else if (kind==="reviewFlag") {
          const request=state.actions.find(a=>a.actionId===fields.parentId);
          setNotice("You "+(fields.decision==="Approved"?"approved":"denied")+" the correction for "+request.person+" at "+request.event+".");
        } else if (kind==="decide") {
          const request=state.queue.find(r=>r.requestId===fields.requestId);
          setNotice("You "+fields.decision.toLowerCase()+" the excusal request for "+request.personDisplayName+" at "+request.event+".");
        } else if (kind==="flag") {
          setNotice(fields.length===1 ? "You sent your correction request for Flight review." :
            "You sent "+fields.length+" correction requests for Flight review.");
        } else if (kind==="resolve") setNotice("You marked this request as reviewed.");
        else if (kind==="correctAttendance") setNotice("You updated the cadet’s attendance.");
        else setNotice("Your profile has been updated.");
      }
    } catch (e) {
      setError(batch.next && batch.next<batch.actions.length ? batch.next+" of "+batch.actions.length+" saved. "+e.message : e.message);
    } finally {
      if (batch.next > 0) {
        const current = currentSection.current;
        setSections(previous => previous.has(current) ? new Map([[current, previous.get(current)]]) : new Map());
        if (current !== section) setReadAttempt(n => n + 1);
      }
      active.current = false;
      setBusy(false);
    }
  }
  const flight = state?.flights.find(
    (f) => f.flightId === state.profile?.flightId,
  )?.label;
  const pages = personalPages(state);
  const page = tab==="Flight assignments" && !state?.registration ? tab : pages.find(([title]) => title === tab)?.[0] || pages[0]?.[0];
  useEffect(() => {
    const restore = () => {
      if (workspaceFromUrl() !== "leadership") setTab(pageFromUrl("cadet") || personalHome);
    };
    window.addEventListener("popstate", restore);
    return () => window.removeEventListener("popstate", restore);
  }, []);
  useEffect(() => {
    if (page && !waiting && !sectionError) {
      writePageUrl("cadet",page,true);
      if (tab && tab !== page) setTab(page);
    }
  }, [page, tab, waiting, sectionError]);
  const fallingBack = !!(page && tab && page !== tab);
  const navigate = title => {
    writePageUrl("cadet",title);
    setTab(title);
  };
  const name = [state?.profile?.firstName, state?.profile?.lastName].filter(Boolean).join(" ");
  const role = state?.squadron ? `${state.squadron} Squadron Commander`
    : state?.flightCommander && flight ? `${flight} Flight Commander` : "Cadet";
  const readOnly =
    (preview && state?.readOnly !== false) ||
    !state?.writable ||
    (!preview && !state?.linked && !state?.registration);
  const disabled = busy || readOnly;
  const flags = (state?.actions || []).filter(a => a.kind === "flag" && a.personId === state.profile?.personId);
  const queue = state?.queue || [];
  const list = (state?.squadron || state?.flightCommander) && {
    terms: [{ termId: "current", isCurrent: true }],
    events: [
      ...new Map(
        queue.map((r) => [
          r.eventId,
          {
            eventId: r.eventId,
            label: r.event,
            startAt: r.eventStartAt,
            termId: "current",
            status: "active",
          },
        ]),
      ).values(),
    ],
    flights: state.flights,
    people: [],
    requests: queue.map((r) => ({ ...r, canDecide: Boolean(state.squadron) })),
    access: { capabilities: { fullSnapshot: false } },
  };
  const guides = !preview && state?.profile?.personId && !state.registration ? {
    account:session.guideAccount, legacyAccount:"cadet." + state.profile.personId,
    remoteProgress:session.guideProgress, awaiting:state.awaitingFlight, receipt, onGuideConfirmation:setNotice, reportInfo,
    gates:{flight:!!state.flightCommander,squadron:!!state.squadron,received:!!state.feedback},
    feedbackPath:state.feedback ? "/feedback" : null,
  } : null;
  return (
    <WorkspaceShell session={session} preview={session.viewAs} onExitView={exitView} exitingView={busy || exiting} onSignOut={!preview ? () => logout().catch(e => setError(e.message)) : undefined} workspace="cadet" pages={pages} navigationPending={!state && !sectionError}
      guides={guides} page={state?.registration ? "Create profile" : waiting ? tab || page : page} navigate={navigate} account={state && <>
      {state && !state.writable && !state.awaitingFlight && <small role="status" className="submission-status">Submissions are paused.</small>}
      <p>
        {name && <strong className="account-name">{name}</strong>}
        {role}
      </p>
    </>}>

      {error && <p className="error" role="alert">{error}</p>}
      <WorkspaceNotice notice={notice} onClear={setNotice}/>
      {exiting ? <p role="status">Returning to your workspace…</p>
      : preview && session.viewAs.status !== "ready" ? <p role="status">{viewAsStatus[session.viewAs.status] || "This account cannot be previewed."}</p>
      : sectionError ? (
        !error && <p className="error" role="alert">
          {preview ? previewUnavailable : sectionError.message}{" "}
          {(!preview || !previewEnded(sectionError)) &&
            <button onClick={()=>setReadAttempt(n=>n+1)}>{preview ? "Try again" : "Reload"}</button>}
        </p>
      ) : waiting || fallingBack ? <PageSkeleton page={fallingBack ? page : tab || page} member/> : <>
      {state?.registration && !preview && <SignInHelp/>}
      {state?.registration && !preview && <p className="existing-profile">Already have a SHAMROCK profile? Verify your original school email. <button type="button" onClick={()=>window.dispatchEvent(new Event("shamrock-find-account"))}>Use my existing profile</button></p>}
      {!["Excusals", "Overview", "Cadets", "Leadership"].includes(page) && <Heading title={state?.registration ? "Create profile" : pageLabel(page) || "My workspace"} />}
      {page === "Excusals" && (
        <Excusals
          list={list}
          busy={busy}
          readOnly={readOnly || !state.squadron}
          error={error}
          onDecide={(p, done) =>
            save(
              "decide",
              {
                requestId: p.requestId,
                version: p.expectedVersion,
                decision: p.decision,
                reason: p.reason,
              },
              done,
            )
          }
        />
      )}
      {page==="Overview" && state.overview && <Overview overview={state.overview} memberReport={state.compiled}
        birthdayCalendar={state.birthdayCalendar} birthdayFlights={state.birthdayFlights} birthdaySquadrons={state.birthdaySquadrons}/>}
      {page==="Leadership" && <CadetDirectory rows={state.directory} contacts={state.leadership} organization={state.organization}/>}
      {page==="Cadets" && <CadetDirectory rows={state.directory}/>}
      {page==="Resources" && <React.Suspense fallback={<PageSkeleton page={page} member/>}>
        <Resources items={state.resources} navigate={navigate}/>
      </React.Suspense>}
      {page==="Signature Block" && <>
        <PageLink workspace="cadet" title="Resources" navigate={navigate} className="signature-back">
          <ArrowLeft size={16} aria-hidden="true"/>Back to Resources
        </PageLink>
        <SignatureBlock key={state.profile.personId} workspace={state} notify={setNotice}
          onMiddleNameSaved={middleName=>setSections(previous=>{
            const signature=previous.get("signature");
            if(signature?.profile?.personId!==state.profile.personId)return previous;
            return new Map(previous).set("signature",{...signature,signatureMiddleName:middleName});
          })}/>
      </>}
      {page==="Attendance reviews" && <AttendanceReviews state={state} save={save} disabled={disabled}/>}
      {page==="My feedback" && <React.Suspense fallback={<PageSkeleton page={page} member/>}>
        <Feedback key={state.profile.personId} personId={state.profile.personId} notify={setNotice}/>
      </React.Suspense>}
      {page==="My attendance" && (state.awaitingFlight ?
        <section className="form-section"><h2>Awaiting Flight assignment</h2>
          <p>Attendance and excusals open when you join a Flight.</p>
          <div className="section-actions"><button className="primary" onClick={()=>navigate("Overview")}>Wing overview</button>
            <button onClick={()=>navigate("Leadership")}>Leadership</button>
            <button onClick={()=>setReadAttempt(n=>n+1)}>Refresh</button></div>
        </section> : <PersonalAttendance state={state} flags={flags} save={save} disabled={disabled}/>)}
      {page==="Submit attendance" && <FlightReport notify={setNotice} onReportChange={setReportInfo} clearReceipt={clearReceipt} key={(session.viewAs?.entryAuditId || "self")+state.profile.personId} previewId={session.viewAs?.entryAuditId} state={state} save={save} disabled={disabled}/>}
      {page === "My Flight" && !state.section && (
        <Flight state={state} save={save} disabled={disabled} />
      )}
      {(state?.registration || page === "My profile") && (
        <Profile
          showAccountSettings={session.hosted && !preview}
          key={state.profile?.version || "new"}
          state={state}
          save={save}
          disabled={disabled}
        />
      )}
      {page === "My excusals" && (
        <div className="cadet-requests">
          <section className="form-section">
            <h2>My excusals</h2>
            {!state.requests.length ? (
              <Empty className="queue-empty">No requests this term.</Empty>
            ) : (
              <Table
                className="personal-excusals" headers={["Event", "Code", "Excusal reason", "Status", "Decision reason"]}
              >
                {state.requests.map((r) => (
                  <tr key={r.requestId}>
                    <td>{r.event}{r.eventStartAt && Number.isFinite(Date.parse(r.eventStartAt)) &&
                      <small> on <time dateTime={r.eventStartAt}>{/^\d{4}-\d{2}-\d{2}$/.test(r.eventStartAt) ? r.eventStartAt : eventDate.format(new Date(r.eventStartAt))}</time></small>}</td>
                    <td className="excusal-code personal-mark" data-mark={r.requestedOutcome}>{r.requestedOutcome}</td>
                    <td>{r.reason || "—"}</td>
                    <td>
                      <Status>{r.status}</Status>
                    </td>
                    <td className={hasDecisionNote(r) ? "personal-decision" : "empty-decision"}>
                      {hasDecisionNote(r) ? <>
                        <span className="personal-decision-label" aria-hidden="true">Decision reason</span>
                        <span>{r.decisionReason}</span>
                      </> : "—"}
                    </td>
                  </tr>
                ))}
              </Table>
            )}

          </section>
          <section className="form-section">
            <ExcusalSubmission clearReceipt={clearReceipt} events={state.events} save={save} disabled={disabled}/>
          </section>
        </div>
      )}
      </>}
    </WorkspaceShell>
  );
}
