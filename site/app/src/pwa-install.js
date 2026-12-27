// An explicit, user-initiated PWA install. Browsers are free to withhold
// installability or their prompt; manual instructions never pretend to install.
export function isNativeOrEmbedded() {
  return window.top !== window.self || window.tabletOffline || window.__somIOSNative === true ||
    ['capacitor:', 'file:'].includes(location.protocol) ||
    (location.protocol==='https:'&&location.hostname==='localhost'&&!location.port) ||
    Boolean(window.Capacitor?.isNativePlatform?.() || window.Capacitor?.Plugins?.WorkspaceNative ||
      window.notebooksDeviceBridge || window.webkit?.messageHandlers?.notebooksDevice);
}
const modes=['standalone','window-controls-overlay','minimal-ui','fullscreen'];
function instructions(name) {
  const ua=navigator.userAgent||'';
  const ios=/iPad|iPhone|iPod/.test(ua)||(/Macintosh/.test(ua)&&navigator.maxTouchPoints>1);
  if (ios) return 'In Safari, tap Share, then Add to Home Screen. If you are in another browser, open this page in Safari first.';
  if (/Android/.test(ua)) return 'Open your browser menu (⋮), then choose Install app or Add to Home screen. If neither is available, try Chrome.';
  if (/Macintosh/.test(ua)&&/Safari/.test(ua)&&!/(Chrome|Chromium|Edg)/.test(ua))
    return 'In Safari on macOS Sonoma or newer, choose File → Add to Dock. On older macOS versions, use Chrome.';
  if (/Edg\//.test(ua)) return 'Open the Edge menu (⋯), choose Apps, then Install this site as an app.';
  if (/Chrome|Chromium/.test(ua)) return 'Open the Chrome menu (⋮), choose Cast, save and share, then Install page as app. An install icon may also appear in the address bar.';
  return 'If your browser offers Install app or Add to Home Screen, choose that option. Chrome and Edge support installation on compatible desktops.';
}
export function mountWebInstall(button, name) {
  if (!button || button.dataset.pwaWired) return;
  button.dataset.pwaWired='1';
  if (isNativeOrEmbedded() || !window.isSecureContext) { button.hidden=true; return; }
  let promptEvent=null,installed=false,pending=false,details;
  const queries=modes.map(mode=>matchMedia('(display-mode: '+mode+')'));
  const standalone=()=>navigator.standalone===true||queries.some(q=>q.matches);
  const paint=()=>{button.hidden=installed||standalone()||isNativeOrEmbedded();button.disabled=pending;};
  const showInstructions=()=>{
    if (!details) {
      details=document.createElement('dialog');
      details.className='pwa-install-help';
      details.setAttribute('aria-label','Install '+name);
      const title=document.createElement('h2');title.textContent='Install '+name;
      const explanation=document.createElement('p'); explanation.textContent=instructions(name);
      const close=document.createElement('button');close.type='button';close.textContent='Done';close.onclick=()=>details.close();
      details.append(title,explanation,close);document.body.append(details);
      details.addEventListener('close',()=>{if(!button.hidden)button.focus()});
    }
    if (!details.open) {
      if (typeof details.showModal==='function')details.showModal();
      else window.alert(instructions(name));
    }
  };
  const offer=e=>{
    if (button.hidden||installed||standalone()) return;
    if (typeof e.prompt!=='function') return;
    e.preventDefault();promptEvent=e;
  };
  addEventListener('beforeinstallprompt',offer);
  addEventListener('appinstalled',()=>{installed=true;promptEvent=null;if(details?.open)details.close();paint()});
  queries.forEach(q=>q.addEventListener?.('change',paint));
  button.addEventListener('click',async()=>{
    if (installed||standalone()||pending||isNativeOrEmbedded())return;
    const captured=promptEvent;
    if (typeof navigator.install!=='function'&&!captured) {showInstructions();return}
    pending=true;paint();
    try {
      if (typeof navigator.install==='function') {
        // Experimental, feature-detected. The method is invoked synchronously
        // from the click, preserving browser user activation.
        await navigator.install();installed=true;promptEvent=null;
      } else {
        promptEvent=null;const result=await captured.prompt();
        const choice=result?.outcome?result:await captured.userChoice;
        if (choice?.outcome==='accepted')installed=true;
      }
    } catch (error) {
      // Cancellation is not an error or invitation to pester. Another
      // explicit click can open the instructions if the prompt was consumed.
      promptEvent=null;
      if (error?.name!=='AbortError')showInstructions();
    } finally {pending=false;paint()}
  });
  paint();
}
