import {label, profileFields} from "./api";

const coreColumns = ["cadet","asYear","flight","squadron","flightPathStatus"];
export const adminColumns = ["cadet","lastName","firstName","rank","asYear","flight","squadron","flightPathStatus",
  ...profileFields.filter(k => !["lastName","firstName","rank",...coreColumns].includes(k))];
export const memberColumns = ["cadet","lastName","firstName","rank","asYear","flight","squadron","flightPathStatus","role","university","email","phone","cipBroadArea","cipCode","afsc","classYear","photoLink"];
export const columnLabel = k=>({cadet:"Cadet",lastName:"Last name",firstName:"First name",flight:"Flight",squadron:"Squadron",flightPathStatus:"Status",classYear:"Graduation year"}[k] || label(k));
const preferenceKey = "shamrock.cadets.columns.v2";
const memberPreference = "shamrock.member.columns.v1";
export const directoryPreferenceKey = member => member ? memberPreference : preferenceKey;

export function initialColumns(member = false){
  const keysAllowed = member ? memberColumns : adminColumns;
  try {
    const saved=globalThis.window?.localStorage.getItem(directoryPreferenceKey(member));
    const keys=JSON.parse(saved ?? (member ? null : globalThis.window?.localStorage.getItem("shamrock.cadets.columns.v1")));
    if(Array.isArray(keys)) {
      const selected=keysAllowed.filter(k=>keys.includes(k) || (!saved && k==="cadet"));
      if(selected.length)return selected;
    }
  } catch {}
  return keysAllowed.filter(key => !["lastName","firstName","rank"].includes(key));
}
