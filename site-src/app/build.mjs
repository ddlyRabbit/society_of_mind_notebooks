// Puts the web app at site/app from the apps' own shared code.
//   node site-src/app/build.mjs [folder that holds the app's web/]
// The shared code stays as it is in the repository. This build adds the sign-in
// screen, fills in the public web settings and makes the few changes in EDITS;
// each must match exactly once, so a change in the app is noticed here.
import fs from 'node:fs';import path from 'node:path';import {execFileSync} from 'node:child_process';import {createHash} from 'node:crypto';
const here=path.dirname(new URL(import.meta.url).pathname),root=path.resolve(here,'../..'),out=path.join(root,'site/app');
const S=JSON.parse(fs.readFileSync(path.join(here,'settings.json'),'utf8')),from=process.argv[2]||root,web=path.join(from,'web');
fs.rmSync(out,{recursive:true,force:true});fs.cpSync(web,out,{recursive:true});
// Not used on the web: phone and Microsoft parts, and the handwriting reader's pages.
for(const f of ['_headers','microsoft-auth-redirect.html','native-pencil-host.js','trocr-worker.mjs','vendor/ocr','vendor/msal-browser-5.32.0.mjs','vendor/msal-redirect-bridge-5.32.0.mjs','vendor/msal-browser-LICENSE.md','vendor/msal-common-LICENSE.md','vendor/apple-signin.png','vendor/apple-signin-white.png'])fs.rmSync(path.join(out,f),{recursive:true,force:true});
const read=f=>fs.readFileSync(path.join(out,f),'utf8'),write=(f,s)=>fs.writeFileSync(path.join(out,f),s);
const edit=(f,pairs)=>{let s=read(f);for(const [a,b] of pairs){if(a instanceof RegExp){if(!a.test(s))throw Error(f+' changed, look at this edit again: '+a);s=s.replace(a,b);continue;}if(s.split(a).length!==2)throw Error(f+' changed, look at this edit again: '+a.slice(0,90));s=s.replace(a,()=>b);}write(f,s);};
// Speech: the engine in speech/dist, one build that every browser with a graphics chip can load.
const dist=path.join(here,'speech/dist'),spec=Object.fromEntries(['som-web-speech.mjs','som-web-speech.wasm'].map(f=>{const b=fs.readFileSync(path.join(dist,f));return [f,{bytes:b.length,sha256:createHash('sha256').update(b).digest('hex')}];}));
fs.cpSync(dist,path.join(out,'vendor/meeting-ggml'),{recursive:true});fs.copyFileSync(path.join(here,'speech/web-speech-fit.js'),path.join(out,'src/web-speech-fit.js'));
const SPEECH={
 'src/meeting-ggml-model.js':[['GGML_WEBGPU_RELEASE_VERIFIED=false','GGML_WEBGPU_RELEASE_VERIFIED=true'],['webgpu-jspi-graph-v1','webgpu-web-app-v1'],[/GGML_WEBGPU_RUNTIME_FILES=Object\.freeze\(.*\);/,'GGML_WEBGPU_RUNTIME_FILES=Object.freeze('+JSON.stringify(spec)+');']],
 'src/meeting-ggml-webgpu-gate.js':[["||typeof wasm?.promising!=='function'||typeof wasm?.Suspending!=='function'",''],
  // The model always works through a whole half-minute window, however short the clip.
  ['elapsedMs>samples/16*WEBGPU_MAX_WARM_RTF','elapsedMs>30000*WEBGPU_MAX_WARM_RTF']],
 'src/meeting-ggml-engine.js':[["'som-selected-webgpu'","'som-web-speech'"],
  [" // The separately patched native Dawn"," if(mod.ccall)for(const [n,k] of [['som_init',0],['som_transcribe',2],['som_probe',2],['som_close',0],['som_gpu_probe',0]])mod['_'+n]=(...a)=>mod.ccall(n,'number',Array(k).fill('number'),a,{async:true});\n // The separately patched native Dawn"]],
 'src/meeting-ggml-worker.js':[['try{if(chosenBackend===WEBGPU_BACKEND)await testActual(opened);check();','try{check();']],
 'src/meeting-web-ggml.js':[["let backend=null;if(","const fit=await (await import('./web-speech-fit.js')).webSpeechFit();if(!fit.ok)return {available:false,reason:fit.reason};let backend=null;if("],[/som-selected-webgpu\.(mjs|wasm)/g,'som-web-speech.$1']]
};
const EDITS={
 'src/app.js':[['const webDrive=standaloneWeb?','const webDrive=globalThis.somWeb?.drive??(standaloneWeb?'],['config:webCloudConfig.google}):null;','config:webCloudConfig.google}):null);']],
 'src/web-google-drive.js':[
  ['fields=user(permissionId,displayName)','fields=user(permissionId,displayName,emailAddress)'],
  ['makeId=()=>crypto.randomUUID()}={}){','makeId=()=>crypto.randomUUID(),hint=()=>null,onIdentity=()=>{}}={}){'],
  ['return {accountId:u.permissionId,displayName:cleanName(u.displayName)};','onIdentity({email:typeof u.emailAddress===\'string\'?u.emailAddress.slice(0,254):null});return {accountId:u.permissionId,displayName:cleanName(u.displayName)};'],
  // Someone who signed in here before is not asked to choose an account again.
  ["client.requestAccessToken({prompt:mode==='full'?'select_account consent':'select_account',","const known=hint();client.requestAccessToken({prompt:mode==='full'?'select_account consent':known?'':'select_account',...(known?{login_hint:known}:{}),"]],
 ...SPEECH,
 'notebooks-sw.js':[["new URL('index.html',base)","new URL('./',base)"]],
 'notebooks.webmanifest':[['"start_url":"./index.html"','"start_url":"./"']],
 'index.html':[
  ['<title>SoM Notebooks</title>','<title>Notebooks on the web</title><meta name="robots" content="noindex"><meta name="description" content="Open your Notebooks in the browser. Sign in with Google.">'],
  ['<link rel="stylesheet" href="./style.css">','<link rel="stylesheet" href="./style.css"><link rel="stylesheet" href="./gate.css">'],
  ['</head><body>','</head><body class="at-door">'+fs.readFileSync(path.join(here,'door.html'),'utf8').trim()+'<div id="appBody" hidden>'],
  ['<script type="module" src="./src/app.js"></script>','</div><script type="module" src="./src/web-gate.js"></script>']]
};
for(const [f,p] of Object.entries(EDITS))edit(f,p);
// One mark everywhere: the web app wears the site's own icon.
for(const [a,b] of [['icon.png','notebooks-192.png'],['icon-512.png','notebooks-512.png']])fs.copyFileSync(path.join(root,'site',a),path.join(out,b));
fs.copyFileSync(path.join(here,'gate.css'),path.join(out,'gate.css'));fs.copyFileSync(path.join(here,'gate.js'),path.join(out,'src/web-gate.js'));
write('src/web-cloud-config.js',`// Public identifiers only. Written by site-src/app/build.mjs.\nexport const webCloudConfig=Object.freeze({google:Object.freeze({enabled:${S.signIn},origin:${JSON.stringify(S.origin)},clientId:${JSON.stringify(S.clientId)}}),membership:Object.freeze({enabled:false}),microsoft:Object.freeze({enabled:false})});\n`);
// The files kept for opening quickly next time: everything small and public.
const list=fs.readdirSync(out,{recursive:true}).map(String).filter(f=>fs.statSync(path.join(out,f)).isFile()&&!/^notebooks-sw|^vendor\/meeting-ggml\//.test(f)).sort(),lazy=fs.readdirSync(path.join(out,'vendor/meeting-ggml')).map(f=>'vendor/meeting-ggml/'+f).sort(),h=createHash('sha256');
for(const f of ['notebooks-sw.js',...list,...lazy]){h.update(f+'\0');h.update(fs.readFileSync(path.join(out,f)));}
write('notebooks-sw-assets.js',`// Written by site-src/app/build.mjs. Public files only.\nconst SHELL_VERSION=${JSON.stringify(h.digest('hex').slice(0,20))};\nconst SHELL_FILES=${JSON.stringify(list.map(f=>f==='index.html'?'./':f),null,1)};\nconst LAZY_SHELL_FILES=${JSON.stringify(lazy)};\n`);
console.log('web app:',list.length,'files',Math.round(list.reduce((n,f)=>n+fs.statSync(path.join(out,f)).size,0)/1024),'KB');
