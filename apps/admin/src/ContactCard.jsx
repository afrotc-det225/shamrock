import React from "react";
import {Drawer} from "./components";
import {name} from "./api";

const cadetRankNames = new Map([
  ["c/ab", "Cadet Airman Basic"],
  ["c/4c", "Cadet Fourth Class"],
  ["c/3c", "Cadet Third Class"],
  ["c/2d lt", "Cadet Second Lieutenant"],
  ["c/1st lt", "Cadet First Lieutenant"],
  ["c/capt", "Cadet Captain"],
  ["c/maj", "Cadet Major"],
  ["c/lt col", "Cadet Lieutenant Colonel"],
  ["c/col", "Cadet Colonel"],
]);

export default function ContactCard({contact, flight, dutyTitle, officeSymbol, onClose, onEdit}) {
  const phone=contact.personId ? contact.phone : contact.cellPhone;
  const rank=cadetRankNames.get(contact.rank?.trim().toLowerCase()) ?? contact.rank;
  const contactFields=[
    ["Rank",rank],["AS year",contact.asYear],
    ["Duty title",dutyTitle || contact.role],["Office symbol",officeSymbol],["Flight",flight],
    ["Email",contact.email,"mailto:"],["Cell phone",phone,"tel:"],
    ["Office phone",contact.officePhone,"tel:"],["Office",contact.officeLocation],["Reports to",contact.reportsTo],
  ].filter(([,value])=>value);
  return <Drawer title={name(contact)} onClose={onClose}>
    <div className="fields contact-card">
      {contactFields.length>0 && <dl className="org-contact">
        {contactFields.map(([label,value,protocol])=><div key={label}><dt>{label}</dt>
          <dd>{protocol ? <a href={protocol+value}>{value}</a> : value}</dd></div>)}
      </dl>}
      {!contact.email && !phone && !contact.officePhone && <p className="contact-card-note">No email or phone number on file.</p>}
    </div>
    {onEdit && <footer className="actions"><button onClick={()=>{onClose();onEdit(contact);}}>
      {contact.contactId ? "Edit contact" : "Add contact details"}</button></footer>}
  </Drawer>;
}
