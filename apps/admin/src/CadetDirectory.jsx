import React, {useMemo} from "react";
import People from "./People";

export default function CadetDirectory({rows, contacts, organization}) {
  const roster = useMemo(() => {
    const flights = new Map(), squadrons = new Map();
    const people = rows.map(person => {
      if (organization) {
        const flight=organization.flights.find(f=>f.label===person.flight &&
          organization.squadrons.some(s=>s.squadronId===f.squadronId && s.label===person.squadron));
        return {...person,flightId:flight?.flightId ?? null};
      }
      const squadronId = person.squadron || null;
      const flightId = person.flight ? JSON.stringify([squadronId, person.flight]) : null;
      if (squadronId) squadrons.set(squadronId, {squadronId, label:person.squadron});
      if (flightId) flights.set(flightId, {flightId, squadronId, label:person.flight});
      return {...person, flightId};
    });
    if (organization) return {...organization,people,leadership:contacts};
    return {people, leadership:contacts, flights:[...flights.values()], squadrons:[...squadrons.values()]};
  }, [rows, contacts, organization]);
  return <People snapshot={roster} member readOnly leadership={!!contacts}/>;
}
