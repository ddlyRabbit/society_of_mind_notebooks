import {decodeClip} from './meeting-opus.js';
// Plays a whole meeting behind one bar. A recording is many short pieces, and a
// browser writes them with no length inside, so the browser's own bar jumps to
// the end. The lengths are known here, so the bar covers the meeting from start
// to finish, and each piece is turned into plain sound that can be started anywhere.
//
//   const player=createPlayer({list,read,report});host.append(player.box);await player.start(index,ms);
//   list: [{id,c:{index,durationMs,mime}}] in order. read(id,c) gives the bytes.
import {pcmWav} from './audio.js';
const el=(tag,cls,attrs={})=>{const n=document.createElement(tag);if(cls)n.className=cls;for(const [k,v] of Object.entries(attrs))n.setAttribute(k,v);return n;};
export const playTime=s=>{s=Math.max(0,Math.floor(s+.001));const p=n=>String(n).padStart(2,'0');return s>=3600?Math.floor(s/3600)+':'+p(Math.floor(s/60)%60)+':'+p(s%60):Math.floor(s/60)+':'+p(s%60);};
export function createPlayer({list,read,report=()=>{}}){
 // What a piece shares with the next one is heard once. A gap between them stays as short as it is in the files.
 const lengths=list.map((x,i)=>{const d=x.c.durationMs,n=list[i+1],until=n&&n.id===x.id?n.c.startMs-x.c.startMs:d;return (until>0&&d-until>0&&d-until<=1000?until:d)/1000;});
 const starts=[];let total=0;for(const s of lengths){starts.push(total);total+=s;}
 const box=el('div','meeting-player',{role:'group','aria-label':'Meeting playback'}),toggle=el('button','meeting-play',{type:'button'}),bar=el('input','',{type:'range',min:'0',max:total.toFixed(1),step:'0.1','aria-label':'Position'}),time=el('span','meeting-player-time'),node=el('audio');
 bar.value='0';node.preload='auto';box.append(toggle,bar,time,node);
 const C=globalThis.AudioContext||globalThis.webkitAudioContext,ready=new Map();let context=null,now=-1,next=-1,position=0,wanted=false,held=false,turn=0,closed=false,url=null;
 // Plain sound of one piece: it has a length and starts anywhere, in every browser.
 const piece=i=>{if(!list[i])return null;let p=ready.get(i);if(p)return p;p=(async()=>{const {id,c}=list[i],bytes=await read(id,c);try{context??=new C();const d=await decodeClip(context,bytes),keep=lengths[i]<c.durationMs/1000?Math.round(lengths[i]*d.sampleRate):d.length,mono=d.getChannelData(0).subarray(0,keep);if(d.numberOfChannels>1){const mix=mono.slice(),other=d.getChannelData(1);for(let k=0;k<mix.length;k++)mix[k]=(mix[k]+other[k])/2;return new Blob([pcmWav(mix,d.sampleRate)],{type:'audio/wav'});}return new Blob([pcmWav(mono,d.sampleRate)],{type:'audio/wav'});}catch(e){if(closed)throw e;return new Blob([bytes],{type:c.mime});}})();p.catch(()=>ready.delete(i));ready.set(i,p);return p;};
 const draw=()=>{const s=held?Number(bar.value):position;if(!held)bar.value=String(Math.min(total,position));bar.style.setProperty('--at',(total?Math.min(100,s/total*100):0)+'%');bar.setAttribute('aria-valuetext',playTime(s)+' of '+playTime(total));time.textContent=playTime(s)+' / '+playTime(total);/* Safari drops a press when the sign under it is replaced meanwhile, so it changes only when it has to */const sign=wanted?'❚❚':'▶';if(toggle.textContent!==sign){toggle.textContent=sign;toggle.setAttribute('aria-label',wanted?'Pause':'Play');}};
 const at=s=>{let i=0;while(i<list.length-1&&s>=starts[i+1])i++;return i;};
 async function go(s,play){
  const mine=++turn;s=Math.max(0,Math.min(total,s));position=s;wanted=play;const i=next=at(s);draw();
  if(i!==now){node.pause();const blob=await piece(i);if(closed||mine!==turn)return;now=i;for(const k of ready.keys())if(k!==i&&k!==i+1)ready.delete(k);if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(blob);const known=new Promise(ok=>{node.onloadedmetadata=node.onerror=ok;});node.src=url;await known;if(closed||mine!==turn)return;}
  const inside=s-starts[i];if(Math.abs(node.currentTime-inside)>.05)node.currentTime=Number.isFinite(node.duration)?Math.min(inside,Math.max(0,node.duration-.02)):inside;
  if(play){void piece(i+1)?.catch(()=>{});try{await node.play();}catch{if(mine===turn&&!closed){wanted=false;draw();}}}
 }
 const run=(s,play)=>go(s,play).catch(e=>{wanted=false;draw();if(!closed)report(e);});
 // While another piece is on its way, the old one has no say in where the bar stands.
 node.ontimeupdate=()=>{if(now<0||next!==now||node.seeking||closed)return;position=starts[now]+Math.min(node.currentTime,lengths[now]);draw();};
 node.onended=()=>{if(next!==now||!node.ended)return;if(now+1<list.length)void run(starts[now+1],wanted);else{position=total;wanted=false;draw();}};
 toggle.onclick=()=>{if(wanted){wanted=false;turn++;node.pause();draw();}else void run(position>=total-.05?0:position,true);};
 bar.oninput=()=>{held=true;draw();};bar.onchange=()=>{const s=Number(bar.value);held=false;void run(s,wanted);};
 bar.onkeydown=e=>{const step={ArrowLeft:-5,ArrowDown:-5,ArrowRight:5,ArrowUp:5}[e.key];if(!step)return;e.preventDefault();void run(position+step,wanted);};
 draw();
 return {box,audio:node,start:(index=0,ms=0)=>run((starts[Math.max(0,index)]||0)+ms/1000,true),
  close(){closed=true;turn++;node.pause();node.removeAttribute('src');if(url)URL.revokeObjectURL(url);ready.clear();void context?.close?.().catch(()=>{});box.remove();}};
}
