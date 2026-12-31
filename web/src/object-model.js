import {cleanTable,readCells,writeCells} from './text-blocks.js';
import {mergeText,mergeCells} from './keep-both.js';
import {isFont} from './fonts.js';
import {AUDIO_TYPES,MAX_AUDIO_BYTES,MAX_AUDIO_MS,SHORT_AUDIO_MS,isAudioBytes} from './audio.js';
// Page-scoped editable object manifests; image bytes are content-addressed separately.
const ID=/^[-\w]{1,90}$/;
const validId=v=>typeof v==='string'&&ID.test(v);
const HASH=/^[a-f0-9]{64}$/;
const HEX=/^#[\da-fA-F]{6}$/;
const finite=v=>typeof v==='number'&&Number.isFinite(v);
export const MAX_IMAGE_BYTES=8*1024*1024;
export const MAX_IMAGE_INPUT_BYTES=64*1024*1024;
export const MAX_IMAGE_PIXELS=24_000_000;
// Phone cameras take photos of up to 200 megapixels. They are made smaller before they are kept.
export const MAX_PHOTO_PIXELS=210_000_000;
export function objectGeometry(g){
 const {x,y,w,h}=g??{};
 if(![x,y,w,h].every(finite)||x<0||y<0||w<.01||h<.01||x+w>1.00000001||y+h>1.00000001)throw Error('Invalid object geometry');
 return {x,y,w,h};
}
export function cleanCleanup(raw){
 if(!raw||raw.version!==1||!Array.isArray(raw.lines)||!raw.lines.length||raw.lines.length>80)throw Error('Invalid handwriting cleanup');
 const all=new Set(),lines=raw.lines.map(line=>{const g=objectGeometry(line);if(typeof line.text!=='string'||!line.text.trim()||line.text.length>500||/[\r\n]/.test(line.text)||!Array.isArray(line.ids)||!line.ids.length)throw Error('Invalid cleanup line');
 const ids=line.ids.map(id=>{if(typeof id!=='string'||!id.length||id.length>256||/[\x00-\x1f]/.test(id)||all.has(id)||all.size>=1600)throw Error('Invalid cleanup stroke ID');all.add(id);return id;});return {...g,text:line.text,ids};});return {version:1,lines};
}
export function cleanObject(o){
 if(!o||!validId(o.id)||!validId(o.pageId)||!['text','image','audio'].includes(o.kind))throw Error('Invalid page object');
 const base={id:o.id,pageId:o.pageId,kind:o.kind,...objectGeometry(o)};
 if(o.kind==='text'){
   const {text,color,fontSize,fontFamily,bold,italic,align}=o;
   if(typeof text!=='string'||text.length>16000||!HEX.test(color)||!finite(fontSize)||fontSize<.008||fontSize>.2||!isFont(fontFamily)||typeof bold!=='boolean'||typeof italic!=='boolean'||!['left','center','right'].includes(align))throw Error('Invalid typed note');
   return {...base,text,color,fontSize,fontFamily,bold,italic,align,...(o.cleanup?{cleanup:cleanCleanup(o.cleanup)}:{}),...(o.table?{table:cleanTable(o.table),...captionOf(o)}:{})};
 }
 if(o.kind==='audio'){
   if(!HASH.test(o.assetHash)||!AUDIO_TYPES.includes(o.mime)||!Number.isSafeInteger(o.assetSize)||o.assetSize<1||o.assetSize>MAX_AUDIO_BYTES||!Number.isSafeInteger(o.durationMs)||o.durationMs<1||o.durationMs>SHORT_AUDIO_MS+5000||o.longMs!==undefined&&(!Number.isSafeInteger(o.longMs)||o.longMs<=SHORT_AUDIO_MS||o.longMs>MAX_AUDIO_MS)||typeof o.name!=='string'||o.name.length>180)throw Error('Invalid voice recording manifest');
   return {...base,assetHash:o.assetHash,mime:o.mime,assetSize:o.assetSize,durationMs:o.durationMs,...(o.longMs?{longMs:o.longMs}:{}),name:o.name};
 }
 if(!HASH.test(o.assetHash)||!['image/png','image/jpeg'].includes(o.mime)||!Number.isSafeInteger(o.assetSize)||o.assetSize<1||o.assetSize>MAX_IMAGE_BYTES||!Number.isSafeInteger(o.pixelWidth)||!Number.isSafeInteger(o.pixelHeight)||o.pixelWidth<1||o.pixelHeight<1||o.pixelWidth*o.pixelHeight>MAX_IMAGE_PIXELS)throw Error('Invalid image manifest');
 if(typeof o.name!=='string'||o.name.length>180)throw Error('Invalid image name');
 return {...base,assetHash:o.assetHash,mime:o.mime,assetSize:o.assetSize,pixelWidth:o.pixelWidth,pixelHeight:o.pixelHeight,name:o.name,...(o.paperBackground===true&&o.x===0&&o.y===0&&o.w===1&&o.h===1?{paperBackground:true}:captionOf(o))};
}
export const MAX_CAPTION=300;
// A caption belongs to a table or picture. An empty one is not stored.
function captionOf(o){if(o.caption===undefined||o.caption==='')return {};if(typeof o.caption!=='string'||o.caption.length>MAX_CAPTION||/[\r\n\t]/.test(o.caption))throw Error('Invalid caption');return {caption:o.caption};}
const patchKeys=new Set(['caption','x','y','w','h','text','color','fontSize','fontFamily','bold','italic','align','table']);
export function cleanObjectPatch(patch){
 if(!patch||typeof patch!=='object'||Array.isArray(patch))throw Error('Invalid object change');
 const cleaned={};
 for(const [key,value] of Object.entries(patch)){
   if(!patchKeys.has(key))throw Error('Unknown page object field');
   if(['x','y','w','h'].includes(key)&&(!finite(value)||value<0||value>1))throw Error('Invalid object geometry');
   if(key==='text'&&(typeof value!=='string'||value.length>16000))throw Error('Invalid typed note');
   if(key==='color'&&!HEX.test(value))throw Error('Invalid text color');
   if(key==='fontSize'&&(!finite(value)||value<.008||value>.2))throw Error('Invalid font size');
   if(key==='fontFamily'&&!isFont(value))throw Error('Invalid typeface');
   if(['bold','italic'].includes(key)&&typeof value!=='boolean')throw Error('Invalid text style');
   if(key==='align'&&!['left','center','right'].includes(value))throw Error('Invalid text alignment');
   if(key==='caption')captionOf({caption:value});
   cleaned[key]=key==='table'?cleanTable(value):value;
 }
 if(['x','y','w','h'].some(k=>k in cleaned))objectGeometry(cleaned);
 return cleaned;
}
// Two devices may change one text while neither can see the other. A change therefore says what the words were
// before it (was), and every device puts the changes together in the same order. An older app ignores `was`
// and takes the last write, as before. Only the part that differs is kept: [same at the start, same at the end, between].
const pair=(s,i)=>i>0&&i<s.length&&/[\ud800-\udbff]/.test(s[i-1])&&/[\udc00-\udfff]/.test(s[i]);
function shortWas(was,now){
 const n=Math.min(was.length,now.length);let a=0,b=0;while(a<n&&was[a]===now[a])a++;if(pair(was,a)||pair(now,a))a--;
 while(b<n-a&&was[was.length-1-b]===now[now.length-1-b])b++;if(b&&(pair(was,was.length-b)||pair(now,now.length-b)))b--;
 return [a,b,was.slice(a,was.length-b)];
}
function wasText(short,now){
 if(!Array.isArray(short)||short.length!==3)return null;const [a,b,between]=short;
 return Number.isSafeInteger(a)&&Number.isSafeInteger(b)&&a>=0&&b>=0&&a+b<=now.length&&typeof between==='string'?now.slice(0,a)+between+now.slice(now.length-b):null;
}
/** What an object-patch event carries: the change, and what its words replace. */
export function objectChange(object,patch){
 const was={};for(const k of ['text','caption'])if(k in patch)was[k]=shortWas(object[k]||'',patch[k]||'');
 if(!Object.keys(was).length)return {id:object.id,patch};
 if(was.text)Object.assign(was,{h:object.h,...(object.table?{columns:object.table.widths.length}:{})});return {id:object.id,patch,was};
}
/** Cells, put together row by row. Rows added below on either side do not turn the changed rows above them into a dispute. */
function rowsTogether(base,theirs,mine){
 const whole=mergeCells(base,theirs,mine),n=base.length;if(!whole.both||theirs.length<n||mine.length<n)return whole.rows;
 const first=mergeCells(base,theirs.slice(0,n),mine.slice(0,n));return first.both?whole.rows:[...first.rows,...mergeCells([],theirs.slice(n),mine.slice(n)).rows];
}
// The same texts are put together again for every new event of a notebook; the last answers are kept.
const answers=new Map();
function together(columns,base,theirs,mine){
 const key=JSON.stringify([columns,base,theirs,mine]);let text=answers.get(key);if(text!==undefined)return text;
 text=columns?writeCells(rowsTogether(...[base,theirs,mine].map(t=>readCells(t,columns)))):mergeText(base,theirs,mine).text;
 answers.set(key,text);if(answers.size>400)answers.delete(answers.keys().next().value);return text;
}
/** A change that was made without seeing what stands there now: both stay. Null where it can only replace. */
function keepBoth(old,p,was){
 if(!was||typeof was!=='object')return null;const out={};
 if('text' in p&&old.kind==='text'&&!old.cleanup){
  const base=wasText(was.text,p.text),columns=old.table?.widths.length||0;
  if(base!==null&&base!==old.text&&p.text!==old.text&&(was.columns||0)===columns&&((p.table||old.table)?.widths.length||0)===columns){
   const text=together(columns,base,old.text,p.text);
   if(text.length<=16000&&text!==p.text){
    // Room for what either side added. Opening the note measures it exactly.
    const h=p.h??old.h,room=text===old.text?old.h:Math.max(old.h,h,old.h+h-(finite(was.h)?was.h:Math.min(old.h,h))+(p.fontSize??old.fontSize)*1.5),tall=Math.min(1,room),y=Math.max(0,Math.min(p.y??old.y,1-tall));
    Object.assign(out,{text,y,h:tall});
   }
  }
 }
 if('caption' in p&&typeof p.caption==='string'){
  const now=old.caption||'',base=wasText(was.caption,p.caption);
  if(base!==null&&base!==now&&p.caption!==now){const caption=together(0,base,now,p.caption).replace(/\s+/g,' ').trim();if(caption.length<=MAX_CAPTION)out.caption=caption;}
 }
 return out;
}
export function validateObjectEvent(e){
 const q=e.payload;
 if(e.kind==='object-add')cleanObject(q.object);
 if(e.kind==='object-patch'){if(!validId(q.id))throw Error('Invalid object ID');cleanObjectPatch(q.patch);}
 if(e.kind==='object-remove'&&!validId(q.id))throw Error('Invalid object ID');
 return e;
}
export function reduceObjects(events,pages){
 const gone=new Set(events.filter(e=>e.kind==='object-remove').map(e=>e.payload.id)),objects=new Map();
 for(const e of events){
   const q=e.payload;
   if(e.kind==='object-add'){
     const o=cleanObject(q.object);
     if(!objects.has(o.id)&&!gone.has(o.id))objects.set(o.id,o);
   }else if(e.kind==='object-patch'&&objects.has(q.id)&&!gone.has(q.id)){
     const old=objects.get(q.id),p=cleanObjectPatch(q.patch);
     // Geometry is written as one normalized box. Concurrent style edits merge
     // field-wise. Words changed on both sides are put together (keepBoth); from an
     // older app, which does not say what it replaced, the last write stands.
     if(old.kind!=='text'&&Object.keys(p).some(k=>!['x','y','w','h',...(old.kind==='image'?['caption']:[])].includes(k)))throw Error('Invalid media edit');
     objects.set(q.id,cleanObject({...old,...p,...keepBoth(old,p,q.was)}));
   }
 }
 const activePages=new Set(pages.map(p=>p.id));
 return [...objects.values()].filter(o=>activePages.has(o.pageId));
}
/** Parse dimensions before invoking an image decoder; allow only raster PNG/JPEG. */
export function imageInfo(input,pixels=MAX_IMAGE_PIXELS){
 const b=input instanceof Uint8Array?input:new Uint8Array(input);
 if(b.length<16||b.length>MAX_IMAGE_INPUT_BYTES)throw Error('Image is empty or too large');
 let width,height,mime;
 if([137,80,78,71,13,10,26,10].every((v,i)=>b[i]===v)){
   if(b.length<24||b[12]!==73||b[13]!==72||b[14]!==68||b[15]!==82)throw Error('Invalid PNG');
   const d=new DataView(b.buffer,b.byteOffset,b.byteLength);width=d.getUint32(16);height=d.getUint32(20);mime='image/png';
 }else if(b[0]===255&&b[1]===216){
   const d=new DataView(b.buffer,b.byteOffset,b.byteLength);let i=2;
   while(i+3<b.length){if(b[i++]!==255)break;while(b[i]===255)i++;const marker=b[i++];if(marker===217||marker===218)break;if(marker===1||(marker>=208&&marker<=215))continue;if(i+2>b.length)break;const n=d.getUint16(i);if(n<2||i+n>b.length)break;
     if([192,193,194,195,197,198,199,201,202,203,205,206,207].includes(marker)){if(n<8)break;height=d.getUint16(i+3);width=d.getUint16(i+5);mime='image/jpeg';break;}i+=n;
   }
 }else throw Error('Use a PNG or JPEG image');
 if(!width||!height||width*height>pixels)throw Error('Image dimensions exceed the safe limit');
 return {width,height,mime};
}
export function validateAsset(bytes,object){
 if(!(bytes instanceof Uint8Array))bytes=new Uint8Array(bytes);
 if(object.kind==='audio'){if(bytes.length!==object.assetSize||!isAudioBytes(bytes,object.mime))throw Error('Audio size or format mismatch');return bytes;}
 if(bytes.length>MAX_IMAGE_BYTES||bytes.length!==object.assetSize)throw Error('Image size mismatch');
 const info=imageInfo(bytes);
 if(info.mime!==object.mime||info.width!==object.pixelWidth||info.height!==object.pixelHeight)throw Error('Image dimensions or type mismatch');
 return bytes;
}
