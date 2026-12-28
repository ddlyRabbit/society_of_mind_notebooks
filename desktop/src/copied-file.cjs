'use strict';
// Copy, beside Save PDF: the same file goes on the clipboard, and pasting it into an email or a folder gives the PDF.
// The clipboard only says where the file is, so it has to stay there until something else is copied. There is one at a time.
const fs=require('node:fs'),path=require('node:path'),{pathToFileURL}=require('node:url');
class CopiedFile{
 // dir: where the file waits. note: remembers it over a restart. write(items): puts those formats on the clipboard.
 constructor({dir,note,write}){Object.assign(this,{dir,note,write});}
 async put(from,name){
  this.clear();fs.mkdirSync(this.dir,{recursive:true,mode:0o700});const file=path.join(this.dir,path.basename(name));if(fs.existsSync(file))throw Error('A file with this name is already in '+this.dir);
  fs.mkdirSync(path.dirname(this.note),{recursive:true});fs.writeFileSync(this.note,JSON.stringify({file}),{mode:0o600});fs.copyFileSync(from,file);fs.chmodSync(file,0o600);
  await this.write({'text/uri-list':pathToFileURL(file).href});return {copied:true};
 }
 /** Only the file this app put there goes, and its folder when nothing else is in it. */
 clear(){
  let file='';try{file=JSON.parse(fs.readFileSync(this.note,'utf8')).file;}catch{return;}
  if(typeof file==='string'&&path.dirname(file)===path.resolve(this.dir)){try{fs.unlinkSync(file);}catch{}try{fs.rmdirSync(this.dir);}catch{}}
  try{fs.unlinkSync(this.note);}catch{}
 }
}
module.exports={CopiedFile};
