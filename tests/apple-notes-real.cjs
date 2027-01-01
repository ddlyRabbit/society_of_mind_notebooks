'use strict';
// node tests/apple-notes-real.cjs on a Mac nobody uses: Apple's own Notes writes a few notes, and our reader opens its
// library. This is what shows that Notes keeps its notes the way the made-up library in apple-notes-library.cjs does.
const {execFileSync}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict'),{AppleNotes,FOLDER}=require('../desktop/src/apple-notes.cjs'),{png,pdf}=require('./apple-notes-library.cjs');
if(process.platform!=='darwin'||!process.env.CI)throw Error('Only on a Mac of a test run: this writes into Apple Notes.');
const say=(...lines)=>execFileSync('/usr/bin/osascript',lines.flatMap(l=>['-e',l]),{encoding:'utf8',timeout:90000}).trim(),soft=(what,...lines)=>{try{const r=say(...lines);console.log(what+':',r);return r;}catch(e){console.log(what+' did not work:',String(e.stderr||e.message).trim().slice(0,400));return null;}},wait=ms=>new Promise(r=>setTimeout(r,ms)),tell=(...l)=>['with timeout of 80 seconds','tell application "Notes"',...l,'end tell','end timeout'];
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'real-notes-'));fs.writeFileSync(path.join(tmp,'Garden.png'),png(80,60,[20,140,60]));fs.writeFileSync(path.join(tmp,'Lease.pdf'),pdf());
 // Its first start shows what is new, and answers nothing until that is gone.
 const look=name=>{if(!process.env.LOOK)return;const s=path.join(tmp,name+'.jpg');execFileSync('/usr/sbin/screencapture',['-x','-t','jpg',s]);execFileSync('/usr/bin/sips',['-Z','900','-s','formatOptions','40',s]);const t=fs.readFileSync(s).toString('base64');for(let i=0,n=0;i<t.length;i+=30000)console.log('SHOT '+name+' '+(n++)+' '+t.slice(i,i+30000));};
 execFileSync('/usr/bin/open',['-a','Notes']);await wait(10000);look('first');
 soft('Continue','tell application "System Events" to tell process "Notes"','set frontmost to true','repeat with w in windows','repeat with b in (entire contents of w)','try','if class of b is button and name of b is "Continue" then','click b','return "pressed"','end if','end try','end repeat','end repeat','key code 36','return "return key"','end tell');
 await wait(4000);look('second');
 console.log('accounts:',say(...tell('get name of every account')));
 const note=(where,body)=>say(...tell(`make new note at ${where} with properties {body:${JSON.stringify(body)}}`));
 say(...tell('make new folder with properties {name:"Work"}','make new folder at folder "Work" with properties {name:"Deep"}'));
 note('folder "Work"','<div><h1>Plan for the house</h1></div><div>Call <b>Ada</b> about <u>the door</u>.</div><ul><li>One</li><li>Two</li></ul><ol><li>First</li><li>Second</li></ol><table><tbody><tr><td>Room</td><td>Size</td></tr><tr><td>Kitchen</td><td>12</td></tr><tr><td>Hall</td><td>4</td></tr></tbody></table><div>The end 😀 of it</div>');
 note('folder "Deep" of folder "Work"','<div>Deep note</div><div>Acme wants blue</div>');note('default account','<div>On its own</div>');
 for(const f of ['Garden.png','Lease.pdf'])soft(f,...tell(`set n to first note of folder "Work" whose name starts with "Plan"`,`make new attachment at n with data (POSIX file ${JSON.stringify(path.join(tmp,f))})`));
 note('folder "Work"','<div>Thrown away</div>');say(...tell('delete (first note of folder "Work" whose name is "Thrown away")'));
 await wait(6000);console.log(execFileSync('/bin/ls',['-la',FOLDER],{encoding:'utf8'}));
 const mac=new AppleNotes({dir:tmp,window:()=>null,dialog:{showOpenDialog:async(_w,o)=>({canceled:false,filePaths:[o.defaultPath]})}}),{AppleLibrary}=await import('../web/src/apple-notes-reader.js'),{appleSheets,wordsOf}=await import('../web/src/notes-import-blocks.js');
 const got=await mac.open();assert.ok(got.notes,JSON.stringify(got));const lib=new AppleLibrary(mac,got),rows=await lib.ask('list'),all=[];
 for(const [index,r] of rows.entries()){const {apple}=await lib.ask('read',{index}),check=await lib.ask('check',{index}),seen=[],made=await appleSheets({measureText:t=>({width:t.length*7})},apple,{picture:async(blob,name)=>{const d=await lib.ask('blob',{blob}).catch(()=>null);if(!d)return null;seen.push(name);return {bytes:d,assetHash:String(seen.length).padStart(64,'0'),assetSize:d.length,mime:'image/png',pixelWidth:80,pixelHeight:60,name};},pdf:async(blob,name)=>{const d=await lib.ask('blob',{blob});assert.equal(Buffer.from(d.subarray(0,5)).toString(),'%PDF-');seen.push(name);return true;}});all.push({folder:r.path.join('/'),title:check.title,words:wordsOf(made.sheets),seen,left:made.left});console.log(JSON.stringify(all.at(-1)),JSON.stringify([...apple.things.values()]));}
 await mac.close();
 // How Notes' own menu names the export, and whether it takes several notes at once.
 soft('File menu','tell application "Notes" to activate','delay 2','tell application "System Events" to tell process "Notes" to get name of every menu item of menu 1 of menu bar item "File" of menu bar 1');
 soft('Export as','tell application "System Events" to tell process "Notes" to get name of every menu item of menu 1 of menu item "Export as" of menu 1 of menu bar item "File" of menu bar 1');
 soft('With all notes of a folder selected, export is on','tell application "Notes" to show folder "Work"','delay 2','tell application "System Events" to tell process "Notes"','keystroke "a" using {command down}','delay 1','set a to enabled of menu item "Export as" of menu 1 of menu bar item "File" of menu bar 1','set b to enabled of every menu item of menu 1 of menu item "Export as" of menu 1 of menu bar item "File" of menu bar 1','return {a, b}','end tell');
 const plan=all.find(n=>n.title==='Plan for the house');assert.ok(plan,'the note is not there');assert.equal(plan.folder,'Work');assert.match(plan.words,/Call \*\*Ada\*\* about <u>the door<\/u>\./);assert.match(plan.words,/- One\n- Two/);assert.match(plan.words,/1\. First\n2\. Second/);assert.match(plan.words,/Room\tSize\nKitchen\t12\nHall\t4/);assert.match(plan.words,/The end 😀 of it/);
 assert.ok(all.some(n=>n.title==='Deep note'&&n.folder==='Work/Deep'));assert.ok(!all.some(n=>n.title==='Thrown away'));console.log('PASS a library written by Apple Notes itself is read');
})().catch(e=>{console.error(e);process.exit(1);});
