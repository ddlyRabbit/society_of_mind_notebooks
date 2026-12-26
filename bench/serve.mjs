// Local benchmark server. /iso is cross-origin isolated the usual way, /dip with
// Chrome's per-document header, /plain not at all.
import http from 'node:http';import fs from 'node:fs';import path from 'node:path';
const root=path.dirname(new URL(import.meta.url).pathname),models=process.env.MODELS,results=process.env.RESULTS;fs.mkdirSync(results,{recursive:true});
const type={'.js':'text/javascript','.mjs':'text/javascript','.wasm':'application/wasm'};
http.createServer((q,r)=>{const u=new URL(q.url,'http://x'),iso={'cross-origin-resource-policy':'same-origin','cross-origin-embedder-policy':'require-corp'};
 if(u.pathname==='/result'){let b='';q.on('data',x=>b+=x);q.on('end',()=>{const o=JSON.parse(b);fs.writeFileSync(path.join(results,o.label+'.json'),JSON.stringify(o,null,1));if(o.end)console.log('END',o.label);r.writeHead(204).end();});return;}
 if(['/iso','/dip','/plain'].includes(u.pathname)){const h={'content-type':'text/html','cache-control':'no-store'};if(u.pathname==='/iso')Object.assign(h,{'cross-origin-opener-policy':'same-origin','cross-origin-embedder-policy':'require-corp'});if(u.pathname==='/dip')h['document-isolation-policy']='isolate-and-require-corp';r.writeHead(200,h).end('<!doctype html><title>bench</title><script type=module src=/page.js></script>');return;}
 const f=u.pathname.startsWith('/models/')?path.join(models,path.basename(u.pathname)):u.pathname.startsWith('/audio/')?path.join(process.env.AUDIO,path.basename(u.pathname)):path.join(root,path.normalize(u.pathname));
 fs.stat(f,(e,s)=>{if(e||!s.isFile()){r.writeHead(404).end();return;}r.writeHead(200,{'content-type':type[path.extname(f)]||'application/octet-stream','content-length':s.size,...iso});fs.createReadStream(f).pipe(r);});
}).listen(8123,()=>console.log('up'));
