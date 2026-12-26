// Copied from Learn (tests/trocr-browser.cjs), without its PDF page planner.
// Actual pinned TrOCR (fp32) inference in Chromium; synthetic pen vectors only.
// TROCR_MODEL_FIXTURES: directory holding encoder_model.onnx,
// decoder_model_merged.onnx, tokenizer.json and ort-wasm-simd-threaded.wasm.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {chromium}=require('playwright');
const root=path.resolve(__dirname,'../web');
const fixture=process.env.TROCR_MODEL_FIXTURES;
if(!fixture)throw Error('Set TROCR_MODEL_FIXTURES to the directory holding the pinned TrOCR files.');
const modelBase='https://huggingface.co/Xenova/trocr-small-handwritten/resolve/02bea33ca09a70e2e2d91140a7e6e1a729606a5b/';
const wasm='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort-wasm-simd-threaded.wasm';
const server=http.createServer((req,res)=>{
 const target=new URL(req.url,'http://fixture').pathname;
 if(target==='/')return res.writeHead(200,{'Content-Type':'text/html'}).end('<!doctype html><title>Private OCR test</title>');
 if(target.startsWith('/__fixture/')){const name=path.basename(target),file=path.join(fixture,name);
  if(!Object.values(fixtureFiles).concat('ort-wasm-simd-threaded.wasm').includes(name)||!fs.existsSync(file))return res.writeHead(404).end();
  res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':fs.statSync(file).size});return fs.createReadStream(file).pipe(res);}
 const file=path.resolve(root,'.'+target);
 if(!file.startsWith(root+path.sep)||!fs.existsSync(file))return res.writeHead(404).end();
 const headers={'Content-Type':'application/javascript'};
 if(target==='/trocr-worker.mjs')headers['Content-Security-Policy']="default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'none'; worker-src 'none'";
 res.writeHead(200,headers).end(fs.readFileSync(file));
});
// Simple single-stroke letter forms written as pen polylines (not a font, not a dataset).
const glyphScript=`window.fixtureStroke=(()=>{const glyph={
 h:[[[0,.02],[0,1]],[[0,.65],[.25,.46],[.53,.52],[.59,1]]],
 e:[[[.57,.7],[.02,.7],[.11,.48],[.38,.45],[.56,.63],[.48,.85],[.26,1],[.04,.85],[.04,.68]]],
 l:[[[.18,0],[.14,.58],[.16,.95],[.42,1]]],
 o:[[[.53,.49],[.24,.47],[.02,.66],[.06,.9],[.28,1],[.55,.84],[.57,.60],[.53,.49]]],
 w:[[[0,.49],[.13,1],[.32,.59],[.5,1],[.68,.49]]],
 r:[[[.08,1],[.04,.49]],[[.06,.65],[.22,.47],[.48,.54]]],
 d:[[[.54,.03],[.54,.99]],[[.54,.56],[.31,.46],[.05,.56],[.02,.85],[.21,1],[.54,.88]]],
 b:[[[.04,.02],[.04,1]],[[.05,.57],[.36,.46],[.56,.58],[.59,.84],[.32,1],[.05,.93]]],
 t:[[[.22,.10],[.20,.77],[.27,.96],[.46,.92]],[[0,.48],[.54,.45]]],
 n:[[[.04,1],[.03,.48]],[[.05,.66],[.27,.49],[.55,.53],[.6,.99]]],
 s:[[[.53,.55],[.32,.45],[.08,.51],[.04,.63],[.34,.75],[.56,.85],[.49,.95],[.18,1],[.02,.93]]],
 c:[[[.55,.52],[.34,.46],[.06,.55],[.03,.82],[.25,.98],[.56,.89]]],
 p:[[[.04,.50],[.05,1.38]],[[.05,.59],[.29,.46],[.55,.54],[.59,.76],[.38,.96],[.08,.9]]]
};return (phrase,{x0=.05,y0=.25,size=.045}={})=>{let x=x0;const strokes=[];
 for(const ch of phrase){if(ch===' '){x+=size;continue;}if(!glyph[ch])throw Error('Unknown fixture character '+ch);
  for(const points of glyph[ch])strokes.push({width:.0045,points:points.map(([a,b])=>({x:x+a*size,y:y0+b*size*.9}))});
  x+=size;
 }return strokes;};})();`;
// Large model bodies are served by the local fixture server: Playwright route
// fulfilment of a 159 MB body is not reliable. The page maps the exact pinned
// public URLs to /__fixture/<file> through Capacitor's saved browser fetch
// hook (the same path the app uses on Android) and records every request.
const fixtureFiles={};
async function routeModel(page,network,files){
 Object.assign(fixtureFiles,files);
 await page.route('https://**/*',route=>{network.push('blocked '+route.request().url());return route.abort();});
 await page.exposeFunction('recordModelRequest',(url,init)=>{
  network.push(url);
  assert.ok(init&&init.credentials==='omit'&&init.referrerPolicy==='no-referrer','Model fetch must omit credentials and referrer');
 });
 await page.evaluate(({modelBase,wasm,files})=>{
  const local=url=>url===wasm?'/__fixture/ort-wasm-simd-threaded.wasm':url.startsWith(modelBase)&&files[url.slice(modelBase.length)]?'/__fixture/'+files[url.slice(modelBase.length)]:null;
  window.CapacitorWebFetch=async(input,init)=>{const url=String(input);await window.recordModelRequest(url,{credentials:init?.credentials,referrerPolicy:init?.referrerPolicy});const target=local(url);if(!target)throw Error('Unexpected model URL '+url);return fetch(target,{signal:init?.signal});};
  const originalFetch=window.fetch;
  window.fetch=(input,opts)=>{if(String(input).includes('huggingface.co/')||String(input).includes('cdn.jsdelivr.net/'))throw Error('OCR used the patched HTTP proxy');return originalFetch(input,opts);};
 },{modelBase,wasm,files});
}
module.exports={glyphScript,routeModel,modelBase,wasm,server,root};
if(require.main===module)(async()=>{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH&&{executablePath:process.env.CHROMIUM_PATH}),args:['--no-sandbox','--disable-dev-shm-usage']});
 try{
 const page=await browser.newPage(),network=[],errors=[];
 page.on('pageerror',e=>errors.push(e.message));await page.goto(origin);await page.addScriptTag({content:glyphScript});
 await routeModel(page,network,{'onnx/encoder_model.onnx':'encoder_model.onnx','onnx/decoder_model_merged.onnx':'decoder_model_merged.onnx','tokenizer.json':'tokenizer.json'});
 const result=await page.evaluate(async()=>{
  const {startLocalOCR,modelReady}=await import('/trocr.mjs'),{prepareRecognition}=await import('/src/handwriting.js');
  const dims={pageWidth:600,pageHeight:792};
  const missingBefore=!(await modelReady());
  let refused=false;try{await startLocalOCR({allowDownload:false})}catch(e){refused=e.message.includes('Download');}
  const start=performance.now(),ocr=await startLocalOCR({allowDownload:true}),initMs=performance.now()-start;
  const t=performance.now(),readings=[await ocr.read(prepareRecognition(fixtureStroke('robot notes'),dims),1)],recognizeMs=performance.now()-t;
  const positive=await ocr.recognize(prepareRecognition(fixtureStroke('robot notes'),dims));
  const diagram=await ocr.recognize(prepareRecognition([{width:.003,points:[{x:.1,y:.1},{x:.1,y:.4},{x:.6,y:.4}]},{width:.003,points:[{x:.1,y:.4},{x:.3,y:.25},{x:.5,y:.15}]}],dims));
  const scribble=await ocr.recognize(prepareRecognition([{width:.004,points:Array.from({length:40},(_,i)=>({x:.1+i*.01,y:.3+((i*7)%5)*.01}))}],dims));
  const blank=await ocr.recognize({width:200,height:64,strokes:[]});
  ocr.stop();
  return {missingBefore,refused,readings,positive,diagram,scribble,blank,initMs,recognizeMs,ready:await modelReady()};
 });
 console.log(JSON.stringify(result));
 assert.equal(result.missingBefore,true);assert.equal(result.refused,true);
 assert.equal(result.positive.text,'robot notes',JSON.stringify(result.readings));assert.equal(result.positive.engine,'trocr-local');
 assert.equal(result.diagram.text,'');assert.equal(result.scribble.text,'');assert.equal(result.blank.text,'');assert.equal(result.ready,true);
 assert.equal(network.length,4);assert.deepEqual(errors,[]);
 const offline=await page.evaluate(async()=>{
  const {startLocalOCR}=await import('/trocr.mjs'),{prepareRecognition}=await import('/src/handwriting.js');
  const ocr=await startLocalOCR({allowDownload:false});const out=await ocr.recognize(prepareRecognition(fixtureStroke('robot notes'),{pageWidth:600,pageHeight:792}));ocr.stop();
  return out;
 });
 assert.equal(offline.text,'robot notes');assert.equal(network.length,4,'Cached model must not be downloaded again');
 console.log('Actual private TrOCR model, cache-only repeat, negative shapes PASS',JSON.stringify({initMs:result.initMs,recognizeMs:result.recognizeMs}));
 }finally{await browser.close();server.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
