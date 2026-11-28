import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {safe,time,states,type Track,type Target,type State} from './model.ts';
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
export async function snapshot(run:Run,now=Date.now(),exclude?:string):Promise<{tracks:Track[];errors:string[]}>{
  const raw=JSON.parse(await run(['block','ls','--all','--json','--short=false']));
  const targets=normalizeBlocks(raw), entries=arr(raw,'blocks').map(obj), tracks:Track[]=[],errors:string[]=[];
  if(entries.length&&!targets.length)throw Error('Rex block list has no recognized full IDs');
  let cursor=0;await Promise.all(Array.from({length:Math.min(8,targets.length)},async()=>{while(cursor<targets.length){const t=targets[cursor++]!;if(t.block===exclude)continue;const b=entries.find(x=>(x.block_id??x.id)===t.block)??{};
    if(typeof b.creator_name==='string'&&b.creator_name!=='com.superlogical.terminal')continue;
    try{const r=normalizeStatus(JSON.parse(await run(['block','call','-s',t.session,'-b',t.block,'program_status'])),t,safe(b.label)||t.block.slice(-8),safe(b.session_label??obj(b.session).label)||t.session.slice(-8),now);if(r)tracks.push(r);}
    catch{errors.push(`${t.block}: status unavailable`);tracks.push({...t,label:safe(b.label)||t.block.slice(-8),group:safe(b.session_label??obj(b.session).label)||t.session.slice(-8),state:'unknown',observedAt:now,fresh:false,source:'rex'});}
  }}));return {tracks,errors};
}
export async function focus(run:Run,t:Target){if(!key(t.session,'session:')||!key(t.block,'block:'))throw Error('Invalid Rex target');await run(['block','focus','-s',t.session,t.block]);}
