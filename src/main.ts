#!/usr/bin/env bun
import {emitKeypressEvents} from 'node:readline';
import {id,markStale,reconcile,type Agent} from './model.ts';
import {runner,snapshot,focus} from './rex.ts';
import {readFeed} from './feed.ts';
import {demo} from './demo.ts';
import {render,visible,type View,type Hit} from './view.ts';
const args=process.argv.slice(2), has=(s:string)=>args.includes(s), opt=(s:string)=>{const i=args.indexOf(s);return i<0?undefined:args[i+1];};
const demoMode=has('--demo'),once=has('--once'),feed=opt('--feed'),run=runner(opt('--rex')||'rex'),client=opt('--client')||process.env.REX_CLIENT||undefined;
const interval=Number(opt('--interval')||10000),minutes=Number(opt('--stale-min')||25);
if(has('--help')){console.log('pi-radar [--demo] [--once] [--feed FILE] [--rex PATH] [--client APP] [--interval MS] [--stale-min MIN]\nOne read-only fleet TUI; arrows/jk, enter, mouse click, r/a/t/s, q.');process.exit(0);}
if(!Number.isFinite(interval)||interval<1000||!Number.isFinite(minutes)||minutes<=0){console.error('Invalid interval or stale threshold');process.exit(2);}
const threshold=minutes*60000;
let agents=new Map<string,Agent>(),view:View='radar',selected:string|undefined,scroll=0,follow=true,hits:Hit[]=[],message='',running=true,inflight=false,focusBusy=false;
const out=process.stdout,stdin=process.stdin;
const isTty=!!(out.isTTY&&stdin.isTTY&&!once);
let timer:NodeJS.Timeout|undefined;let lastError=false;
function paint(){if(!running)return;const now=Date.now();const ordered=visible([...agents.values()],view,now,threshold);if(!ordered.some(a=>id(a)===selected))selected=ordered[0]?id(ordered[0]):undefined;
  const v=render({agents:[...agents.values()],view,selected,width:out.columns||80,height:out.rows||40,now,threshold,demo:demoMode,message,ansi:isTty,scroll,follow});hits=v.hits;scroll=v.scroll;
  if(isTty)out.write('\x1b[H'+v.text.split('\n').map(l=>l+'\x1b[K').join('\r\n')+'\x1b[J');else out.write(v.text+'\n');
}
async function update(){if(inflight||!running)return;inflight=true;const now=Date.now();try{const result=demoMode?{tracks:demo(now),errors:[]}:await snapshot(run,now,process.env.REX_BLOCK);let tracks=result.tracks;
    if(feed&&!demoMode){try{tracks=readFeed(feed,tracks,Date.now());}catch{result.errors.push('ATDD observation feed unavailable');}}
    agents=reconcile(agents,tracks,Date.now());message=result.errors.length?`${result.errors.length} source warning(s)`:'';lastError=false;
  }catch(e){agents=markStale(agents,Date.now());message=`Rex unavailable: ${e instanceof Error?e.message.split('\n')[0]:'error'}`;lastError=true;}
  finally{inflight=false;paint();}}
async function jump(){const a=selected?agents.get(selected):undefined;if(!a||focusBusy)return;if(demoMode){message='Demo: no actual pane focus';paint();return;}if(!a.fresh){message='Refused: target status is unavailable';paint();return;}focusBusy=true;try{await focus(run,a,client);message=`Opened ${a.label}`;}catch(e){message=e instanceof Error?e.message:'Focus failed';}finally{focusBusy=false;paint();}}
function stop(code=0){if(!running)return;running=false;if(timer)clearInterval(timer);if(isTty){stdin.setRawMode(false);stdin.pause();out.write('\x1b[?1000l\x1b[?1006l\x1b[?25h\x1b[?1049l');}process.exit(code);}
if(!isTty){await update();process.exit(lastError?1:0);}
out.write('\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h');stdin.setRawMode(true);stdin.resume();emitKeypressEvents(stdin);
// SGR mouse reports can span chunks. Buffer only the tail of a possible report.
// SGR mouse reports can span chunks. Buffer only the tail of a possible report.
// Button 0 press = left click (select and open the pane); 64/65 = wheel up/down (scroll 3 rows).
let tail='';stdin.on('data',(chunk:Buffer)=>{const s=tail+chunk.toString();for(const m of s.matchAll(/\x1b\[<(\d+);(\d+);(\d+)([Mm])/g)){const button=Number(m[1]),x=Number(m[2]),y=Number(m[3]);
  if(button===64||button===65){scroll=Math.max(0,scroll+(button===65?3:-3));follow=false;paint();continue;}
  if(button!==0||m[4]!=='M')continue;const hit=hits.find(h=>h.row===y&&h.from<=x&&h.to>=x);if(hit){selected=hit.id;paint();void jump();}}
  const partial=s.match(/\x1b(?:\[(?:<\d*(?:;\d*){0,2})?)?$/);tail=partial?.[0]??'';});
stdin.on('keypress',(_str,key)=>{if(!key)return;if(key.ctrl&&key.name==='c'||key.name==='q'){stop();return;}
  const modes:Record<string,View>={r:'radar',a:'attention',t:'timeline',s:'scrumban'};if(modes[key.name]){view=modes[key.name]!;scroll=0;follow=true;paint();return;}
  if(key.name==='pageup'||key.name==='pagedown'){scroll=Math.max(0,scroll+(key.name==='pagedown'?1:-1)*Math.max(3,(out.rows||40)-14));follow=false;paint();return;}
  if(key.name==='return'){void jump();return;}const list=visible([...agents.values()],view,Date.now(),threshold);const index=list.findIndex(a=>id(a)===selected);if(['up','down','left','right','j','k'].includes(key.name)){const delta=key.name==='up'||key.name==='left'||key.name==='k'?-1:1;const a=list[Math.max(0,Math.min(list.length-1,index+delta))];if(a)selected=id(a);follow=true;paint();}});
out.on('resize',paint);process.on('SIGINT',()=>stop());process.on('SIGTERM',()=>stop());process.on('uncaughtException',()=>stop(1));process.on('unhandledRejection',()=>stop(1));
await update();timer=setInterval(()=>void update(),interval);
