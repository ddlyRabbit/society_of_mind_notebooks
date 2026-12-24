// Actual browser routing of the native wrapper. Native OS results here are
// synthetic; installed WebView smoke separately probes the real channels.
const assert=require("node:assert/strict"),fs=require("node:fs"),path=require("node:path");
const {chromium}=require("playwright");
(async()=>{
 const browser=await chromium.launch({...(process.env.CHROMIUM_PATH&&{executablePath:process.env.CHROMIUM_PATH}),args:["--no-sandbox"]});
 try{
  const page=await browser.newPage();
  await page.route("https://localhost/**",route=>route.fulfill({contentType:"text/html",body:"<!doctype html><body></body>"}));
  await page.goto("https://localhost/index.html");
  await page.evaluate(()=>{
   window.__calls=[];window.notebooksDeviceBridge={postMessage(raw){const data=JSON.parse(raw);window.__calls.push(data);queueMicrotask(()=>this.onmessage({data:JSON.stringify({id:data.id,result:data.method==="probe"?{ready:true}:data.method==="takeQuickNote"?{}:{verified:false,cancelled:true}})}));}};
  });
  const source=fs.readFileSync(path.join(__dirname,"../web/src/native-device.js"),"utf8");
  await page.addScriptTag({content:source});
  assert.equal(await page.evaluate(async()=> (await notebooksDevice.probe()).ready),true);
  assert.deepEqual(await page.evaluate(async()=>notebooksDevice.takeQuickNote()),{});
  assert.equal(await page.evaluate(async()=> (await notebooksDevice.authenticateNotebook({challenge:"fixture",docId:"d",owner:"o"})).verified),false);
  assert.deepEqual(await page.evaluate(()=>__calls.map(x=>x.method)),["probe","takeQuickNote","authenticateNotebook"]);
  assert.equal(await page.evaluate(()=>Object.getOwnPropertyDescriptor(window,"notebooksDevice").writable),false);
  const child=await page.evaluate(async js=>{const f=document.createElement("iframe");f.srcdoc="<html><body></body></html>";document.body.append(f);await new Promise(r=>{f.onload=r;});f.contentWindow.notebooksDeviceBridge={postMessage(){throw Error("must not call");}};f.contentWindow.eval(js);return Boolean(f.contentWindow.notebooksDevice);},source);
  assert.equal(child,false);
  console.log("PASS standalone native wrapper exact origin/top-only, immutable capability and no synthetic verification fallback");
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1});
