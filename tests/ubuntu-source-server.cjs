// Stands in for the site and for GitHub: follows the site's own _redirects to files in two folders.
const http=require('node:http'),fs=require('node:fs'),path=require('node:path');
const [,,rules,channel,pool,port]=process.argv,GH='https://github.com/ddlyRabbit/society_of_mind_notebooks/releases/download/';
const list=fs.readFileSync(rules,'utf8').split('\n').filter(l=>l.startsWith('/apt/')).map(l=>{const [from,to]=l.split(' ');return {re:new RegExp('^'+from.replace(/[.]/g,'\\.').replace(/:(\w+)/g,'(?<$1>[^/]+)')+'$'),to};});
http.createServer((q,r)=>{const u=decodeURI(q.url);
 if(u.startsWith('/github/')){const p=u.slice(8),f=p.startsWith('notebooks-apt/')?path.join(channel,p):path.join(pool,p);if(!fs.existsSync(f)){r.writeHead(404);return r.end();}const b=fs.readFileSync(f);r.writeHead(200,{'Content-Length':b.length,'Last-Modified':fs.statSync(f).mtime.toUTCString()});return r.end(q.method==='HEAD'?undefined:b);}
 for(const {re,to} of list){const m=re.exec(u);if(!m)continue;const l=to.replace(/:(\w+)(?=[/]|$)/g,(all,k)=>m.groups?.[k]??all);if(!l.startsWith(GH))break;r.writeHead(302,{Location:'/github/'+l.slice(GH.length)});return r.end();}
 r.writeHead(404);r.end();}).listen(+port,'127.0.0.1');
