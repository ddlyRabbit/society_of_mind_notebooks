// Offline support for the standalone web app. Installed and embedded copies
// already have their files locally.
import {isNativeOrEmbedded} from './pwa-install.js';
if(window.top===window.self&&!isNativeOrEmbedded()&&window.isSecureContext&&'serviceWorker' in navigator){
 const worker=new URL('../notebooks-sw.js',import.meta.url);
 const ready=navigator.serviceWorker.register(worker,{scope:new URL('../',import.meta.url).pathname,updateViaCache:'none'}).catch(()=>null);
 // A new version is fetched in the background. This page moves to it by itself: right after opening, while nobody
 // looks, or after a quiet moment. Never during a recording, an edit, a sync or an open question.
 const opened=Date.now(),had=Boolean(navigator.serviceWorker.controller);let used=opened,due=false,looked=opened;
 for(const name of ['pointerdown','keydown','wheel'])addEventListener(name,()=>{used=Date.now();},{capture:true,passive:true});
 const move=()=>{if(due&&window.notebooksCanReload?.()===true&&(document.hidden||used===opened&&Date.now()-opened<20000||Date.now()-used>30000)){due=false;location.reload();}};
 navigator.serviceWorker.addEventListener('controllerchange',()=>{if(!had)return;due=true;move();setInterval(move,1500);});
 document.addEventListener('visibilitychange',()=>{move();if(!document.hidden&&Date.now()-looked>600000){looked=Date.now();void ready.then(r=>r?.update()).catch(()=>{});}});
}
