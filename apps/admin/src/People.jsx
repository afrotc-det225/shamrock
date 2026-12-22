import {pageLabel} from "./site-navigation";
import {useTableZoom} from "./TableZoom";
import {adminColumns, memberColumns, columnLabel, initialColumns, directoryPreferenceKey} from "./directory-columns";
import { ToolbarFilters } from "./ToolbarFilters";
import React, { useState,useEffect,useRef } from "react";
import { Plus, Pencil, Columns3 } from "lucide-react";
import {
  Heading,
  Field,
  Select,
  SearchBox,
  Editor,
  Table,
  Empty,

} from "./components";
import { rosterText } from "./roster-export.mjs";
import { ProfileField } from "./ProfileField";
import { DirectoryPhoto } from "./DirectoryPhoto";
import { ToolbarPopover } from "./ToolbarPopover";
import { cellStyle, flightColors, flightPathColors, profileColorStyle, residenceCategory, yearColors } from "./roster-colors";
import LeadershipChart from "./LeadershipChart";
import { textOrder, alphabetic, compareFlightLabels } from "./RosterViews";
import { api,name, label, years, statuses, profileFields } from "./api";
import { DIRECTORY_FIELDS } from "../../../packages/domain/src/admin";
import { compareAsYearsForDisplay, compareCadetsForDisplay } from "../../../packages/domain/src/cadet-display-order";

const detailFields = new Set(["phone","dorm","homeTown","homeState","dateOfBirth"]);

export function cadetBrowseProfile() {
  return initialColumns().some(key => detailFields.has(key)) ? "cadet-details" : "cadets";
}

function DirectoryValue({ field, value, person, member }) {
  if (field === "photoLink") return value ? <DirectoryPhoto member={member} value={value} person={person} /> : "—";
  if (!value) return "—";
  const style = profileColorStyle(field, value);
  const label = String(value || "—");
  return style ? <span className="profile-tag" style={style} title={field==="dorm" && value ? residenceCategory(value) : undefined}>{label}</span> : label;
}

export default function People({
  snapshot, list, browse, run, captureKey, manifest, viewAsRevision, meta,
  propose, notify, refresh,
  busy,
  leadership = false,
  readOnly = false, member = false,
}) {
  const s = snapshot || list;
  const canSeeFormer = !member && (snapshot?.access || manifest?.access)?.capabilities?.canViewAs === true;
  const columnKeys = member ? memberColumns : adminColumns;
  const [query, setQuery] = useState(""),
    [rosterStatus,setRosterStatus] = useState("Current"),
    [flight, setFlight] = useState(""),
    [squadron, setSquadron] = useState(""),
    [edit, setEdit] = useState(null);
  const set = (k, v) => setEdit({ ...edit, [k]: v }),
    profile = (k, v) =>
      setEdit({ ...edit, profile: { ...edit.profile, [k]: v } });
  const [original,setOriginal] = useState(null);
  const toolsRef = useRef(null);
  const latestOpen = useRef(0);
  const [destination,setDestination] = useState(null);
  const complete = snapshot;
  const open = (row, field) => {
    if (readOnly || member) return;
    const request = ++latestOpen.current;
    const show = person => {
      if (request !== latestOpen.current) return;
      setDestination({field});
      openRecord(person);
    };
    if (!row || complete || leadership) return show(row);
    const detailed = extended?.binding===binding && extended.people.find(p=>p.personId===row.personId);
    if (detailed && !browse) return show(detailed);
    return run(async () => {
      const view=await api("/cadets/editor?id="+encodeURIComponent(row.personId));
      const [values]=JSON.parse(view.tables.people);
      if (!values || values[0]!==row.personId || values.length!==DIRECTORY_FIELDS.length+3)
        throw Error("This record changed. Reload the page.");
      const person = Object.fromEntries(["personId","version","flightId",...DIRECTORY_FIELDS].map((key,i)=>[key,values[i]]));
      if (view.tables.bindings) person.signInBindings = JSON.parse(view.tables.bindings);
      show(person);
    });
  };
  useEffect(()=>{
    if (!destination || !toolsRef.current) return;
    if (!destination.field) {
      toolsRef.current.querySelector("details").open = false;
      toolsRef.current.closest("dialog").scrollTop = 0;
      return;
    }
    const control = toolsRef.current.closest("form").elements.namedItem(destination.field);
    if (!control) return;
    const details = control.closest("details");
    if (details) details.open = true;
    const field = control.closest("label");
    // Focus the label so opening the editor on a phone leaves the keyboard closed.
    field.tabIndex = -1;
    field.focus({preventScroll:true});
    field.scrollIntoView({block:"center",inline:"nearest",behavior:"instant"});
  },[destination]);
  function openRow(event, person) {
    const row = event.currentTarget;
    const cell = event.target.closest("td");
    if (!cell || !row.contains(cell) || event.target.closest("button,a,input,select,textarea,label")) return;
    const selection = window.getSelection();
    if (selection && !selection.isCollapsed && row.contains(selection.anchorNode)) return;
    row.querySelector(".edit-cadet")?.focus({preventScroll:true});
    const column = event.target.closest("[data-column]")?.dataset.column;
    open(person,column === "cadet" ? "firstName" : column === "squadron" ? "flight" : column);
  }
  const openRecord = (p) => {
    setOriginal(p);
    if (leadership)
      setEdit({
        contactId: p?.contactId || crypto.randomUUID(),
        expectedVersion: p?.contactVersion || 0,
        personId: p?.personId || null,
        profile: p?.personId
          ? null
          : Object.fromEntries(
              [
                "firstName",
                "lastName",
                "rank",
                "role",
                "email",
                "cellPhone",
              ].map((k) => [k, p?.[k] || ""]),
            ),
        reportsTo: p?.reportsTo || "",
        officePhone: p?.officePhone || "",
        officeLocation: p?.officeLocation || "",
        active: p?.active ?? true,
      });
    else
      setEdit({
        personId: p?.personId || crypto.randomUUID(),
        expectedVersion: p?.version || 0,
        flightId: p?.flightId || null,
        profile: Object.fromEntries(
          profileFields.map((k) => [
            k,
            k === "dateOfBirth"
              ? (p?.[k] ?? null)
              : (p?.[k] ??
                {
                  asYear: "AS100",
                  flightPathStatus: "Active 3/4",
                }[k] ??
                ""),
          ]),
        ),
      });
  };
  const [sort,setSort]=useState("seniority"), [year,setYear]=useState(""),
    [field,setField]=useState(""), [match,setMatch]=useState("");
  const flightOf = p => s.flights.find(f=>f.flightId===p.flightId);
  const squadronOf = f => s.squadrons?.find(q=>q.squadronId===f?.squadronId)?.label;
  const rosterFlights = s.flights.filter(f => !squadron || f.squadronId === squadron);
  function changeSquadron(id) {
    setSquadron(id);
    if (id && !s.flights.some(f => f.flightId === flight && f.squadronId === id)) setFlight("");
  }
  const zoom = useTableZoom("cadets");
  const [columns,setColumns]=useState(()=>initialColumns(member)), [descending,setDescending]=useState(false);
  const hasCadet = columns.includes("cadet");
  function valueOf(person, key) {
    if (key === "cadet") return [person.rank, name(person)].filter(Boolean).join(" ");
    if (key === "flight") return flightOf(person)?.label;
    if (key === "squadron") return squadronOf(flightOf(person));
    return person[key];
  }
  function toggleColumn(key){
    const shown=columns.includes(key);
    const next=columnKeys.filter(k=>k===key ? !shown : columns.includes(k));
    if (!next.length) return;
    setColumns(next);
    try{localStorage.setItem(directoryPreferenceKey(member),JSON.stringify(next));}catch{}
    if (shown && field === key) selectField("");
    if (!shown && !match) selectField(key);
  }
  function headerSort(key){
    setDescending(sort===key && !descending);
    setSort(key);
  }
  function header(key,title){
    return <button className="roster-sort" type="button" aria-label={"Sort by "+title} onClick={()=>headerSort(key)}>
      {title}{sort===key && (descending ? " ↓" : " ↑")}
    </button>;
  }
  const [extended,setExtended]=useState(null),[fieldError,setFieldError]=useState(""),[retry,setRetry]=useState(0);
  const extra = !leadership && !complete && [...columns,sort,field].some(k=>detailFields.has(k));
  const binding=JSON.stringify([captureKey,manifest?.revision,viewAsRevision]);
  useEffect(()=>{
    if(!extra || extended?.binding===binding)return;
    const controller=new AbortController();
    setFieldError("");
    api("/state",undefined,{profile:"cadet-details",signal:controller.signal}).then(data=>{
      if(JSON.stringify([data.captureKey,data.manifest?.revision,data.viewAsRevision])!==binding)throw Error("Directory access or records changed. Refresh the page.");
      setExtended({binding,people:data.list?.people || data.snapshot.people});
    }).catch(e=>{if(!controller.signal.aborted)setFieldError(e.message);});
    return ()=>controller.abort();
  },[extra,binding,extended?.binding,retry]);
  const waitingForField = extra && extended?.binding !== binding;
  const directory = extra && !waitingForField ? extended.people : s.people;
  const words=query.toLowerCase().trim().split(/[\s,]+/);
  const rows = leadership ? [] : directory.filter(p=>{
    if (squadron && flightOf(p)?.squadronId !== squadron || flight && p.flightId!==flight || year && p.asYear!==year ||
      (!canSeeFormer || rosterStatus==="Current" ? ["Dropped","Commissioned","Inactive"].includes(p.flightPathStatus)
        : rosterStatus!=="All" && p.flightPathStatus!==rosterStatus) ||
      field && match && !waitingForField && !String(valueOf(p,field) ?? "").toLowerCase().includes(match.toLowerCase())) return false;
    if(member) return words.every(word => memberColumns.some(key => String(valueOf(p,key) ?? "").toLowerCase().includes(word)));
    return [name(p),p.email,p.role,p.rank].join(" ").toLowerCase().includes(query.toLowerCase());
  }).sort((a,b)=>{
    if(sort==="seniority")return compareCadetsForDisplay(a,b);
    const direction=descending ? -1 : 1;
    if(sort==="cadet")return direction*alphabetic(a,b);
    const left=valueOf(a,sort),right=valueOf(b,sort);
    if(!left || !right)return Number(!left)-Number(!right) || alphabetic(a,b);
    const order=sort==="asYear" ? compareAsYearsForDisplay(left,right) : textOrder(left,right);
    return direction*order || (sort==="flight" ? compareCadetsForDisplay(a,b) : alphabetic(a,b));
  });
  async function transferRoster(format) {
    const copy = format === "clipboard";
    const text=rosterText(columns.map(columnLabel), rows.map(p=>columns.map(k=>valueOf(p,k))),copy ? "\t" : ",");
    if (copy) {
      try {
        await navigator.clipboard.writeText(text);
        notify("Copied to clipboard.");
      } catch { notify("Clipboard access is unavailable. Use Download CSV.", "info"); }
      return;
    }
    const url=URL.createObjectURL(new Blob([text], {type:"text/csv;charset=utf-8"}));
    const link=document.createElement("a");
    link.href=url;
    link.download="shamrock-cadets.csv";
    link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  const selectField = key => {setField(key);setMatch("");};
  const basic = leadership
    ? ["firstName", "lastName", "rank", "role", "email", "cellPhone"]
    : [
        "firstName",
        "lastName",
        "asYear",
        "rank",
        "role",
        "email",
        "phone",
        "flightPathStatus",
      ];
  function input(k) {
    return k === "asYear" || k === "flightPathStatus" ? (
      <Select
        key={k}
        name={k}
        label={label(k)}
        value={edit.profile[k]}
        onChange={(v) => profile(k, v)}
        options={k === "asYear" ? years : statuses}
      />
    ) : (
      <ProfileField key={k} field={k} label={label(k)} original={original?.[k]}
        broadArea={k === "cipCode" ? edit.profile.cipBroadArea : undefined} originalBroadArea={k === "cipCode" ? original?.cipBroadArea : undefined}
        required={["firstName","lastName"].includes(k)} value={edit.profile[k] ?? ""}
        onChange={value => profile(k,k === "dateOfBirth" && !value ? null : value)}/>
    );
  }
  const dataColumns = columns.filter(key => key !== "cadet");
  return (
    <>
      {leadership ? <Heading title={pageLabel("Leadership")} /> : <section className="page-controls">
        <Heading title={pageLabel("Cadets")} />
        <div className="toolbar">
          <SearchBox
            guideTarget="cadet-search"
            placeholder="Find a cadet"
            value={query}
            onChange={setQuery}
            resultCount={query || squadron || flight || year || match || rosterStatus!=="Current" ? rows.length : undefined}
          />
          <ToolbarFilters collapseAt={canSeeFormer ? 1535 : 1319} active={Boolean(rosterStatus!=="Current" || squadron || flight || year || sort !== "seniority")}>
            {canSeeFormer && <Select label="Roster" value={rosterStatus} onChange={setRosterStatus} options={[
              {value:"Current",label:"Current cadets"},{value:"All",label:"All cadets"},"Inactive","Dropped","Commissioned"
            ]}/>}
            <Select label="Squadron" value={squadron} onChange={changeSquadron} options={[
              {value:"",label:"Entire wing"},...(s.squadrons || []).map(q=>({value:q.squadronId,label:q.label})).sort((a,b)=>textOrder(a.label,b.label))
            ]}/>
            <Select label="Flight" value={flight} onChange={setFlight} options={[{value:"",label:"All flights"},...rosterFlights.map(f=>({value:f.flightId,label:f.label})).sort((a,b)=>compareFlightLabels(a.label,b.label))]}/>
            <Select label="AS year" value={year} onChange={setYear} options={[{value:"",label:"All AS years"},...years]}/>
            <Select label="Sort by" value={sort} onChange={key=>{setSort(key);setDescending(false);}} options={[{value:"seniority",label:"Default"},...columnKeys.map(k=>({value:k,label:columnLabel(k)}))]}/>
            {zoom.control}
          </ToolbarFilters>
          <div className="toolbar-actions">
            <ToolbarPopover label="Columns" icon={Columns3}>
              <div className="field-options">
                <div className="directory-columns">{columnKeys.map(key=><label key={key}>
                  <input type="checkbox" checked={columns.includes(key)} disabled={columns.length===1 && columns[0]===key} onChange={()=>toggleColumn(key)}/>{columnLabel(key)}
                </label>)}</div>
                <Select label="Filter column" value={field} onChange={selectField} options={[
                  {value:"",label:"Choose a column"}, ...columns.map(k=>({value:k,label:columnLabel(k)}))
                ]}/>
                {field && <Field label={"Filter by "+columnLabel(field)} disabled={waitingForField} value={match} onChange={e=>setMatch(e.target.value)}/>}
                {!member && <div className="roster-transfer">
                  <button disabled={waitingForField} onClick={()=>transferRoster("clipboard")}>Copy table</button>
                  <button disabled={waitingForField} onClick={()=>transferRoster("csv")}>Download CSV</button>
                </div>}
              </div>
            </ToolbarPopover>
            {!member && <button className="primary" aria-label="Add cadet" title="Add cadet" disabled={readOnly} onClick={() => open()}>
              <Plus size={17} />
              <span>Add cadet</span>
            </button>}
          </div>
        </div>

      </section>}
      {waitingForField && (fieldError
        ? <p role="alert">{fieldError} <button onClick={()=>setRetry(retry+1)}>Retry</button></p>
        : <span className="page-transfer" role="status">Loading directory fields…</span>)}
      {leadership ? <LeadershipChart onAssignmentsSaved={()=>{
        notify("Directory assignments saved.");
        refresh(true).catch(()=>notify("Assignments saved. Reload Leadership to see the updated roster."));
      }} hosted={meta?.hosted && !viewAsRevision && !readOnly} roster={s} query={query} onQueryChange={setQuery}
        onEdit={readOnly ? undefined : open} contactAction={!member && <button type="button" className="org-action primary"
          aria-label="Add contact" title="Add contact" disabled={readOnly} onClick={()=>open()}>
          <Plus size={17} aria-hidden="true"/><span>Add contact</span>
        </button>}/> : <Table zoom={zoom.scale}
        className={hasCadet ? "cadet-roster with-cadet" : "cadet-roster"}
        headers={[...columns.map(k=>header(k,columnLabel(k))), ...(hasCadet && !member ? [""] : [])]}>
        {rows.map((p) => {
          const canEdit = !member && !readOnly;
          const editButton = <button className="icon edit-cadet" disabled={!canEdit} aria-label={`Edit ${name(p)}`} onClick={() => open(p)}><Pencil size={16}/></button>;
          return (
          <tr key={p.contactId || p.personId} className={canEdit ? "editable-cadet" : undefined} onClick={canEdit ? event=>openRow(event,p) : undefined}>
            {hasCadet && <td data-column="cadet">
              <div className="person-cell">
                <DirectoryPhoto avatar member={member} value={p.photoLink} person={p} />
                <span>
                  {member ? <strong className="member-name" title={name(p)}>{name(p)}</strong> : <button className="text-button" disabled={readOnly} title={name(p)} onClick={() => open(p,"firstName")}>
                    {name(p)}
                  </button>}
                  <small data-column="rank">{p.rank}</small>
                </span>
              </div>
            </td>}
            {dataColumns.map(key=>{
                const value=valueOf(p,key);
                const formation=key==="flight" || key==="asYear";
                const style=key==="flight" ? cellStyle(flightColors(value,squadronOf(flightOf(p)))) :
                  key==="asYear" ? cellStyle(yearColors(value)) : undefined;
                return <td key={key} data-column={key} title={key === "photoLink" ? undefined : String(value || "")} className={formation ? "formation" : undefined} style={style}>
                  <span className="roster-value">{formation ? value || (key==="flight" ? "Unassigned" : "—") :
                    key==="flightPathStatus" ? <span className="status" style={cellStyle(flightPathColors(value))}>{value || "—"}</span> :
                    <DirectoryValue member={member} field={key} value={value} person={p}/>}</span>
                  {key===columns[0] && canEdit && editButton}
                </td>;
              })}
            {!member && hasCadet && <td>{editButton}</td>}
          </tr>
        );})}
      </Table>}
      {!leadership && !rows.length && <Empty>No records match your search.</Empty>}
      {edit && (
        <Editor
          title={leadership ? "Leadership contact" : "Cadet profile"}
          busy={busy}
          onClose={() => {latestOpen.current++;setEdit(null);}}
          onSubmit={() =>
            propose(
              leadership ? "leadership.upsert" : "directory.upsert",
              edit,
              () => setEdit(null),
            )
          }
        >
          {edit.profile ? (
            basic.map(input)
          ) : (
            <p>
              This contact is linked to a cadet. Edit their name, email and role
              in Cadets.
            </p>
          )}
          {!leadership && (
            <>
              {Array.isArray(original?.signInBindings) && <div className="notice">
                <strong>SHAMROCK sign-in</strong>
                {original.signInBindings.length
                  ? <ul>{original.signInBindings.map((account, index) => <li key={index}>
                    {account.email || "Roster identity"} · {account.active ? (account.evidence ? "Verified" : "Unverified") : "Inactive"}
                  </li>)}</ul>
                  : <p>No sign-in account is linked.</p>}
                <p>To replace a cadet’s sign-in address, change only Email and review the save. The previous verified account loses access when the change saves. The cadet must verify the new school address to sign in.</p>
              </div>}
              <Select
                name="flight"
                label="Flight"
                value={edit.flightId}
                onChange={(v) => set("flightId", v || null)}
                options={[
                  { value: "", label: "Unassigned" },
                  ...s.flights.map((f) => ({
                    value: f.flightId,
                    label: f.label,
                  })),
                ]}
              />
              <div className="cadet-profile-tools" ref={toolsRef}>
                <DirectoryPhoto value={edit.profile.photoLink} person={edit.profile} personId={edit.personId} />
                <details><summary>Academic, personal &amp; photo details</summary>
                  {profileFields.filter((k) => !basic.includes(k)).map(input)}
                </details>
              </div>
            </>
          )}
          {leadership && (
            <>
              {["reportsTo", "officePhone", "officeLocation"].map((k) => (
                <ProfileField field={k} original={original?.[k]}
                  key={k}
                  label={label(k)}
                  value={edit[k]}
                  onChange={value => set(k, value)}
                />
              ))}
              <label className="check">
                <input
                  type="checkbox"
                  checked={edit.active}
                  onChange={(e) => set("active", e.target.checked)}
                />
                Active contact
              </label>
            </>
          )}
        </Editor>
      )}
    </>
  );
}
