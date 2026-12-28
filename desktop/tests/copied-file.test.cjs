'use strict';
// Copy PDF puts the very file on the clipboard that Save would write, keeps one at a time, and never touches other files.
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),os=require('node:os'),crypto=require('node:crypto'),{fileURLToPath}=require('node:url');
const {CopiedFile}=require('../src/copied-file.cjs'),{Workspace}=require('../src/workspace.cjs');
test('the PDF goes on the clipboard as a file; the next one takes its place; closing leaves nothing but what was there',async()=>{
 const d=fs.mkdtempSync(path.join(os.tmpdir(),'som-copied-'));try{
  const wrote=[],dir=path.join(d,'Downloads','Notebooks copy'),copied=()=>new CopiedFile({dir,note:path.join(d,'copied-file.json'),write:async items=>wrote.push(items)}),w=new Workspace({dir:path.join(d,'profile'),dialog:{showSaveDialog:async()=>{throw Error('no window for a copy');}},shell:{},window:()=>null});await w.init();w.copied=copied();
  const present=async(name,text)=>{const b=Buffer.from(text),{token}=await w.createTransfer({name,size:b.length}),scope=crypto.randomUUID();await w.writeChunk({token,offset:0,base64:b.toString('base64')});const p=await w.prepareTransferExport({token,name,mimeType:'application/pdf',scope});try{return await w.presentTransferExport({token:p.token,mode:'copy',scope});}finally{await w.releaseTransfer({token});}};
  assert.deepEqual(await present('Tide tables, May.pdf','%PDF-one'),{copied:true});assert.deepEqual(Object.keys(wrote[0]),['text/uri-list']);const first=fileURLToPath(wrote[0]['text/uri-list']);assert.equal(first,path.join(dir,'Tide tables, May.pdf'));assert.equal(fs.readFileSync(first,'utf8'),'%PDF-one');if(process.platform!=='win32')assert.equal(fs.statSync(first).mode&0o777,0o600);
  await present('Zweite – 日本.pdf','%PDF-two');assert(!fs.existsSync(first));const second=fileURLToPath(wrote[1]['text/uri-list']);assert.equal(fs.readFileSync(second,'utf8'),'%PDF-two');
  // Somebody keeps a file of their own there, one with a name that is wanted.
  fs.writeFileSync(path.join(dir,'mine.pdf'),'mine');await assert.rejects(present('mine.pdf','%PDF-three'),/already/);assert.equal(fs.readFileSync(path.join(dir,'mine.pdf'),'utf8'),'mine');
  // The app starts again: what it left goes, and only that.
  await present('Again.pdf','%PDF-four');copied().clear();assert.deepEqual(fs.readdirSync(dir),['mine.pdf']);fs.unlinkSync(path.join(dir,'mine.pdf'));await present('Last.pdf','%PDF-five');copied().clear();assert(!fs.existsSync(dir));
  // A note that names a file elsewhere is not followed.
  const other=path.join(d,'other.pdf');fs.writeFileSync(other,'other');fs.writeFileSync(path.join(d,'copied-file.json'),JSON.stringify({file:other}));copied().clear();assert(fs.existsSync(other));
 }finally{fs.rmSync(d,{recursive:true,force:true});}
});
