// The first 500 people who connect Google Drive get sync free for life. Then signing up stops.
// The app asks our server before it makes someone's first folder in Drive. No account, name or note
// goes along. Whoever has notebooks in Drive already is never asked about. Without an answer people
// get in: about 500 is near enough. Who signed up is counted from the list in people.js.
const ADDRESS='https://notebooks.societyofmind.co/api/places',WAIT=6000;
export const FULL='Signups are full. Notebooks works without signing in.';
export const FULL_WEB='Signups are full. The apps work without signing in.';
const late=()=>new Promise((_,no)=>setTimeout(()=>no(Error('No answer')),WAIT));
async function send(){
 const plugins=globalThis.Capacitor?.Plugins;
 if(globalThis.somDesktop?.native===true)return plugins.WorkspaceNative.signupPlaces({});
 if(globalThis.Capacitor?.isNativePlatform?.()){const r=await plugins.CapacitorHttp.request({url:ADDRESS,method:'GET',headers:{'Content-Type':'application/json'},connectTimeout:WAIT,readTimeout:WAIT});return typeof r.data==='string'?JSON.parse(r.data):r.data;}
 return (await fetch('/api/places',{credentials:'omit',cache:'no-store'})).json();
}
/** False only when the server says that all places are taken. */
export async function placeLeft(ask=send){try{return (await Promise.race([ask(),late()]))?.open!==false;}catch{return true;}}
