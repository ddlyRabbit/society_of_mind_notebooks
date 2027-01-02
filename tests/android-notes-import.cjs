'use strict';
// node tests/android-notes-import.cjs, with the test app installed on an emulator: the Import panel offers Import notes, and
// real OneNote and Samsung Notes files arrive through Android's own web view. The file picker itself belongs to Android, so
// the files are handed to the same field it fills.
const {_android}=require('../desktop/node_modules/playwright-core'),{execFileSync}=require('node:child_process'),fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const APP='co.societyofmind.notebooks',F=path.join(__dirname,'fixtures/notes-import'),adb=(...a)=>execFileSync('adb',a,{encoding:'utf8',timeout:60000}).trim(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
(async()=>{
 adb('shell','am','force-stop',APP);await sleep(1000);adb('shell','am','start','-W','-n',APP+'/.MainActivity');let device,page;
 for(let i=0;;i++)try{[device]=await _android.devices();device.setDefaultTimeout(30000);page=await Promise.race([device.webView({pkg:APP}).then(v=>v.page()),sleep(40000).then(()=>{throw Error('The app was not reached');})]);break;}catch(e){await device?.close().catch(()=>{});if(i>5)throw e;await sleep(1500);}
 const errors=[];page.setDefaultTimeout(60000);page.on('pageerror',e=>errors.push(e.message));await page.waitForFunction(()=>document.querySelector('#importNotes')?.onclick);await sleep(1500);
 const shot=n=>device.screenshot({path:path.join(process.env.SHOTS||'/tmp/shots','notes-import-'+n+'.png')}),press=n=>page.locator('#dialog').getByRole('button',{name:n,exact:true}).click();
 const read=()=>page.evaluate(async()=>{const [{Library},{InkStore},{reduceFolders}]=await Promise.all([import('./src/library.js'),import('./src/ink.js'),import('./src/folder-model.js')]),l=await new Library().open(),ink=await InkStore.open();try{const folders=new Map(reduceFolders(await l.folderEvents(null)).map(f=>[f.id,f.name])),out=[];for(const d of await l.list()){if(!d.source?.notesImport)continue;let strokes=0;for(const p of d.pages)strokes+=(await ink.getPage(d.id,p.id)).length;out.push([folders.get(d.folderId)||'',d.title,strokes,d.source.notesImport.done]);}return out.sort((a,b)=>a.join()<b.join()?-1:1);}finally{l.db.close();ink.close();}});
 const bring=async(from,names)=>{
  if(!await page.locator('#newNotebook').isVisible())await page.locator('#libraryToggle').click();if(!await page.locator('#importNotes').isVisible())await page.locator('#noteImport').click();await shot('panel');await page.locator('#importNotes').click();await page.locator('.notes-import-apps').waitFor();await press(from);await shot(from.split(' ')[0]);
  const files=names.map(n=>[n,fs.readFileSync(path.join(F,n)).toString('base64')]);await page.evaluate(files=>{const input=document.querySelector('#notesInput');input.click=()=>{delete input.click;const all=new DataTransfer();for(const [name,data] of files)all.items.add(new File([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],name));input.files=all.files;input.dispatchEvent(new Event('change'));};},files);
  await press('Choose files');await page.locator('.notes-import-sum').waitFor();await shot('check');await press('Import');await page.locator('#dialog').getByRole('button',{name:'Done',exact:true}).waitFor();console.log('  '+(await page.locator('.notes-import p').allInnerTexts()).join(' | '));await press('Done');
 };
 await bring('OneNote',['test.onepkg','desktop_missing_ink.one']);await bring('Samsung Notes',['02-shapes-and-dot-calibration.sdocx','01-basic-formatting.sdocx']);
 assert.deepEqual(await read(),[['','01-basic-test',0,true],['','02-shapes-and-dot-calibration',83,true],['A','Test',0,true],['Another section','Page 1',0,true],['Another section','Page 2',1,true],['B','Test page',0,true],['Tést!','A test',0,true],['Tést!','Testing…',0,true],['desktop_missing_ink','Ink Missing - among other ink objects',218,true],['desktop_missing_ink','Ink Missing - only one example missing part',34,true],['⅀⸨ Unicode ⸩','Page 1',0,true]]);assert.deepEqual(errors,[]);
 await shot('after');console.log('PASS Android: OneNote and Samsung notes arrive with their folders and ink');await device.close();process.exit(0);
})().catch(e=>{console.error(e);process.exit(1);});
