// Offline support for the standalone web app. Installed and embedded copies
// already have their files locally.
import {isNativeOrEmbedded} from './pwa-install.js';
if(window.top===window.self&&!isNativeOrEmbedded()&&window.isSecureContext&&'serviceWorker' in navigator){
 const worker=new URL('../notebooks-sw.js',import.meta.url);
 navigator.serviceWorker.register(worker,{scope:new URL('../',import.meta.url).pathname,updateViaCache:'none'}).catch(()=>{});
}
