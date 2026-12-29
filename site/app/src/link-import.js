// Explicit public-link capture. Never navigate a WebView to untrusted HTML, run
// page scripts, request credentials, fetch subresources, or call a converter.
import {MAX_PDF_BYTES,validatePdf,readTransfer,responseFileName} from './library.js';
import {abortIfNeeded} from './pdf-byte-source.js';
import {PDFDocument,StandardFonts,rgb,PDFString} from '../vendor/pdf-lib.mjs';
export const LINK_LIMITS=Object.freeze({htmlBytes:4*1024*1024,textChars:250000,blocks:4000,pages:220,timeoutMs:300000});
const FALLBACK='Open the page in your browser, use Print > Save as PDF (or Share > Print on mobile), then choose Import PDF here.';
export const fallbackInstructions=FALLBACK;
const fallback=message=>Error(`${message} ${FALLBACK}`);
export function checkedLink(raw){
 let u;try{u=new URL(String(raw).trim());}catch{throw Error('Enter a valid public HTTPS link.');}
 const host=u.hostname.toLowerCase().replace(/^\[|\]$/g,'').replace(/\.$/,'');
 if(u.protocol!=='https:'||u.username||u.password||u.port||u.href.length>4096||host.includes(':')||!host.includes('.')||/^(?:\d+\.){3}\d+$/.test(host)||/(?:^|\.)(?:localhost|local|internal|lan|test|home|onion|invalid)$/.test(host))throw Error('Only public HTTPS links without credentials, IP addresses, private hosts or unusual ports are supported.');
 return u;
}
const normalized=s=>String(s||'').replace(/\u00ad/g,'').replace(/\s+/gu,' ').trim();
const htmlMime=m=>/^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/i.test(m||'');
const pdfMime=m=>/^application\/pdf(?:\s*;|$)/i.test(m||'');
const hasPdfHeader=b=>/%PDF-[12]\.\d/.test(new TextDecoder('ascii').decode(b.subarray(0,1024)));
const filename=(name,u)=>String(name||u.pathname.split('/').pop()||'Downloaded.pdf').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g,'').slice(0,170)||'Downloaded.pdf';
function result(bytes,mime,source,name){
 if(hasPdfHeader(bytes))return {kind:'pdf',bytes:validatePdf(bytes),name:filename(name,source),sourceUrl:source.href};
 if(htmlMime(mime)){
  if(bytes.length>LINK_LIMITS.htmlBytes)throw fallback('The webpage is too large for local capture.');
  return {kind:'html',html:decodeHtml(bytes,mime),sourceUrl:source.href};
 }
 throw fallback('This link did not return a supported PDF or HTML page.');
}
function decodeHtml(bytes,mime){
 const head=new TextDecoder('ascii').decode(bytes.subarray(0,4096));
 const charset=String(mime).match(/charset\s*=\s*["']?([\w-]+)/i)?.[1]||head.match(/<meta[^>]+charset\s*=\s*["']?([\w-]+)/i)?.[1]||'utf-8';
 try{return new TextDecoder(charset,{fatal:true}).decode(bytes);}catch{throw fallback('The webpage uses a character encoding this local reader cannot safely decode.');}
}
async function readWeb(u,{signal,onProgress}){
 const ctl=new AbortController();const abort=()=>ctl.abort(signal?.reason||new DOMException('Aborted','AbortError'));
 signal?.addEventListener('abort',abort,{once:true});if(signal?.aborted)abort();
 const timer=setTimeout(()=>ctl.abort(new DOMException('Link capture timed out','TimeoutError')),LINK_LIMITS.timeoutMs);
 let r,reader;try{
  try{r=await fetch(u.href,{signal:ctl.signal,credentials:'omit',mode:'cors',redirect:'error',referrerPolicy:'no-referrer',cache:'no-store',headers:{Accept:'application/pdf, text/html, application/xhtml+xml'}});}catch(error){if(signal?.aborted)throw error;if(ctl.signal.aborted)throw fallback('Link capture timed out.');let e=fallback('The page does not allow a private cross-origin download here.');e.webBlocked=true;throw e;}
  if(!r.ok)throw fallback(`The source refused the request (${r.status}).`);
  const mime=r.headers.get('content-type')||'',limit=htmlMime(mime)?LINK_LIMITS.htmlBytes:MAX_PDF_BYTES,total=Number(r.headers.get('content-length'))||0;
  if(!htmlMime(mime)&&!pdfMime(mime)&&!/^(?:application\/octet-stream|binary\/octet-stream)(?:\s*;|$)/i.test(mime)&&mime)throw fallback('Unsupported source format.');
  if(total>limit)throw fallback('The linked file exceeds the local size limit.');
  reader=r.body?.getReader();if(!reader)throw fallback('Bounded streaming is unavailable on this browser.');
  const parts=[];let size=0;for(;;){abortIfNeeded(ctl.signal);const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>limit)throw fallback('The linked file exceeds the local size limit.');parts.push(value);onProgress({phase:'downloading',loaded:size,total});}
  const bytes=new Uint8Array(size);let pos=0;for(const part of parts){bytes.set(part,pos);pos+=part.byteLength;}
  return result(bytes,mime,u,responseFileName(r.headers.get('content-disposition')));
 }finally{clearTimeout(timer);signal?.removeEventListener('abort',abort);if(reader){try{await reader.cancel();}catch{}reader.releaseLock();}}
}
async function readNative(u,bridge,allowHtml,{signal,onProgress}){
 abortIfNeeded(signal);let response;try{response=await bridge.downloadPdf({url:u.href,maxBytes:MAX_PDF_BYTES,allowHtml,maxHtmlBytes:LINK_LIMITS.htmlBytes});}catch(error){if(signal?.aborted)throw error;throw fallback('A private copy could not be downloaded from this link.');}
 const mime=response?.mimeType||'application/pdf';const bytes=await readTransfer(bridge,response,htmlMime(mime)?LINK_LIMITS.htmlBytes:MAX_PDF_BYTES,{signal,onProgress});abortIfNeeded(signal);
 // Every native redirect is validated on the Android transport. The original
 // submitted URL remains the citation (no automatic follow-on web request).
 return result(bytes,mime,u,responseFileName(response.contentDisposition)||response.name);
}
export async function loadLink(raw,{signal,onProgress=()=>{}}={}){
 const u=checkedLink(raw),bridge=globalThis.Capacitor?.Plugins?.WorkspaceNative,platform=globalThis.Capacitor?.getPlatform?.();
 // Android's bounded DNS-pinned transport handles both types. iOS's existing
 // direct PDF downloader retains its existing route; HTML uses CORS only.
 // No arbitrary native HTML navigation, private-network or auth relaxation.
 if(bridge?.downloadPdf&&(platform==='android'||/\.pdf$/i.test(u.pathname)))return readNative(u,bridge,platform==='android',{signal,onProgress});
 try{return await readWeb(u,{signal,onProgress});}catch(e){if(bridge?.downloadPdf&&e.webBlocked&&platform==='ios')return readNative(u,bridge,false,{signal,onProgress});throw e;}
}
const OMIT=new Set(['SCRIPT','STYLE','LINK','NOSCRIPT','IFRAME','OBJECT','EMBED','SVG','MATH','TEMPLATE','VIDEO','AUDIO','CANVAS','FORM','INPUT','BUTTON','SELECT','TEXTAREA','NAV','ASIDE','FOOTER','HEADER','DIALOG','META','BASE']);
const BLOCK=new Set(['P','DIV','SECTION','ARTICLE','MAIN','H1','H2','H3','H4','H5','H6','UL','OL','LI','TABLE','THEAD','TBODY','TFOOT','TR','TD','TH','PRE','BLOCKQUOTE','DL','DT','DD','FIGURE','FIGCAPTION','HR']);
const redFlag=/\b(?:paywall|subscription-wall|metered-content|subscriber-only|premium-only|login-wall|sign-in-wall|access-gate|gated-content)\b/i;
const restrictedText=/\b(?:subscribe to (?:continue|unlock|read (?:the rest|this article))|sign in to continue reading|log in to continue reading|subscriber[- ]only (?:article|content)|(?:this|the) article is (?:only )?for subscribers|unlock (?:the rest of|this) article|you have reached your (?:free |article )?limit|access to this (?:article|content) requires)\b/i;
function hidden(n){return n.nodeType===1&&(n.hasAttribute('hidden')||n.hasAttribute('inert')||n.getAttribute('aria-hidden')==='true'||/(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(n.getAttribute('style')||'')||/(?:^|\s)(?:hidden|visually-hidden|sr-only|d-none)(?:\s|$)/i.test(n.getAttribute('class')||''));}
function safeHref(raw,base){if(!String(raw||'').trim())return null;try{const u=checkedLink(new URL(raw,base).href);return u.href;}catch{return null;}}
/** Parse in a detached inert template. Never append its nodes to the live DOM.
 * Discard all styling, scripts, subresources, and hidden/gated content. */
export function extractReadableHtml(html,url){
 if(typeof html!=='string'||html.length>LINK_LIMITS.htmlBytes)throw fallback('The webpage exceeds the local text capture limit.');
 const inert=document.createElement('template');inert.innerHTML=html;const root=inert.content;
 if(root.querySelectorAll('*').length>30000)throw fallback('The webpage contains too much markup for a safe local snapshot.');
 if(restrictedText.test(normalized(root.textContent))||/"isAccessibleForFree"\s*:\s*(?:false|"false")/i.test(html)||root.querySelector('input[type="password"], [data-paywall], [data-subscription-wall], [data-premium-content]')||[...root.querySelectorAll('[class],[id]')].some(n=>redFlag.test((n.getAttribute('class')||'')+' '+(n.id||''))))throw fallback('This appears to be a sign-in or subscription page. Capture only content you are allowed to save.');
 // Honor inline-document CSS selectors that hide content; never load an external stylesheet.
 for(const style of root.querySelectorAll('style'))for(const match of String(style.textContent||'').matchAll(/([^{}]+)\{([^{}]*?(?:display\s*:\s*none|visibility\s*:\s*hidden)[^{}]*?)\}/gi)){const selector=match[1].trim();if(!selector||selector.startsWith('@'))continue;try{for(const node of root.querySelectorAll(selector))node.setAttribute('hidden','');}catch{/* Unsupported selector cannot execute. */}}
 const candidates=[...root.querySelectorAll('main,article,[role="main"]')].filter(n=>{for(let p=n;p;p=p.parentElement)if(hidden(p))return false;return true;});
 const main=candidates.find(n=>n.tagName==='MAIN'||n.getAttribute('role')==='main')||candidates.find(n=>n.tagName==='ARTICLE')||root;
 const title=normalized(root.querySelector('title')?.textContent||main.querySelector('h1')?.textContent||new URL(url).hostname).slice(0,180);
 const blocks=[];let chars=0,images=0;const links=[];const add=(kind,text)=>{text=kind==='pre'?String(text).replace(/\r\n?/g,'\n').trim():normalized(text);if(!text)return;chars+=text.length;if(chars>LINK_LIMITS.textChars||blocks.length>=LINK_LIMITS.blocks)throw fallback('The webpage exceeds the local reader’s text or structure limit.');blocks.push({kind,text});};
 function inline(n){if(n.nodeType===3)return n.nodeValue||'';if(n.nodeType!==1||hidden(n)||OMIT.has(n.tagName))return '';if(n.tagName==='IMG'){images++;const alt=normalized(n.getAttribute('alt'));return alt?` [Image: ${alt.slice(0,500)}] `:' ';}if(n.tagName==='BR')return '\n';let text=[...n.childNodes].map(inline).join('');if(n.tagName==='A'){const href=safeHref(n.getAttribute('href')||'',url);if(href&&normalized(text)){const label=normalized(text).slice(0,160);let index=links.findIndex(x=>x.href===href);if(index<0){if(links.length>=2000)throw fallback('The webpage contains too many links.');links.push({label,href});index=links.length-1;}text+=` [${index+1}]`;}}
  return text+(BLOCK.has(n.tagName)?' ':'');}
 function walk(n,depth=0){if(depth>100)throw fallback('The webpage structure is too deeply nested.');if(n.nodeType===3){add('body',n.nodeValue);return;}if(n.nodeType!==1&&n.nodeType!==11)return;
  if(n.nodeType===1&&(hidden(n)||OMIT.has(n.tagName)))return;const tag=n.tagName;
  if(/^H[1-6]$/.test(tag)){add(tag==='H1'?'heading1':'heading2',inline(n));return;}
  if(tag==='P'||tag==='BLOCKQUOTE'||tag==='FIGCAPTION'||tag==='DT'||tag==='DD'){add(tag==='BLOCKQUOTE'?'quote':'body',inline(n));return;}
  if(tag==='PRE'){add('pre',inline(n));return;}
  if(tag==='LI'){const nested=[...n.children].filter(c=>c.tagName==='UL'||c.tagName==='OL');const label=n.parentElement?.tagName==='OL'?(Array.from(n.parentElement.children).filter(c=>c.tagName==='LI').indexOf(n)+1)+'. ':'• ';add('list',label+[...n.childNodes].filter(c=>!nested.includes(c)).map(inline).join(''));for(const child of nested)walk(child,depth+1);return;}
  if(tag==='TR'){add('table',[...n.children].filter(c=>c.tagName==='TH'||c.tagName==='TD').map(c=>normalized(inline(c))).join('  |  '));return;}
  if(tag==='IMG'){images++;const alt=normalized(n.getAttribute('alt'));if(alt)add('body',`[Image: ${alt.slice(0,500)}]`);return;}
  let pending='';const flush=()=>{add('body',pending);pending='';};
  for(const c of n.childNodes){if(c.nodeType===1&&(BLOCK.has(c.tagName)||OMIT.has(c.tagName))){flush();walk(c,depth+1);}else pending+=inline(c);}
  flush();
 }
 walk(main);
 const text=blocks.map(b=>b.text).join(' ');
 if(chars<35||/^(?:sign in|log in|access denied|checking your browser|just a moment|enable javascript|verify (?:that )?you are human|subscribe to continue)\b/i.test(text)&&chars<500)throw fallback('No readable public article was available without scripts or sign-in.');
 return {title,blocks,images,links,sourceUrl:url};
}
function cleanPdfText(text){return String(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g,'').replace(/\t/g,'    ').replace(/\u2028|\u2029/g,'\n');}
function wrap(text,font,size,max){const lines=[];for(const paragraph of cleanPdfText(text).split('\n')){let line='';for(const word of paragraph.split(/\s+/)){if(!word)continue;let next=line?line+' '+word:word;if(font.widthOfTextAtSize(next,size)<=max){line=next;continue;}if(line)lines.push(line);line='';for(const char of word){if(line&&font.widthOfTextAtSize(line+char,size)>max){lines.push(line);line=char;}else line+=char;}}lines.push(line||' ');}return lines;}
export async function renderReadablePdf(article,capturedAt=new Date().toISOString(),{signal}={}){
 const pdf=await PDFDocument.create(),normal=await pdf.embedFont(StandardFonts.Helvetica),bold=await pdf.embedFont(StandardFonts.HelveticaBold),mono=await pdf.embedFont(StandardFonts.Courier);
 const W=612,H=792,M=46,CONTENT=W-2*M;let page,y,pageCount=0;
 const newPage=()=>{if(++pageCount>LINK_LIMITS.pages)throw fallback('This page produces too many local PDF pages.');page=pdf.addPage([W,H]);y=H-M;page.drawText('Private web capture  |  '+pageCount,{x:M,y:20,size:8,font:normal,color:rgb(.35,.35,.4)});};
 const draw=(value,kind,link=null)=>{abortIfNeeded(signal);const font=kind==='heading1'||kind==='heading2'?bold:kind==='pre'?mono:normal,size=kind==='heading1'?18:kind==='heading2'?14:kind==='small'?9:kind==='pre'||kind==='table'?10:11,indent=kind==='list'||kind==='quote'?14:0,spacing=size*1.44;
  let lines;try{lines=wrap(value,font,size,CONTENT-indent);}catch{throw fallback('Some text uses characters not supported by the built-in PDF fonts; use browser Print to preserve it accurately.');}
  if(y-spacing*2<45)newPage();for(const line of lines){if(y-spacing<45)newPage();page.drawText(line,{x:M+indent,y:y-size,size,font,color:link?rgb(.18,.28,.52):kind==='small'?rgb(.27,.30,.37):rgb(.11,.12,.18)});if(link&&line.trim()){const annot=pdf.context.obj({Type:'Annot',Subtype:'Link',Rect:[M+indent,y-size-2,M+indent+font.widthOfTextAtSize(line,size),y+2],Border:[0,0,0],A:{Type:'Action',S:'URI',URI:PDFString.of(link)}});page.node.addAnnot(pdf.context.register(annot));}y-=spacing;}
  y-=kind==='table'?5:9;
 };
 newPage();draw(article.title,'heading1');draw(`Source: ${article.sourceUrl}`,'small',article.sourceUrl);draw(`Captured: ${capturedAt} (UTC)`, 'small');draw('Text-focused local snapshot. Interactive elements, styling and images are not reproduced. The source is unchanged.','small');
 for(let i=0;i<article.blocks.length;i++){const b=article.blocks[i];draw(b.text,b.kind);if(i%80===0)await new Promise(r=>setTimeout(r,0));}
 if(article.links?.length){draw('Links','heading2');for(const [i,link] of article.links.entries()){draw(`[${i+1}] ${link.label} — ${link.href}`,'small',link.href);}}
 abortIfNeeded(signal);pdf.setTitle(article.title);pdf.setSubject(`Source: ${article.sourceUrl}; captured ${capturedAt}`);pdf.setCreationDate(new Date(capturedAt));pdf.setCreator('Society of Mind Notebooks local link capture');const bytes=validatePdf(await pdf.save());return {kind:'html',name:article.title+'.pdf',title:article.title,bytes,sourceUrl:article.sourceUrl,capturedAt,images:article.images,pageCount};
}
export async function prepareLink(raw,options={}){
 const loaded=await loadLink(raw,options);const capturedAt=new Date().toISOString();if(loaded.kind==='pdf')return {...loaded,capturedAt};
 abortIfNeeded(options.signal);const article=extractReadableHtml(loaded.html,loaded.sourceUrl);return renderReadablePdf(article,capturedAt,options);
}
