import {isNativeOrEmbedded,mountWebInstall} from './pwa-install.js';
import {mountPlatformDownloads} from './platform-downloads.js';

const nav=document.querySelector('#notebooksHomeNav'),editor=document.querySelector('#editor');
if (nav&&editor&&window.top===window.self) {
  const link=nav.querySelector('a'),install=nav.querySelector('#installNotebooksApp');
  const downloads=document.querySelector('#notebooksDownloads'),native=isNativeOrEmbedded();
  const show=()=>{nav.hidden=!editor.hidden;document.body.classList.toggle('notebooks-home-nav',!nav.hidden);if(downloads){downloads.hidden=native||!editor.hidden;if(downloads.hidden)downloads.open=false;}};
  new MutationObserver(show).observe(editor,{attributes:true,attributeFilter:['hidden']});
  show();
  if (isNativeOrEmbedded()) {
    const bridge=window.Capacitor?.Plugins?.WorkspaceNative;
    link.addEventListener('click',event=>{
      if(nav.hidden||!editor.hidden)return;
      const openNativeLearn=window.Capacitor?.getPlatform?.()==='android'&&typeof bridge?.openLearnApp==='function';
      if(!openNativeLearn&&!bridge?.openExternalLink)return;
      event.preventDefault();
      (openNativeLearn?bridge.openLearnApp():bridge.openExternalLink({url:'https://learn.societyofmind.co/'})).catch(()=>{
        const status=document.querySelector('#notebooksHomeStatus');
        status.textContent='Unable to open Learn. Open https://learn.societyofmind.co/ in your browser.';
      });
    });
  } else {
    mountWebInstall(install,'Notebooks');
    mountPlatformDownloads(downloads);
    if (window.isSecureContext&&'serviceWorker' in navigator) {
      const worker=new URL('../notebooks-sw.js',import.meta.url);
      navigator.serviceWorker.register(worker,{scope:new URL('../',import.meta.url).pathname,updateViaCache:'none'}).catch(()=>{});
    }
  }
}
