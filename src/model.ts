export type State = 'working'|'idle'|'done'|'blocked'|'error'|'unknown';
export type Target = {session:string; block:string};
export type Attention = {id:string; type:'decision'|'grant'|'review'|'intervention'; recipient:'human'|'coach'|'unknown'; since:number; summary:string};
export type Phase = 'ready'|'build'|'verify'|'review'|'done';
export type Track = Target & {label:string; group:string; state:State; observedAt:number; reportedAt?:number; role?:string; task?:string; phase?:Phase; progressAt?:number; attention?:Attention[]; unblocks?:number; note?:string; fresh:boolean; source:'rex'|'demo'};
export type Segment = {state:State; from:number; to:number};
export type Agent = Track & {since:number; history:Segment[]};
export const id = (a:Target) => `${a.session}\0${a.block}`;
export const states:State[] = ['working','idle','done','blocked','error','unknown'];
export const phases:Phase[] = ['ready','build','verify','review','done'];
export const safe = (s:unknown, n=160) => typeof s==='string' ? s.replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu,' ').trim().slice(0,n) : '';
export const time = (v:unknown) => {const t=typeof v==='number'?v:typeof v==='string'?Date.parse(v):NaN; return Number.isFinite(t)&&t>=0?t:undefined;};
// Issue id and role read from a pane or tab name, e.g. "Worker - ATD-54", "COACH", "Reviewer - ATD-37".
export const ISSUE=/\b[A-Z][A-Z0-9]{1,9}-\d+\b/;
export function infer(label:string):{task?:string;role?:string}{const task=ISSUE.exec(label)?.[0];
  const role=/\b(coach|coordinator)\b/i.test(label)?'coach':/\breviewer\b/i.test(label)?'reviewer':/\b(worker|driver)\b/i.test(label)?'worker':undefined;return {task,role};}
export const age = (t:number|undefined, now:number) => t===undefined||t>now?'?':Math.floor((now-t)/60000)+'m';
export function reconcile(prev:Map<string,Agent>, tracks:Track[], now:number):Map<string,Agent> {
  const next=new Map<string,Agent>();
  for(const t of tracks){const old=prev.get(id(t)); const state=t.fresh?t.state:'unknown';
    const unchanged=old?.state===state&&old.fresh===t.fresh;
    const history=old?[...old.history]:[];
    if(old&&!unchanged) history.push({state:old.state,from:old.since,to:now});
    next.set(id(t),{...t,state,since:unchanged?old!.since:now,history:history.filter(s=>s.to>=now-3600000).slice(-256)});
  }
  return next;
}
export function markStale(prev:Map<string,Agent>,now:number){return reconcile(prev,[...prev.values()].map(a=>({...a,fresh:false,attention:undefined,phase:undefined,progressAt:undefined,unblocks:undefined})),now);}
export function human(a:Agent){return (a.fresh?a.attention??[]:[]).filter(t=>t.recipient==='human');}
export function priority(a:Agent,now:number,staleMs:number):number{
  if(!a.fresh)return 0;
  if(human(a).length)return 4;
  if(a.state==='error'||a.state==='blocked')return 3;
  if(a.state==='working'&&a.progressAt!==undefined&&now-a.progressAt>=staleMs)return 2;
  if(a.state==='done')return 1;
  return 0;
}
export function attentionOrder(a:Agent,b:Agent,now:number,staleMs:number){const waiting=(x:Agent)=>Math.min(...human(x).map(t=>t.since),x.since);return priority(b,now,staleMs)-priority(a,now,staleMs)||(b.unblocks??0)-(a.unblocks??0)||waiting(a)-waiting(b)||id(a).localeCompare(id(b));}
export function clocks(a:Agent,now:number){return {execution:a.state==='working'?age(a.since,now):'-',progress:age(a.progressAt,now),attention:human(a).length?age(Math.min(...human(a).map(t=>t.since)),now):'-',idle:a.state==='idle'?age(a.since,now):'-'};}
