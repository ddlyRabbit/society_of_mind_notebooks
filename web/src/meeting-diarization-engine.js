// Anonymous speaker activity, exact Nemotron3 offline-style streaming config.
// Independent frame probabilities, no identification or persistent embeddings.
// Port of published Transformers 5.18 preprocessing and stateful model policy,
// matched to the actual independent FP32 evaluation. Reset on source/gap/recording.
export const DIAR_CONFIG=Object.freeze({rate:16000,hop:160,fft:512,mel:128,subsample:8,chunk:340,right:40,fifo:40,cache:264,update:300,speakers:8,embed:512});
const C=DIAR_CONFIG,checkPCM=x=>{if(!(x instanceof Float32Array)||!x.length||x.length>300*16000)throw Error('Invalid bounded speaker audio');for(const n of x)if(!Number.isFinite(n)||Math.abs(n)>1.0001)throw Error('Invalid speaker PCM');};
const sigmoid=x=>1/(1+Math.exp(-Math.max(-80,Math.min(80,x))));
function cat(a,b){const x=new Float32Array(a.length+b.length);x.set(a);x.set(b,a.length);return x;}
const hann=Float32Array.from({length:400},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/399));
const reverse=Uint16Array.from({length:512},(_,i)=>{let x=i,y=0;for(let j=0;j<9;j++){y=2*y+(x&1);x>>=1;}return y;});
const sin=Float64Array.from({length:256},(_,i)=>-Math.sin(2*Math.PI*i/512)),cos=Float64Array.from({length:256},(_,i)=>Math.cos(2*Math.PI*i/512));
const melBank=(()=>{const hz=m=>m<15?m*200/3:1000*Math.exp(Math.log(6.4)/27*(m-15)),mmax=15+Math.log(8)/(Math.log(6.4)/27),points=Array.from({length:130},(_,i)=>hz(i*mmax/129));return Array.from({length:128},(_,i)=>{const a=points[i],b=points[i+1],c=points[i+2],v=[];for(let k=0;k<=256;k++){const f=k*16000/512,w=Math.fround(Math.max(0,Math.min((f-a)/(b-a),(c-f)/(c-b))))*Math.fround(2/(c-a));if(w>0)v.push([k,Math.fround(w)]);}return v;});})();
function frameFeatures(sample,center,out,offset){const re=new Float64Array(512),im=new Float64Array(512);for(let j=0;j<400;j++){const i=center+j-200;const x=sample(i);const y=x===undefined?0:i===0?x:Math.fround(x-Math.fround(.97*(sample(i-1)??0)));re[reverse[j+56]]=Math.fround(y*hann[j]);}
 for(let len=2;len<=512;len*=2){const half=len/2,step=512/len;for(let k=0;k<512;k+=len)for(let j=0;j<half;j++){const a=k+j,b=a+half,f=j*step,tr=cos[f]*re[b]-sin[f]*im[b],ti=cos[f]*im[b]+sin[f]*re[b];re[b]=re[a]-tr;im[b]=im[a]-ti;re[a]+=tr;im[a]+=ti;}}
 const power=new Float32Array(257);for(let k=0;k<=256;k++){const a=Math.fround(re[k]),b=Math.fround(im[k]);power[k]=Math.fround(Math.fround(a*a)+Math.fround(b*b));}
 for(let i=0;i<128;i++){let sum=0;for(const[k,w]of melBank[i])sum+=power[k]*w;out[offset+i]=Math.fround(Math.log(Math.fround(sum)+2**-24));}
}
export function diarFeatures({sample,startFrame,frames,validFrames}){if(!Number.isSafeInteger(startFrame)||startFrame<0||!Number.isSafeInteger(frames)||frames<1||frames>3040)throw Error('Invalid speaker feature window');const out=new Float32Array(frames*128);for(let i=0;i<frames;i++){const f=startFrame+i;if(f<validFrames)frameFeatures(sample,f*160,out,i*128);}return out;}
function compress(emb,probs,sil){const n=emb.length/512,cap=264,nsp=8,budget=32,minimum=16,strong=24,weak=48,scores=new Float32Array(n*nsp),seen=new Uint32Array(nsp);
 for(let i=0;i<n;i++){const row=Array.from(probs.subarray(i*8,i*8+8)),lc=row.map(p=>Math.fround(Math.log(Math.max(1-p,.25)))),sum=Math.fround(lc.reduce((s,x)=>s+x,0));for(let j=0;j<8;j++){const p=row[j],v=Math.fround(Math.fround(Math.log(Math.max(p,.25)))-lc[j]+sum-Math.log(.5));const x=p>.5?v:-Infinity;scores[i*8+j]=x;if(x>0)seen[j]++;}}
 for(let i=0;i<n;i++)for(let j=0;j<8;j++){const k=i*8+j;if(scores[k]<=0&&probs[k]>.5&&seen[j]>=minimum)scores[k]=-Infinity;if(i>=cap)scores[k]+=Math.fround(.05);}
 for(const [k,boost] of [[strong,-2*Math.log(.5)],[weak,-Math.log(.5)]])for(let j=0;j<8;j++){const order=Array.from({length:n},(_,i)=>i).sort((a,b)=>scores[a*8+j]-scores[b*8+j]||a-b).slice(-k);for(const i of order)scores[i*8+j]+=Math.fround(boost);}
 const all=[];for(let j=0;j<8;j++)for(let i=0;i<=n;i++)all.push({k:j*(n+1)+i,score:i===n?Infinity:scores[i*8+j]});const keys=all.sort((a,b)=>a.score-b.score||a.k-b.k).slice(-cap).map(v=>v.score===-Infinity?(n+1)*8:v.k).sort((a,b)=>a-b);
 const out=new Float32Array(cap*512),p=new Float32Array(cap*8);for(let j=0;j<keys.length;j++){const i=keys[j]===(n+1)*8?n:keys[j]%(n+1);out.set(i===n?sil:emb.subarray(i*512,(i+1)*512),j*512);if(i<n)p.set(probs.subarray(i*8,(i+1)*8),j*8);}return {emb:out,prob:p};
}
// Session adapter returns exact graph outputs; all vectors ephemeral and shape checked.
export class StatefulDiarization {
 constructor({infer,check=()=>{},onFrames=()=>{}}){if(typeof infer!=='function')throw Error('Missing local speaker model');Object.assign(this,{infer,check,onFrames});this.reset();}
 reset(){this.cache=new Float32Array(0);this.fifo=new Float32Array(0);this.stored=new Float32Array(0);this.compressed=false;this.buffer=new Float32Array(0);this.offset=0;this.total=0;this.start=0;this.closed=false;}
 async push(pcm){if(this.closed)throw Error('Speaker stream closed');checkPCM(pcm);for(let k=0;k<pcm.length;k+=16000*15){this.check();const part=pcm.subarray(k,Math.min(pcm.length,k+16000*15));this.buffer=cat(this.buffer,part);this.total+=part.length;if(this.total>8*60*60*16000+16000*60)throw Error('Speaker stream exceeds recording bound');await this.drain(false);}}
 async finish(){if(this.closed)throw Error('Speaker stream closed');await this.drain(true);this.closed=true;this.buffer=new Float32Array(0);this.cache=new Float32Array(0);this.fifo=new Float32Array(0);this.stored=new Float32Array(0);}
 async drain(final){for(;;){this.check();const valid=Math.floor(this.total/160),numFrames=valid+1,num=Math.ceil(numFrames/8),cutFull=this.start+340+40;
  // Full future block includes enough samples for centered FFT and right context.
  if(!final&&this.total<(cutFull*8-1)*160+200)break;
  if(final&&this.start>=num)break;
  const end=final?Math.min(this.start+340,num):this.start+340,cut=final?Math.min(end+40,num):end+40,central=end-this.start,frames=final?Math.min(cut*8,numFrames)-this.start*8:(cut-this.start)*8;
  const sample=i=>i<0||i>=this.total?undefined:(i<this.offset?(()=>{throw Error('Speaker feature context discarded');})():this.buffer[i-this.offset]);
  const feature=diarFeatures({sample,startFrame:this.start*8,frames,validFrames:final?valid:Number.MAX_SAFE_INTEGER});const a=this.cache.length/512,b=this.fifo.length/512,c=a+b,cached=cat(this.cache,this.fifo),cmask=Array.from({length:cut-this.start},(_,i)=>(!final||(this.start+i)*8<valid)?1:0),attn=[...Array(c).fill(1),...cmask];const o=await this.infer({features:feature,frames,cached,attention:attn});this.check();
  const logits=o.logits,emb=o.emb,sil=o.sil;if(!(logits instanceof Float32Array)||logits.length!==(c+cmask.length)*8*8||!(emb instanceof Float32Array)||emb.length!==cmask.length*512||!(sil instanceof Float32Array)||sil.length!==512)throw Error('Unexpected local speaker model output shape');
  for(const arr of [logits,emb,sil])for(const x of arr)if(!Number.isFinite(x))throw Error('Invalid local speaker model output');
  const prob=new Float32Array(attn.length*8);for(let i=0;i<attn.length;i++)for(let j=0;j<8;j++){let n=0;for(let k=0;k<8;k++)n+=sigmoid(logits[(i*8+k)*8+j]);prob[i*8+j]=attn[i]*n/8;}
  let fifo=cat(this.fifo,emb.subarray(0,central*512)),newCount=fifo.length/512;
  if(newCount>40){const pop=Math.min(Math.max(300,newCount-40),newCount);this.cache=cat(this.cache,fifo.subarray(0,pop*512));this.stored=cat(this.compressed?this.stored:prob.subarray(0,a*8),prob.subarray(a*8,(a+pop)*8));fifo=fifo.slice(pop*512);if(this.cache.length/512>264){const x=compress(this.cache,this.stored,sil);this.cache=x.emb;this.stored=x.prob;this.compressed=true;}}
  this.fifo=fifo;if(this.cache.length/512>264||this.fifo.length/512>40||this.stored.length/8!==this.cache.length/512)throw Error('Speaker state overflow');
  const from=this.start*8,count=Math.max(0,Math.min(central*8,final?valid-from:central*8));if(count){const result=logits.slice(c*8*8,(c*8+count)*8);await this.onFrames({startFrame:from,frames:count,logits:result});this.check();}
  this.start=end;const retain=Math.max(0,this.start*8*160-201);if(retain>this.offset){this.buffer=this.buffer.slice(Math.min(this.buffer.length,retain-this.offset));this.offset=Math.min(retain,this.total);}
 }}
 stop(){this.reset();this.closed=true;}
}
// Activity intervals preserve all eight independent channels. Never imply
// posterior calibration or identity. Exclusivity is computed downstream.
export class SpeakerActivity {
 constructor(){this.active=Array(8).fill(null);this.intervals=[];this.frames=0;}
 push({startFrame,frames,logits}){if(startFrame!==this.frames||logits.length!==frames*8)throw Error('Non-contiguous speaker activity timeline');for(let i=0;i<frames;i++)for(let s=0;s<8;s++){const at=startFrame+i,yes=logits[i*8+s]>0;if(yes&&this.active[s]===null)this.active[s]=at;else if(!yes&&this.active[s]!==null){this.keep(s,at);}}this.frames+=frames;}
 keep(slot,end){const start=this.active[slot];if(start!==null&&end>start){if(this.intervals.length>=120000)throw Error('Speaker activity interval limit');this.intervals.push({slot,startMs:start*10,endMs:end*10});}this.active[slot]=null;}
 finish(){for(let s=0;s<8;s++)this.keep(s,this.frames);return this.intervals.sort((a,b)=>a.startMs-b.startMs||a.slot-b.slot);}
}
