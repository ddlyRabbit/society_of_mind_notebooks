// The photo of the person who is signed in with Google. Drive tells its address with the
// permission the app already has. A small copy stays on this device, so that it is there
// offline too, and it goes when they sign out. It is never synced or sent anywhere.
const KEY='som-account-photo',DAY=86400000,AGAIN=600000;
export const PHOTO_HOST='https://lh3.googleusercontent.com';
/** Google's own picture host only, asked for a small square. */
export function photoAddress(link){
 try{const u=new URL(link);if(typeof link!=='string'||link.length>2048||u.origin!==PHOTO_HOST||u.username||u.password||u.search||u.hash||u.pathname.length<2)return null;return u.origin+u.pathname.replace(/=[\w-]*$/,'')+'=s96-c';}catch{return null;}
}
/** In a browser: drawn once into a small picture of our own. The page may load pictures from Google's host, and nothing else from it. */
export function drawPhoto(url,{timeout=15000}={}){return new Promise((ok,no)=>{
 const img=new Image(),timer=setTimeout(()=>{img.src='';no(Error('No photo'));},timeout);img.crossOrigin='anonymous';img.referrerPolicy='no-referrer';
 img.onerror=()=>{clearTimeout(timer);no(Error('No photo'));};
 img.onload=()=>{clearTimeout(timer);try{const c=document.createElement('canvas');c.width=c.height=96;const g=c.getContext('2d'),n=Math.min(img.naturalWidth,img.naturalHeight);g.fillStyle='#fff';g.fillRect(0,0,96,96);g.drawImage(img,(img.naturalWidth-n)/2,(img.naturalHeight-n)/2,n,n,0,0,96,96);ok(c.toDataURL('image/jpeg',.9));}catch(e){no(e);}};
 img.src=url;
});}
export function createAccountPhoto({link,picture,changed=()=>{},store=globalThis.localStorage,now=()=>Date.now(),online=()=>globalThis.navigator?.onLine!==false}){
 let owner=null,tried=0,busy=false;
 const read=()=>{try{const v=JSON.parse(store.getItem(KEY)||'null');return v&&typeof v.id==='string'&&typeof v.picture==='string'&&(!v.picture||/^data:image\/(?:jpeg|png|webp);base64,/.test(v.picture))?v:null;}catch{return null;}};
 const forget=()=>{try{store.removeItem(KEY);}catch{/* nothing was kept either */}};
 async function look(id){
  if(busy||!online()||now()-tried<AGAIN)return;const kept=read();if(kept&&now()-kept.at<DAY&&now()>=kept.at)return;
  busy=true;tried=now();
  try{const url=photoAddress(await link(id)),got=url?await picture(url):'';if(owner!==id)return;try{store.setItem(KEY,JSON.stringify({id,at:now(),picture:got}));}catch{/* shown now, asked for again next time */}changed(got);}
  catch{/* offline, or no pass just now: the initial, or the photo from before, stays */}finally{busy=false;if(owner&&owner!==id)void look(owner);}
 }
 /** The photo kept for this account, or ''. Nobody signed in, or someone else: the old one is removed. */
 return {of(id){if(owner!==id){owner=id||null;tried=0;}const kept=read();if(kept&&kept.id!==owner||!owner){forget();return '';}return kept?.picture||'';},look:()=>owner?look(owner):Promise.resolve()};
}
