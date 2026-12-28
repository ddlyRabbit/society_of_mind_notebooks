// Optional standalone native device capability from the trusted top-level app.
// Embedded Learn obtains its capability only from its verified parent adapter.
(() => {
  if(window!==window.top)return;
  const canonical=(location.protocol==="capacitor:"||location.protocol==="https:")&&location.hostname==="localhost"&&!location.port&&["","/","/index.html"].includes(location.pathname);
  if(!canonical)return;
  const ios=window.webkit?.messageHandlers?.notebooksDevice,android=window.notebooksDeviceBridge;
  if(!ios?.postMessage&&!android?.postMessage)return;
  const pending=new Map(),session=crypto.randomUUID();
  if(android?.postMessage)android.onmessage=event=>{
    try{const value=JSON.parse(event.data),request=pending.get(value.id);if(!request)return;
      pending.delete(value.id);clearTimeout(request.timer);
      value.result?.error?request.reject(Error(value.result.error)):request.resolve(value.result||{});
    }catch{}
  };
  const send=(method,args={})=>{
    if(ios?.postMessage)return ios.postMessage({method,session,...args});
    return new Promise((resolve,reject)=>{
      const id=crypto.randomUUID(),timer=setTimeout(()=>{pending.delete(id);reject(Error("Device action expired"));},method==="takeQuickNote"?30000:method==="scanDocument"?3600000:300000);
      pending.set(id,{resolve,reject,timer});android.postMessage(JSON.stringify({id,method,session,...args}));
    });
  };
  const api=Object.freeze({
    probe:()=>send("probe"),
    takeQuickNote:()=>send("takeQuickNote"),
    scanDocument:()=>send("scanDocument"),
    authenticateNotebook:({challenge,docId,owner,action})=>send("authenticateNotebook",{challenge,docId,owner,action})
  });
  Object.defineProperty(window,"notebooksDevice",{value:api,writable:false,configurable:false});
})();
