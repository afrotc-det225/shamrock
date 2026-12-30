/** Detachment POC classification matches Arrays.POC_AS_YEARS in the supported runtime. */
import {DomainError} from './index.js';
export const POC_AS_YEARS = ['AS300','AS400','AS700','AS800','AS900'] as const;
export interface AttendancePolicy {version:number;pocSecondaryRequired:boolean;}
export const DEFAULT_ATTENDANCE_POLICY:Readonly<AttendancePolicy> = Object.freeze({version:1,pocSecondaryRequired:true});
export function parseAttendancePolicy(value:unknown):AttendancePolicy {
  if(!value||typeof value!=='object'||Array.isArray(value))throw new DomainError('INVALID_COMMAND','Review the current attendance policy.','attendancePolicy');
  const r=value as Record<string,unknown>;
  if(Object.keys(r).sort().join(',')!=='pocSecondaryRequired,version'||!Number.isSafeInteger(r.version)||Number(r.version)<1||typeof r.pocSecondaryRequired!=='boolean')throw new DomainError('INVALID_COMMAND','Review the current attendance policy.','attendancePolicy');
  return {version:Number(r.version),pocSecondaryRequired:r.pocSecondaryRequired};
}
export function eligibleUnderAttendancePolicy(eventType:string,asYear:string,policy:AttendancePolicy=DEFAULT_ATTENDANCE_POLICY):boolean {
  return eventType!=='secondary'||policy.pocSecondaryRequired||!POC_AS_YEARS.includes(asYear as typeof POC_AS_YEARS[number]);
}
