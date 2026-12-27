// node server.cjs PORT ROOT  : serves a web/ folder with the models stood in for
const http=require('http'),fs=require('fs'),path=require('path');const [,,port,root,web]=process.argv;
const T={'.js':'text/javascript','.mjs':'text/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.woff2':'font/woff2','.svg':'image/svg+xml','.json':'application/json','.wasm':'application/wasm'};
const over={
 'src/meeting-ai-pack.js':`export * from './meeting-ai-pack.js?real';export const getMeetingAIStatus=async()=>structuredClone(globalThis.fix.ai);`,
 'src/meeting-speech-selector.js':`export * from './meeting-speech-selector.js?real';export const meetingSpeechSelector=async()=>({packs:{},preferred:'native-thewhisper-turbo-q5_0',available:true,create(){throw Error('no model here');}});`,
 'src/local-ai.js':`export * from './local-ai.js?real';export const localAI=async()=>globalThis.fix.local||null;`};
http.createServer((q,r)=>{const u=new URL(q.url,'http://x');let p=decodeURIComponent(u.pathname).slice(1)||'index.html';
 if(p==='gallery.html'){r.writeHead(200,{'content-type':'text/html'}).end(fs.readFileSync(path.join(__dirname,'gallery.html')));return;}
 if(!web&&over[p]&&!u.search){r.writeHead(200,{'content-type':'text/javascript'}).end(over[p]);return;}
 const f=path.join(root,p);if(!f.startsWith(path.resolve(root))||!fs.existsSync(f)||fs.statSync(f).isDirectory()){r.writeHead(404).end();return;}
 r.writeHead(200,{'content-type':T[path.extname(f)]||'application/octet-stream','cache-control':'no-store'}).end(fs.readFileSync(f));}).listen(+port,'127.0.0.1');
