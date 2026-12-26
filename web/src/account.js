// Society of Mind account is separate from optional cloud storage authorization.
// Native vault owns bearer credentials; JS only receives user metadata.
import {appleSignIn,accountHere} from './config.js';
const native=()=>globalThis.Capacitor?.isNativePlatform?.()?globalThis.Capacitor?.Plugins?.AccountNative:null;
export function installAccountUI({entry,modal,actions,button,el,close,report}){
 const api={
  async getMembershipSession(){if(!native())return null;const value=await native().getSession();return value?.canonicalId?value:null;},
  async requestMembership(path,{method='GET',body}={}){if(!native()||!/^\/membership\/v1\/(status|begin|pending|cancel|verify)$/.test(path))throw Error('Sign in in the installed app first.');return native().requestMembership({path,method,body:typeof body==='string'?JSON.parse(body):body});},
  signIn:()=>open()
 };
 globalThis.somAccount=api;
 const changed=()=>window.dispatchEvent(new Event("som-account-change"));
 async function open(){
  const status=el('p','Checking account…',{role:'status'}),controls=el('div');
  const paragraph=el('p','This optional Society of Mind account works with Learn and Notebooks. It is separate from Google Drive and from folders you choose.');
  const links=el('p');for(const [text,url] of [['Learn, our free courses','https://learn.societyofmind.co/'],['Terms','https://notebooks.societyofmind.co/terms'],['Privacy policy','https://notebooks.societyofmind.co/privacy-policy'],['Support','https://learn.societyofmind.co/support/'],['Delete account on web','https://learn.societyofmind.co/account/delete/']]){const a=el('a',text,{href:url,target:'_blank',rel:'noopener noreferrer'});a.onclick=e=>{const b=globalThis.Capacitor?.Plugins?.WorkspaceNative;if(b?.openExternalLink){e.preventDefault();b.openExternalLink({url}).catch(report);}};links.append(a,document.createTextNode(' · '));}
  if(!accountHere()){for(let i=0;i<3;i++)links.lastChild.remove();modal('About Notebooks',el('p','Notebooks is made by Society of Mind. It needs no account.'),links,actions(button('Done',close,'primary')));return;}
  modal('Society of Mind account',paragraph,status,controls,links,actions(button('Done',close,'primary')));
  if(!native()){status.textContent='Sign-in is available in the installed mobile apps. Local notebooks remain available.';return;}
  const run=(fn)=>async()=>{controls.querySelectorAll('button').forEach(b=>b.disabled=true);try{await fn();changed();await open();}catch(e){status.textContent=e.message||'Account request failed.';controls.querySelectorAll('button').forEach(b=>b.disabled=false);}};
  function providerButton(provider,action){const name=provider==='apple'?'Apple':'Google',isIOS=provider==='google'&&globalThis.Capacitor?.getPlatform?.()==='ios';const base=provider==='apple'?'apple-signin':isIOS?'google-signin-ios':'google-signin';const b=button('',action,'apple-signin');b.setAttribute('aria-label','Sign in with '+name);const picture=document.createElement('picture'),source=document.createElement('source');source.media='(prefers-color-scheme:dark)';source.srcset='./vendor/'+base+(provider==='apple'?'-white':'-dark')+'.png';const img=document.createElement('img');img.src='./vendor/'+base+'.png';img.alt='Sign in with '+name;img.width=isIOS?188:198;img.height=44;picture.append(source,img);b.append(picture);return b;}

  try{
   const session=await api.getMembershipSession();
   if(!session){status.textContent='Not signed in';controls.append(actions(
    ...(appleSignIn?[providerButton('apple',run(()=>native().signIn({provider:'apple'})))]:[]),providerButton('google',run(()=>native().signIn({provider:'google'})))));return;}
   const user=session.user||{};status.textContent='Signed in: '+(user.login||'Society of Mind account');
   const platform=globalThis.Capacitor?.getPlatform?.();
   if(!user.googleSub)controls.append(button('Link Google sign-in',run(()=>native().signIn({provider:'google',link:true}))));
   if(appleSignIn&&!user.appleLinked&&['ios','android'].includes(platform))controls.append(button('Link Apple sign-in',run(()=>native().signIn({provider:'apple',link:true}))));
   controls.append(button('Sign out',run(()=>native().signOut())));
   const deletion=el('details');deletion.append(el('summary','Delete account'),el('p','Permanent deletion removes your shared account and hosted Learn progress, quizzes, annotations and PDF copies. Your private cloud files and device-local exports remain yours. Cancel your store subscription separately. If your account is deleted and recreated, restore requires verified ownership and support review. Signing out or reinstalling does not remove your lifetime entitlement. Export work first.'));
   const input=el('input','',{type:'text',placeholder:'DELETE MY ACCOUNT',autocomplete:'off','aria-label':'Type DELETE MY ACCOUNT'});
   const del=button('Request permanent deletion',async()=>{if(input.value!=='DELETE MY ACCOUNT')return;del.disabled=true;try{const r=await native().deleteAccount({confirm:input.value});changed();controls.replaceChildren();status.textContent='Deletion queued. Save this private receipt to check completion on the web: '+r.ticket;}catch(e){status.textContent=e.message;del.disabled=false;}});del.disabled=true;input.oninput=()=>del.disabled=input.value!=='DELETE MY ACCOUNT';deletion.append(input,del);controls.append(deletion);
  }catch(e){status.textContent=e.message||'Account status unavailable. Try again when connected.';}
 }
 if(!accountHere())entry.textContent='About';
 entry.onclick=()=>open().catch(report);
 return api;
}
