import {age,human,id,phases,priority,attentionOrder,safe,type Agent,type State} from './model.ts';
export type View='radar'|'attention'|'timeline'|'scrumban';
export type Hit={row:number;from:number;to:number;id:string};
type RGB=readonly [number,number,number];
type Seg={t:string;f?:RGB;b?:RGB;bold?:boolean};
type Kind='working'|'attention'|'stale'|'done'|'idle';

// Truecolor palette (dark theme). Every glyph used below is one terminal column wide.
const K={green:[110,207,151],red:[232,112,112],yellow:[226,192,104],blue:[100,160,250],purple:[170,140,250],
  gray:[139,148,158],text:[201,209,217],white:[255,255,255],muted:[110,118,129],line:[55,62,71],tile:[30,35,43],sel:[58,68,84]} as const;
export const symbols:Record<State,string>={working:'●',idle:'○',done:'◆',blocked:'!',error:'×',unknown:'?'};
const stateColor:Record<State,RGB>={working:K.green,idle:K.gray,done:K.blue,blocked:K.red,error:K.red,unknown:K.muted};
const kindColor:Record<Kind,RGB>={working:K.green,attention:K.red,stale:K.yellow,done:K.blue,idle:K.gray};
const kindGlyph:Record<Kind,string>={working:'●',attention:'!',stale:'◷',done:'✓',idle:'○'};
const phaseColor:Record<string,RGB>={ready:K.gray,build:K.blue,verify:K.purple,review:K.green,done:K.gray};

// Names are shown as they are, emoji included. Layout is measured in terminal columns, not characters:
// an emoji takes two columns, and a variation selector takes none.
const clean=(s:unknown)=>safe(s).replace(/\s+/g,' ').trim();
const colsOf=(s:string)=>Bun.stringWidth(s);
const graphemes=new Intl.Segmenter(undefined,{granularity:'grapheme'});
const fit=(s:string,n:number)=>{if(n<=0)return '';if(colsOf(s)<=n)return s;let out='';for(const {segment} of graphemes.segment(s)){if(colsOf(out+segment)>n-1)break;out+=segment;}return out+'…';};
const pad=(s:string,n:number)=>{s=fit(s,n);return s+' '.repeat(Math.max(0,n-colsOf(s)));};
const center=(s:string,n:number)=>{s=fit(s,n);const free=n-colsOf(s),l=Math.floor(free/2);return ' '.repeat(l)+s+' '.repeat(free-l);};
const len=(s:Seg[])=>s.reduce((n,x)=>n+colsOf(x.t),0);
function clip(segs:Seg[],n:number):Seg[]{const out:Seg[]=[];let left=n;for(const s of segs){if(left<=0)break;const w=colsOf(s.t);if(w<=left){out.push(s);left-=w;}else{out.push({...s,t:fit(s.t,left)});left=0;}}return out;}
function spread(left:Seg[],right:Seg[],n:number):Seg[]{const l=len(left),r=len(right);return r&&l+r+1<=n?[...left,{t:' '.repeat(n-l-r)},...right]:clip(left,n);}
function ink(segs:Seg[],ansi:boolean){return segs.map(s=>{if(!ansi||(!s.f&&!s.b&&!s.bold))return s.t;
  const codes=[s.bold?'1':'',s.f?`38;2;${s.f.join(';')}`:'',s.b?`48;2;${s.b.join(';')}`:''].filter(Boolean).join(';');return `\x1b[${codes}m${s.t}\x1b[0m`;}).join('');}

export function kind(a:Agent,now:number,th:number):Kind{
  if(human(a).length||a.state==='blocked'||a.state==='error')return 'attention';
  if(!a.fresh||a.state==='unknown'||priority(a,now,th)===2)return 'stale';
  return a.state==='working'?'working':a.state==='done'?'done':'idle';
}
function glyph(a:Agent,now:number,th:number){const k=kind(a,now,th);return {g:k==='attention'&&a.state==='error'?'×':kindGlyph[k],c:kindColor[k]};}
export function tileName(a:Agent){const label=clean(a.label);
  if(a.role==='coach')return /coordinator/i.test(label)?'COORD':'COACH';
  if(a.task)return a.role==='reviewer'?a.task+'·r':a.task;
  return label.replace(/^(worker|reviewer|driver)\s*[-·:]\s*/i,'')||a.block.slice(-6);}
const groupOf=(a:Agent)=>clean(a.group)||a.session.slice(-8);
// Sort sectors by name; a leading emoji should not decide the order.
const sortKey=(s:string)=>s.replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu,'').trim().toLowerCase();
const rank=(a:Agent)=>a.role==='coach'?0:a.role==='worker'?1:a.role==='reviewer'?2:3;

export function visible(agents:Agent[],view:View,now:number,threshold:number){
  const sorted=[...agents].sort((a,b)=>sortKey(groupOf(a)).localeCompare(sortKey(groupOf(b)))||rank(a)-rank(b)||tileName(a).localeCompare(tileName(b),undefined,{numeric:true})||id(a).localeCompare(id(b)));
  if(view==='attention')return sorted.filter(a=>['attention','stale'].includes(kind(a,now,threshold))).sort((a,b)=>attentionOrder(a,b,now,threshold));
  if(view==='scrumban')return sorted.sort((a,b)=>(a.phase?phases.indexOf(a.phase):5)-(b.phase?phases.indexOf(b.phase):5));
  return sorted;
}

export function render(input:{agents:Agent[];view:View;selected?:string;width:number;height:number;now:number;threshold:number;demo:boolean;message?:string;ansi?:boolean;scroll?:number;follow?:boolean}){
  const {agents,view,selected,now,threshold:th,demo,message,ansi=true}=input;
  const W=Math.max(20,input.width-1),H=Math.max(8,input.height),CW=W-4;
  const ordered=visible(agents,view,now,th);
  const row=(segs:Seg[])=>{const c=clip(segs,CW);return ink([{t:'│ ',f:K.line},...c,{t:' '.repeat(CW-len(c))},{t:' │',f:K.line}],ansi);};
  const rule=(l:string,r:string)=>ink([{t:l+'─'.repeat(W-2)+r,f:K.line}],ansi);
  const isSel=(a:Agent)=>selected===id(a);

  // Header: title and fleet tally.
  const tally:Record<Kind,number>={working:0,attention:0,stale:0,done:0,idle:0};for(const a of agents)tally[kind(a,now,th)]++;
  const order:Kind[]=['working','attention','stale','done','idle'];
  const stats:Seg[]=CW>=55
    ?order.map(k=>{const cw=Math.floor(CW/5);return {t:pad(`${tally[k]} ${k}`,cw),f:kindColor[k],bold:k==='attention'&&tally[k]>0};})
    :order.flatMap((k,i)=>[{t:(i?'  ':'')+tally[k],f:kindColor[k],bold:true},{t:kindGlyph[k],f:kindColor[k]}]);
  const head=[rule('╭','╮'),
    row(spread([{t:'◉ ',f:K.green,bold:true},{t:'RADAR',f:K.text,bold:true},{t:`  ${demo?'demo':'rex'} · ${view}`,f:K.muted}],[{t:`${agents.length} panes`,f:K.muted}],CW)),
    row([]),row(stats),rule('├','┤')];

  // Body: scrollable content for the current view.
  const body:Seg[][]=[];const bodyHits:Hit[]=[];
  const TW=CW>=70?12:10,cols=Math.max(1,Math.floor((CW+1)/(TW+1)));
  const tiles=(list:Agent[])=>{for(let j=0;j<list.length;j+=cols){const a1:Seg[]=[],a2:Seg[]=[];
    list.slice(j,j+cols).forEach((a,k)=>{const sel=isSel(a),bg=sel?K.sel:K.tile,{g,c}=glyph(a,now,th);
      if(k){a1.push({t:' '});a2.push({t:' '});}
      a1.push({t:center(g,TW),f:c,b:bg,bold:true});a2.push({t:center(tileName(a),TW),f:sel?K.white:K.text,b:bg,bold:sel});
      const from=3+k*(TW+1);bodyHits.push({row:body.length+1,from,to:from+TW-1,id:id(a)},{row:body.length+2,from,to:from+TW-1,id:id(a)});});
    body.push(a1,a2);if(j+cols<list.length)body.push([]);}};
  if(view==='radar'||view==='scrumban'){
    const groups=new Map<string,Agent[]>();
    for(const a of ordered){const g=view==='radar'?groupOf(a).toUpperCase():a.phase?a.phase.toUpperCase():'UNKNOWN PHASE';groups.set(g,[...(groups.get(g)??[]),a]);}
    for(const [g,list] of groups){if(body.length)body.push([]);
      const kinds=list.map(a=>kind(a,now,th)),coach=list.find(a=>a.role==='coach');
      const dc=kinds.includes('attention')?K.red:view==='scrumban'?phaseColor[list[0]!.phase??'']??K.muted:kinds.includes('working')?K.green:K.gray;
      const right:Seg[]=[{t:`${kinds.filter(k=>k==='working').length}/${list.length} active`,f:K.muted}];
      if(coach&&view==='radar'){const k=kind(coach,now,th);right.push({t:' · coach ',f:K.muted},{t:k,f:kindColor[k]});}
      body.push(spread([{t:'◆ ',f:dc},{t:g,f:K.text,bold:true}],right,CW));body.push([]);tiles(list);}
  }else if(view==='attention'){
    for(const a of ordered){const {g,c}=glyph(a,now,th),h=human(a)[0],sel=isSel(a);
      const why=h?`${h.type} · ${age(h.since,now)}`:a.progressAt!==undefined&&kind(a,now,th)==='stale'?`no progress · ${age(a.progressAt,now)}`:`${a.state} · ${age(a.since,now)}`;
      body.push(spread([{t:g+' ',f:c,bold:true},{t:tileName(a),f:sel?K.white:K.text,b:sel?K.sel:undefined,bold:true},{t:'  '+groupOf(a),f:K.muted}],[{t:why,f:c}],CW));
      bodyHits.push({row:body.length,from:3,to:W-2,id:id(a)});}
    if(!ordered.length)body.push([{t:'Nothing needs you.',f:K.green}]);
  }else{
    const nw=12,bw=Math.max(5,CW-nw-7),start=now-3600000,letter:Record<State,string>={working:'W',idle:'i',done:'D',blocked:'!',error:'X',unknown:'?'};
    for(const a of ordered){const hist=[...a.history,{state:a.state,from:a.since,to:now+1}],sel=isSel(a);
      const bar:Seg[]=Array.from({length:bw},(_,i)=>{const t=start+(i+0.5)*3600000/bw,s=hist.find(s=>s.from<=t&&s.to>t);return s?{t:ansi?'▆':letter[s.state],f:stateColor[s.state]}:{t:'·',f:K.line};});
      body.push([{t:pad(tileName(a),nw),f:sel?K.white:K.text,b:sel?K.sel:undefined,bold:sel},{t:' '},...bar,{t:' '+age(a.since,now).padStart(5),f:K.muted}]);
      bodyHits.push({row:body.length,from:3,to:W-2,id:id(a)});}
  }
  if(!body.length)body.push([{t:'No Pi panes discovered.',f:K.muted}]);

  // Fixed panels: what needs the owner, the selected agent, keys.
  const need=view==='radar'?agents.filter(a=>kind(a,now,th)==='attention').sort((a,b)=>attentionOrder(a,b,now,th)):[];
  const items=need.slice(0,3),tail:string[]=[];
  if(items.length){tail.push(rule('├','┤'),row([{t:'NEEDS YOU',f:K.red,bold:true},{t:need.length>3?`  +${need.length-3} more (a)`:'',f:K.muted}]));
    for(const a of items){const h=human(a)[0];tail.push(row(spread([{t:'! ',f:K.red,bold:true},{t:tileName(a),f:K.text,bold:true},{t:` · ${h?h.type:a.note?clean(a.note):a.state}  ${groupOf(a)}`,f:K.muted}],[{t:age(h?h.since:a.since,now),f:K.red}],CW)));}}
  const chosen=agents.find(a=>id(a)===selected);
  const detail:Seg[]=chosen?(()=>{const {g,c}=glyph(chosen,now,th),h=human(chosen)[0];
    return spread([{t:g+' ',f:c,bold:true},{t:clean(chosen.label)||tileName(chosen),f:K.text,bold:true},{t:`  ${groupOf(chosen)} · ${chosen.role??'pane'}${h?' · '+safe(h.summary):chosen.note?' · '+clean(chosen.note):''}`,f:K.muted}],[{t:`${chosen.state} ${age(chosen.since,now)}`,f:c}],CW);})()
    :[{t:'Select an agent',f:K.muted}];
  const keys:Seg[]=message?[{t:message,f:K.yellow}]:[{t:'click/↵ open · wheel/PgUp/PgDn scroll · r radar · a attention · t timeline · s scrumban · q quit',f:K.muted}];
  tail.push(rule('├','┤'),row(detail),row(keys),rule('╰','╯'));

  // Scroll so the whole selected tile stays visible.
  const room=Math.max(1,H-head.length-tail.length);
  const rows=bodyHits.filter(h=>h.id===selected).map(h=>h.row);
  let start=Math.min(Math.max(0,input.scroll??0),Math.max(0,body.length-room));
  // The wheel scrolls freely (follow false); keyboard navigation brings the selection back into view.
  if(rows.length&&input.follow!==false){const lo=Math.min(...rows),hi=Math.max(...rows);if(lo<=start)start=Math.max(0,lo-1);else if(hi>start+room)start=hi-room;}
  const lines=[...head];for(let i=0;i<room;i++)lines.push(row(body[start+i]??[]));
  const hits:Hit[]=bodyHits.filter(h=>h.row>start&&h.row<=start+room).map(h=>({...h,row:head.length+h.row-start}));
  items.forEach((a,j)=>hits.push({row:head.length+room+3+j,from:3,to:W-2,id:id(a)}));
  lines.push(...tail);
  return {text:lines.slice(0,H).join('\n'),hits:hits.filter(h=>h.row<=H),scroll:start,ordered};
}
