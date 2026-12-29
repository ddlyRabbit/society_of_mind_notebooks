// The first 500 people who connect Google Drive get sync free for life. Then signing up stops.
// The app asks our server before it makes someone's first folder in Drive, and says "one more" after
// the first yes to the terms. No account, name or note goes along. Whoever has notebooks in Drive
// already is never asked about. Without an answer people get in: about 500 is near enough.
const ADDRESS='https://notebooks.societyofmind.co/api/places',WAIT=6000;
/** The terms that came with this offer. A yes to them, or to later ones, was counted then. */
export const SINCE='2026-12-29';
export const FULL='Signups are full. Notebooks works without signing in.';
export const FULL_WEB='Signups are full. The apps work without signing in.';
/** Is this the first yes since counting began? saved: the records of it in the person's own Drive. */
export const firstYes=saved=>!saved.some(path=>{const m=/^accepted\/terms-(\d{4}-\d\d-\d\d)\.json$/.exec(path);return m&&m[1]>=SINCE;});
const late=()=>new Promise((_,no)=>setTimeout(()=>no(Error('No answer')),WAIT));
async function send(add){
 const desktop=globalThis.somDesktop?.native===true,plugins=globalThis.Capacitor?.Plugins,method=add?'POST':'GET';
 if(desktop)return plugins.WorkspaceNative.signupPlaces({add});
 if(globalThis.Capacitor?.isNativePlatform?.()){const r=await plugins.CapacitorHttp.request({url:ADDRESS,method,headers:{'Content-Type':'application/json'},...(add?{data:{}}:{}),connectTimeout:WAIT,readTimeout:WAIT});return typeof r.data==='string'?JSON.parse(r.data):r.data;}
 const r=await fetch('/api/places',{method,credentials:'omit',cache:'no-store',...(add?{headers:{'content-type':'application/json'},body:'{}'}:{})});return r.json();
}
/** False only when the server says that all places are taken. */
export async function placeLeft(ask=send){try{return (await Promise.race([ask(false),late()]))?.open!==false;}catch{return true;}}
export async function countMe(ask=send){try{await Promise.race([ask(true),late()]);}catch{/* one that isn't counted does no harm */}}
