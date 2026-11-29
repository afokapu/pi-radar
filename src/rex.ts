import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {safe,time,states,infer,type Track,type Target,type State} from './model.ts';
const exec=promisify(execFile);
export type Run = (args:string[])=>Promise<string>;
export function runner(binary='rex'):Run {return async args=>(await exec(binary,args,{encoding:'utf8',timeout:5000,maxBuffer:4*1024*1024})).stdout;}
const obj=(v:unknown):Record<string,unknown>=>v&&typeof v==='object'&&!Array.isArray(v)?v as Record<string,unknown>:{};
const arr=(v:unknown,k:string):unknown[]=>Array.isArray(v)?v:Array.isArray(obj(v)[k])?obj(v)[k] as unknown[]:[];
const key=(v:unknown,prefix:string)=>typeof v==='string'&&v.startsWith(prefix)&&/^[a-zA-Z0-9:._-]+$/.test(v)?v:undefined;
export function normalizeBlocks(v:unknown):Target[]{const items=arr(v,'blocks');if(!Array.isArray(v)&&!Array.isArray(obj(v).blocks))throw Error('Unsupported Rex block list schema');return items.flatMap(raw=>{const b=obj(raw),session=key(b.session_id??obj(b.session).session_id,'session:'),block=key(b.block_id??b.id,'block:');return session&&block?[{session,block}]:[];});}
export function normalizeStatus(raw:unknown,target:Target,label:string,group:string,now:number):Track|null{
  const o=obj(raw);let records=Array.isArray(raw)?raw:Array.isArray(o.records)?o.records:Array.isArray(o.statuses)?o.statuses:o.state?[o]:undefined;
  if(!records&&o.records&&typeof o.records==='object')records=Object.values(obj(o.records));
  if(!records)throw Error('Unsupported Rex program_status schema');
  const pi=records.map(obj).filter(r=>typeof r.app==='string'&&/(^|[\s./_-])pi($|[\s./_-])/i.test(r.app));
  if(!pi.length)return null;
  // Multiple subrecords can disagree. Do not guess which is authoritative.
  const roots=pi.filter(r=>r.id===undefined||r.id===''||r.id===null);
  const main=(roots.length===1?roots[0]:undefined)??(pi.length===1?pi[0]:undefined);
  const state=main&&states.includes(main.state as State)?main.state as State:'unknown';
  return {...target,label:safe(main?.msg??pi[0]?.msg)||label,group,state,observedAt:now,reportedAt:time(main?.updated_at),fresh:true,source:'rex'};
}
// Some Rex builds refuse `block ls --all --json` ("requires one session"). Fall back to listing
// sessions, then each session's blocks, tagging every block with its session id and label.
async function listBlocks(run:Run):Promise<unknown>{
  try{return JSON.parse(await run(['block','ls','--all','--json','--short=false']));}
  catch{
    const sessions=arr(JSON.parse(await run(['ls','--json'])),'sessions').map(obj);
    const blocks:unknown[]=[];
    for(const s of sessions){const id=key(s.session_id,'session:');if(!id)continue;
      let tabs=new Map<string,unknown>();
      try{tabs=new Map(arr(JSON.parse(await run(['window','ls','-s',id,'--json'])),'windows').map(obj).map(w=>[String(w.window_id),w.label]));}catch{}
      try{for(const b of arr(JSON.parse(await run(['block','ls','-s',id,'--json','--short=false'])),'blocks')){const o=obj(b);blocks.push({...o,session_id:id,session_label:s.label,window_label:tabs.get(String(o.window_id))});}}catch{}}
    return {blocks};
  }
}
// Rex default names ("shell", "Window 1a2b3c4d") say nothing about the agent.
const named=(v:unknown)=>{const s=safe(v);return s&&!/^(shell|window [0-9a-f]{8})$/i.test(s)?s:'';};
export async function snapshot(run:Run,now=Date.now(),exclude?:string):Promise<{tracks:Track[];errors:string[]}>{
  const raw=await listBlocks(run);
  const targets=normalizeBlocks(raw), entries=arr(raw,'blocks').map(obj), tracks:Track[]=[],errors:string[]=[];
  if(entries.length&&!targets.length)throw Error('Rex block list has no recognized full IDs');
  let cursor=0;await Promise.all(Array.from({length:Math.min(8,targets.length)},async()=>{while(cursor<targets.length){const t=targets[cursor++]!;if(t.block===exclude)continue;const b=entries.find(x=>(x.block_id??x.id)===t.block)??{};
    if(typeof b.creator_name==='string'&&b.creator_name!=='com.superlogical.terminal')continue;
    try{const r=normalizeStatus(JSON.parse(await run(['block','call','-s',t.session,'-b',t.block,'program_status'])),t,named(b.window_label)||named(b.label)||t.block.slice(-8),safe(b.session_label??obj(b.session).label)||t.session.slice(-8),now);if(r){const tab=named(b.window_label),label=tab||r.label,i=infer(label);tracks.push({...r,label,note:tab&&r.label!==tab?r.label:undefined,task:r.task??i.task,role:r.role??i.role});}}
    catch{errors.push(`${t.block}: status unavailable`);tracks.push({...t,label:safe(b.label)||t.block.slice(-8),group:safe(b.session_label??obj(b.session).label)||t.session.slice(-8),state:'unknown',observedAt:now,fresh:false,source:'rex'});}
  }}));return {tracks,errors};
}
// `block focus` only moves focus inside the server; the app keeps showing its current session.
// `session.select` asks the app to show the pane's session and tab (needs Remote Control in the app).
export async function focus(run:Run,t:Target,client?:string){if(!key(t.session,'session:')||!key(t.block,'block:'))throw Error('Invalid Rex target');
  await run(['block','focus','-s',t.session,t.block]);
  let window:string|undefined;
  try{window=key(obj(arr(JSON.parse(await run(['block','ls','-s',t.session,'--json','--short=false'])),'blocks').map(obj).find(b=>b.block_id===t.block)).window_id,'window:');}catch{}
  const select=['do','session.select','session_id='+t.session,...(window?['window_id='+window]:[])];
  try{await run(client?['-C',client,...select]:select);}
  catch(e){throw Error('App did not switch: '+(e instanceof Error?e.message.split('\n').find(l=>/error/i.test(l))??e.message.split('\n')[0]:'error'));}
}
