import {age,clocks,human,id,phases,priority,attentionOrder,states,safe,type Agent,type State} from './model.ts';
export type View='radar'|'attention'|'timeline'|'scrumban';
export type Hit={row:number;from:number;to:number;id:string};
export const symbols:Record<State,string>={working:'●',idle:'○',done:'◆',blocked:'!',error:'×',unknown:'?'};
const colors:Record<State,number>={working:32,idle:90,done:36,blocked:33,error:31,unknown:90};
const fmt=(text:string,color:number,selected:boolean,ansi:boolean)=>ansi?`\x1b[${selected?'7;':''}${color}m${text}\x1b[0m`:text;
// Render single-column Unicode symbols and ASCII labels; keep cell widths deterministic.
const ascii=(s:string)=>safe(s).replace(/[^\x20-\x7e]/g,'?');
const fit=(s:string,n:number)=>s.length>n?s.slice(0,Math.max(0,n-1))+'~':s.padEnd(n);
export function visible(agents:Agent[],view:View,now:number,threshold:number){const sorted=[...agents].sort((a,b)=>a.group.localeCompare(b.group)||a.label.localeCompare(b.label)||id(a).localeCompare(id(b)));
  if(view==='attention')return sorted.filter(a=>priority(a,now,threshold)>0).sort((a,b)=>attentionOrder(a,b,now,threshold));
  if(view==='scrumban')return sorted.sort((a,b)=>(a.phase?phases.indexOf(a.phase):5)-(b.phase?phases.indexOf(b.phase):5));
  return sorted;
}
export function render(input:{agents:Agent[];view:View;selected?:string;width:number;height:number;now:number;threshold:number;demo:boolean;message?:string;ansi?:boolean;scroll?:number}){
  const {agents,view,selected,now,threshold,demo,message,ansi=true}=input;const width=Math.max(20,input.width-1),height=Math.max(8,input.height);const ordered=visible(agents,view,now,threshold);const lines:string[]=[];const hits:Hit[]=[];const body:string[]=[];const bodyHits:Hit[]=[];
  const count=(s:State)=>agents.filter(a=>a.state===s).length;
  const put=(s:string)=>body.push(s);const cell=(a:Agent,w:number)=>{const p=priority(a,now,threshold);const signal=human(a).length?'!':p===2?'?':symbols[a.state];return fmt(fit(`${signal}${ascii(a.task||a.label)}`,w),human(a).length?31:p===2?33:colors[a.state],selected===id(a),ansi);};
  const lineAgent=(a:Agent,s:string)=>{put(fmt(fit(ascii(s),width),human(a).length?31:colors[a.state],selected===id(a),ansi));bodyHits.push({row:body.length,from:1,to:width,id:id(a)});};
  lines.push(fit(`PI-RADAR | ${demo?'DEMO':'REX'} | ${view.toUpperCase()} | ${agents.length}`,width));
  lines.push(fit(`run ${count('working')} idle ${count('idle')} done ${count('done')} ! ${count('blocked')+count('error')} ? ${count('unknown')}`,width));
  lines.push(fit(`${agents.reduce((n,a)=>n+human(a).length,0)} owner req | ${agents.filter(a=>priority(a,now,threshold)===2).length} progress alerts`,width));
  if(view==='radar'||view==='scrumban'){
    const groups=new Map<string,Agent[]>();for(const a of ordered){const g=view==='radar'?a.group:a.phase??'unknown phase';groups.set(g,[...(groups.get(g)??[]),a]);}
    const cw=11,cols=Math.max(1,Math.floor(width/cw));for(const [group,list] of groups){put(fit(`${ascii(group).toUpperCase()} (${list.length})`,width));for(let j=0;j<list.length;j+=cols){const row=list.slice(j,j+cols);put(row.map(a=>cell(a,cw)).join(''));row.forEach((a,k)=>bodyHits.push({row:body.length,from:k*cw+1,to:(k+1)*cw,id:id(a)}));}}
  }else if(view==='attention'){
    for(const a of ordered){const h=human(a)[0];const why=h?`${h.type} ${age(h.since,now)}`:priority(a,now,threshold)===2?`progress ${age(a.progressAt,now)}`:`${a.state} ${age(a.since,now)}`;lineAgent(a,`${h?'!':symbols[a.state]} ${a.task||a.label} ${why}${a.unblocks!==undefined?` +${a.unblocks}`:''}`);}
    if(!ordered.length)put('No known actionable exceptions.');
  }else{
    const cw=Math.max(5,width-19);const start=now-3600000;for(const a of ordered){const history=[...a.history,{state:a.state,from:a.since,to:now+1}];const bar=Array.from({length:cw},(_,i)=>{const t=start+(i+0.5)*3600000/cw;const s=history.find(s=>s.from<=t&&s.to>t);return s?({working:'W',idle:'i',done:'D',blocked:'!',error:'X',unknown:'?'})[s.state]:'.';}).join('');lineAgent(a,`${fit(a.task||a.label,12)} ${bar} ${age(a.since,now)}`);}
  }
  if(!body.length)put('No tracks discovered.');
  const chosen=agents.find(a=>id(a)===selected);const detail=chosen?clocks(chosen,now):null;const footer=[chosen?`${ascii(chosen.task||chosen.label)} ${chosen.state}${chosen.role?' '+ascii(chosen.role):''}`:'Select an agent',detail?`run ${detail.execution} prog ${detail.progress} req ${detail.attention} idle ${detail.idle}`:'Clocks: ? = unknown',chosen?(human(chosen)[0]?ascii(human(chosen)[0]!.summary):`coach req ${(chosen.attention??[]).filter(t=>t.recipient==='coach').length} | leverage ${chosen.unblocks??'?'}`):'',message?ascii(message):'r radar a alerts t time s work', 'arrows/jk enter focus q quit'];
  const room=Math.max(1,height-lines.length-footer.length);const selectedRow=bodyHits.find(h=>h.id===selected)?.row;let start=Math.min(Math.max(0,input.scroll??0),Math.max(0,body.length-room));if(selectedRow!==undefined){if(selectedRow<=start)start=selectedRow-1;else if(selectedRow>start+room)start=selectedRow-room;}
  const offset=lines.length;lines.push(...body.slice(start,start+room));for(const h of bodyHits)if(h.row>start&&h.row<=start+room)hits.push({...h,row:offset+h.row-start});while(lines.length<height-footer.length)lines.push('');lines.push(...footer.map(s=>fit(s,width)));return {text:lines.slice(0,height).join('\n'),hits,scroll:start,ordered};
}
