'use strict';
// node qa/run.cjs <web-chromium|web-firefox|web-webkit|ubuntu|android> <check files…>
const L=require('./lib.cjs'),[kind,...files]=process.argv.slice(2);
(async()=>{let bad=0;for(const f of files){L.say('=====',f,kind);try{await require('./'+f+'.cjs')(kind,L);}catch(e){bad=1;console.error('STOPPED',f,e?.stack||e);L.results.push({app:kind,state:'stop',name:f,info:String(e?.message||e).slice(0,600)});}}
 require('node:fs').writeFileSync(L.OUT+'/results.json',JSON.stringify(L.results,null,1));const n=s=>L.results.filter(r=>r.state===s).length;console.log('\nTOTAL pass',n('pass'),'fail',n('fail'),'stop',n('stop'),'note',n('note'));for(const r of L.results)if(r.state==='fail'||r.state==='stop')console.log(r.state.toUpperCase(),r.app,'|',r.name,'|',r.info.slice(0,400));
 setTimeout(()=>process.exit(bad),1500);})();
