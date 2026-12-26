const q=new URLSearchParams(location.search),label=q.get('label'),engine=q.get('engine'),threads=Number(q.get('threads')||4),out={label,engine,threads,ua:navigator.userAgent,conn:{type:navigator.connection?.type??null,effective:navigator.connection?.effectiveType??null,save:navigator.connection?.saveData??null},dip:location.pathname};
const send=()=>fetch('/result',{method:'POST',body:JSON.stringify(out)});
if(engine==='fit'){const {graphicsSpeed}=await import('/fit.js');out.fit=[];for(let i=0;i<4;i++)try{out.fit.push(await graphicsSpeed());}catch(e){out.fit.push(String(e));}out.end=true;out.isolated=crossOriginIsolated;await send();}else{
const w=new Worker('/worker.js',{type:'module'});let last=performance.now(),longest=0;setInterval(()=>{const n=performance.now();longest=Math.max(longest,n-last);last=n;},50);
w.onerror=e=>{out.fail='worker: '+(e.message||'stopped');out.end=true;send();};
w.onmessage=({data:{k,v}})=>{if(k==='clip')(out.clips??=[]).push(v);else if(k==='err')(out.err??=[]).length<12&&out.err.push(v);else out[k]=v;document.title=k;if(k==='done'||k==='fail'){out.end=true;out.pageStallMs=Math.round(longest);}send();};
const clips=[['first 30 s',0,30],['5 s, warm',2,5]];w.postMessage({engine,threads,clips});

}
