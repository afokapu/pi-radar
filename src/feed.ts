import {readFileSync,statSync} from 'node:fs';
import {id,safe,time,phases,type Track,type Attention,type Phase} from './model.ts';
const types=['decision','grant','review','intervention'];
// A versioned, sanitized producer contract. No raw spool, tokens, session transcripts, or grants.
export function mergeFeed(tracks:Track[],raw:unknown,now:number):Track[]{
  const f=raw as {schema?:unknown; observedAt?:unknown; agents?:unknown};const at=time(f?.observedAt);
  if(f?.schema!=='pi-radar/observation/v1'||!Array.isArray(f.agents)||at===undefined||at>now||now-at>30000)throw Error('Invalid or stale observation feed');
  const m=new Map<string,Record<string,unknown>>();const ambiguous=new Set<string>();
  for(const row of f.agents){if(!row||typeof row!=='object'||typeof row.session!=='string'||typeof row.block!=='string')continue;const k=id(row);if(m.has(k))ambiguous.add(k);else m.set(k,row);}
  return tracks.map(t=>{const k=id(t),r=m.get(k);if(!r||ambiguous.has(k)||!t.fresh)return t;
    const p=time(r.progressAt);const attention:Attention[]=Array.isArray(r.attention)?r.attention.flatMap(a=>{const since=time(a?.since);return a&&typeof a.id==='string'&&types.includes(a.type)&&['human','coach','unknown'].includes(a.recipient)&&since!==undefined&&since<=now?[{id:safe(a.id),type:a.type,recipient:a.recipient,since,summary:safe(a.summary)}]:[];}):[];
    return {...t,group:safe(r.group)||t.group,role:safe(r.role)||undefined,task:safe(r.task)||undefined,phase:phases.includes(r.phase as Phase)?r.phase as Phase:undefined,progressAt:p!==undefined&&p<=now?p:undefined,attention,unblocks:Number.isSafeInteger(r.unblocks)&&Number(r.unblocks)>=0?Number(r.unblocks):undefined};
  });
}
export function readFeed(path:string,tracks:Track[],now:number){if(statSync(path).size>2*1024*1024)throw Error('Observation feed exceeds 2 MiB');return mergeFeed(tracks,JSON.parse(readFileSync(path,'utf8')),now);}
