import React from "react";
import {Drawer} from "./components";
import {name} from "./api";

export default function ContactCard({contact, flight, dutyTitle, officeSymbol, onClose, onEdit}) {
  const phone=contact.personId ? contact.phone : contact.cellPhone;
  const contactFields=[
    ["Duty title",dutyTitle || contact.role],["Office symbol",officeSymbol],["Flight",flight],
    ["Email",contact.email,"mailto:"],["Cell phone",phone,"tel:"],
    ["Office phone",contact.officePhone,"tel:"],["Office",contact.officeLocation],["Reports to",contact.reportsTo],
  ].filter(([,value])=>value);
  return <Drawer title={name(contact)} onClose={onClose}>
      <div className="fields">{(contact.rank || contact.asYear) && <p className="profile-details">
        {contact.rank && <span>{contact.rank}</span>}
        {contact.asYear && <span>{contact.asYear}</span>}
      </p>}
        {!contact.email && !phone && !contact.officePhone && <p>No email or phone number on file.</p>}
        <dl className="org-contact">{contactFields.map(([label,value,protocol])=><div key={label}><dt>{label}</dt>
          <dd>{protocol ? <a href={protocol+value}>{value}</a> : value}</dd></div>)}</dl>
      </div>
      {onEdit && <footer className="actions"><button onClick={()=>{onClose();onEdit(contact);}}>
        {contact.contactId ? "Edit contact" : "Add contact details"}</button></footer>}
    </Drawer>;
}
