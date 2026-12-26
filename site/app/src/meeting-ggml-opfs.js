// Device-private, resumable exact model storage. No recording, transcript,
// account credential or user content ever enters this directory or request.
import {sha256 as incrementalSHA256} from './vendor/noble-hashes/sha2.js';
const hex=b=>Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');
const check=signal=>{if(signal?.aborted)throw new DOMException('Local speech model setup cancelled','AbortError');};
const namePattern=/^[a-zA-Z0-9._-]{1,60}$/;
export const GGML_STORE_DIR='som-meeting-exact-ggml-v1';
const MARKER='verified.json';
const stamp=f=>`${f.name}:${f.size}:${f.lastModified}`;
function validateAsset(asset){if(!asset||!namePattern.test(asset.name)||asset.name===MARKER||!Number.isSafeInteger(asset.bytes)||asset.bytes<=0||!/^([a-f0-9]{64})$/.test(asset.sha256||''))throw Error('Invalid exact model manifest');}
async function fileOf(dir,name){try{return await (await dir.getFileHandle(name)).getFile();}catch(e){if(e.name==='NotFoundError')return null;throw e;}}
async function removeMarker(dir){try{await dir.removeEntry(MARKER);}catch(e){if(e.name!=='NotFoundError')throw e;}}
async function hashFile(file,signal,h=incrementalSHA256.create()){let total=0;const reader=file.stream().getReader();try{while(true){check(signal);const r=await reader.read();if(r.done)break;h.update(r.value);total+=r.value.byteLength;}check(signal);return {h,total};}finally{if(signal?.aborted)await reader.cancel().catch(()=>{});reader.releaseLock();}}
export class GGMLModelStore{
 constructor({root=()=>navigator.storage.getDirectory(),fetchAsset=globalThis.fetch.bind(globalThis),signal,assets,runtimeId,cacheDir=GGML_STORE_DIR,estimate=()=>navigator.storage?.estimate?.()}={}){if(!Array.isArray(assets)||assets.length!==2||new Set(assets.map(a=>a.name)).size!==2||typeof runtimeId!=='string'||!runtimeId||!namePattern.test(cacheDir))throw Error('Invalid selected speech storage');for(const a of assets)validateAsset(a);Object.assign(this,{root,fetchAsset,signal,assets,runtimeId,cacheDir,estimate});this.digests=new Map();}
 async dir(){check(this.signal);const r=await this.root();check(this.signal);return r.getDirectoryHandle(this.cacheDir,{create:true});}
 async verify(file,asset,{force=false}={}){check(this.signal);if(!file||file.name!==asset.name||file.size!==asset.bytes)return false;const key=stamp(file);if(!force&&this.digests.get(key)===asset.sha256)return true;const {h,total}=await hashFile(file,this.signal);const ok=total===asset.bytes&&hex(h.digest())===asset.sha256;if(ok)this.digests.set(key,asset.sha256);return ok;}
 async status(){const dir=await this.dir(),files=[];let installed=true;for(const a of this.assets){const f=await fileOf(dir,a.name);if(!await this.verify(f,a,{force:true})){installed=false;break;}files.push(f);}
  let receipt=null;try{const f=await fileOf(dir,MARKER);if(f&&f.size<=8192)receipt=JSON.parse(await f.text());}catch{}
  const verified=installed&&receipt?.version===2&&receipt.runtimeId===this.runtimeId&&receipt.selftest===true&&receipt.files?.length===this.assets.length&&this.assets.every((a,i)=>receipt.files[i]?.name===a.name&&receipt.files[i]?.bytes===a.bytes&&receipt.files[i]?.sha256===a.sha256);
  return {installed:!!verified,verified:!!verified,runtimeVerified:!!verified,vadVerified:!!verified,sustainedSwitchVerified:!!verified&&receipt.sustainedSwitchVerified===true,files:verified?files:[]};}
 async fetchOne(dir,a,progress){check(this.signal);let existing=await fileOf(dir,a.name);if(await this.verify(existing,a)){progress(a.bytes);return existing;}await removeMarker(dir);this.digests.clear();let offset=existing?.size||0;if(offset>=a.bytes)offset=0;
  const quota=await Promise.resolve(this.estimate?.()).catch(()=>null);check(this.signal);if(Number.isFinite(quota?.quota)&&Number.isFinite(quota?.usage)&&quota.quota-quota.usage<a.bytes-offset+16*1024*1024)throw Error('Not enough free browser storage for the selected speech model');
  if(!a.url)throw Error('The immutable selected model is not available');const headers={};if(offset)headers.Range=`bytes=${offset}-`;
  const response=await this.fetchAsset(a.url,{headers,signal:this.signal,credentials:'omit',referrerPolicy:'no-referrer',cache:'no-store',redirect:'follow'});check(this.signal);
  if(response.status===200)offset=0;else if(response.status===206){const m=/^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers.get('Content-Range')||'');if(!m||Number(m[1])!==offset||Number(m[2])!==a.bytes-1||Number(m[3])!==a.bytes)throw Error('Unexpected resumed model byte range');}else throw Error('Local speech model download failed; retry when connected');
  const length=response.headers.get('Content-Length');if(length!==null&&Number(length)!==a.bytes-offset)throw Error('Unexpected model byte length');if(!response.body?.getReader)throw Error('This browser cannot stream the selected local speech model');
  const h=incrementalSHA256.create();if(offset){const {total}=await hashFile(existing.slice(0,offset),this.signal,h);if(total!==offset)throw Error('Partial model changed');}
  const handle=await dir.getFileHandle(a.name,{create:true}),writer=await handle.createWritable({keepExistingData:offset>0});if(offset)await writer.seek(offset);else await writer.truncate(0);
  const reader=response.body.getReader();let loaded=offset,closed=false;
  try{progress(loaded);while(true){check(this.signal);const r=await reader.read();if(r.done)break;const v=r.value;if(!(v instanceof Uint8Array)||loaded+v.byteLength>a.bytes)throw Error('Model exceeds pinned byte size');h.update(v);await writer.write(v);loaded+=v.byteLength;progress(loaded);}check(this.signal);await writer.close();closed=true;}
  catch(e){await reader.cancel().catch(()=>{});if(!closed){try{await writer.close();closed=true;}catch{await writer.abort().catch(()=>{});}}throw e;}
  finally{reader.releaseLock();}
  if(loaded!==a.bytes||hex(h.digest())!==a.sha256){await removeMarker(dir);throw Error('Selected speech model failed exact SHA-256 verification; retry to replace invalid bytes');}
  const final=await handle.getFile();this.digests.set(stamp(final),a.sha256);return final;
 }
 async install({progress=()=>{},selftest}={}){if(typeof selftest!=='function')throw Error('Actual local runtime self-test required');const dir=await this.dir();await removeMarker(dir);const files=[];let complete=0,total=this.assets.reduce((s,a)=>s+a.bytes,0);
  for(const a of this.assets){const f=await this.fetchOne(dir,a,loaded=>progress({loaded:complete+loaded,total}));files.push(f);complete+=a.bytes;progress({loaded:complete,total});}
  check(this.signal);const receipt=await selftest(files);check(this.signal);if(receipt?.selftest!==true)throw Error('Selected local speech runtime self-test failed');
  // OPFS File snapshot lastModified may change across getFile/read-only
  // WORKERFS mount. It is not integrity authority. Re-read and freshly stream
  // exact SHA-256 for EACH current file after the actual runtime self-test;
  // a changed timestamp with identical pinned bytes is safe, changed bytes are not.
  this.digests.clear();for(const a of this.assets){const f=await fileOf(dir,a.name);if(!await this.verify(f,a,{force:true}))throw Error('Selected model bytes changed during self-test');}
  const writer=await (await dir.getFileHandle(MARKER,{create:true})).createWritable();try{await writer.write(JSON.stringify({version:2,runtimeId:this.runtimeId,selftest:true,sustainedSwitchVerified:receipt.sustainedSwitchVerified===true,files:this.assets.map(a=>({name:a.name,bytes:a.bytes,sha256:a.sha256}))}));check(this.signal);await writer.close();}catch(e){await writer.abort().catch(()=>{});throw e;}
  return this.status();
 }
}
