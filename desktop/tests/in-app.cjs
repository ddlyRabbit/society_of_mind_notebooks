'use strict';
// Runs a browser test of the page inside the installed app: PLAYWRIGHT=<this file> node ../tests/carry-browser.cjs
// A computer in the test becomes a window of the app with a new profile. A phone or a tablet stays in the browser
// that CHROMIUM names, since the app is neither.
const real=require('playwright-core'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const touches=o=>Boolean(o.isMobile||o.hasTouch);
async function windowOfTheApp(args,options){
 const profile=fs.mkdtempSync(path.join(os.tmpdir(),'notebooks-page-'));
 // With so little memory it does not fetch its models, which no page test needs.
 const app=await real._electron.launch({executablePath:process.env.SOM_DESKTOP_EXECUTABLE,chromiumSandbox:true,timeout:100000,args:['--som-private-test-profile='+profile,...args.filter(a=>a.startsWith('--use-fake-'))],env:{...process.env,SOM_TEST_MEMORY:'4000000000'}});
 const page=await app.firstWindow(),context=app.context();await page.waitForSelector('#newNotebook',{state:'attached',timeout:60000});
 const size=async({width,height})=>{await app.evaluate(({BrowserWindow},[w,h])=>BrowserWindow.getAllWindows()[0].setContentSize(w,h),[width,height]);await page.waitForFunction(([w,h])=>Math.abs(innerWidth-w)<=1&&Math.abs(innerHeight-h)<=1,[width,height],{timeout:8000}).catch(async()=>{throw Error('The window is '+JSON.stringify(await page.evaluate(()=>[innerWidth,innerHeight]))+' and not '+[width,height]);});};
 if(options.viewport)await size(options.viewport);if(options.reducedMotion||options.colorScheme)await page.emulateMedia({reducedMotion:options.reducedMotion,colorScheme:options.colorScheme});
 // Not in the first moments of the app: see "reopen" in journey.cjs.
 await page.waitForFunction(()=>document.querySelector('#newNotebook')?.onclick,null,{timeout:60000});await page.waitForTimeout(1500);page.goto=()=>page.reload({timeout:60000});page.setViewportSize=size;
 return {app,addInitScript:(...a)=>context.addInitScript(...a),newPage:async()=>page,newCDPSession:p=>context.newCDPSession(p),pages:()=>[page],close:async()=>{await app.evaluate(({app})=>{app.__closing=true;app.quit();}).catch(()=>{});await app.close().catch(()=>{});}};
}
const chromium={launch:async(options={})=>{
 let browser=null;const open=new Set();
 return {newContext:async(o={})=>{if(touches(o)){browser??=real.chromium.launch(options);return (await browser).newContext(o);}const c=await windowOfTheApp(options.args||[],o);open.add(c);return c;},close:async()=>{await Promise.all([...open].map(c=>c.close()));if(browser)await (await browser).close();}};
}};
module.exports={...real,chromium,windowOfTheApp};
