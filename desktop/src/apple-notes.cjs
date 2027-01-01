'use strict';
// Apple Notes on a Mac. The person chooses the Notes folder; its library is copied, only the copy is opened, and the
// copy is deleted at the end. Nothing in the chosen folder is ever written. This only hands over what is in there:
// the page turns it into notebooks.
const fs=require('node:fs/promises'),fss=require('node:fs'),path=require('node:path'),os=require('node:os'),zlib=require('node:zlib'),{promisify}=require('node:util');
const unzip=promisify(zlib.unzip),run=promisify(require('node:child_process').execFile),STORE='NoteStore.sqlite',MAX_NOTE=200*1024*1024,MAX_FILE=500*1024*1024,ID=/^[\w.-]{1,200}$/;
const FOLDER=path.join(os.homedir(),'Library/Group Containers/group.com.apple.notes');
const DENIED=['EPERM','EACCES'];
// Each version of macOS has other columns. One that is not there reads as empty.
const COLUMNS=['ZIDENTIFIER','ZTITLE','ZTITLE1','ZTITLE2','ZNAME','ZPARENT','ZOWNER','ZFOLDER','ZFOLDERTYPE','ZNOTE','ZMEDIA','ZFILENAME','ZGENERATION','ZGENERATION1','ZALTTEXT','ZTYPEUTI','ZURLSTRING','ZISPASSWORDPROTECTED','ZMARKEDFORDELETION','ZFALLBACKIMAGEGENERATION','ZFALLBACKPDFGENERATION','ZSIZEWIDTH','ZSIZEHEIGHT'];
class AppleNotes{
 constructor({dir,dialog,window,folder=FOLDER}){Object.assign(this,{dir:path.join(dir,'apple-notes-copy'),dialog,window,folder,root:'',db:null});}
 async open(){
  await this.close();
  const r=await this.dialog.showOpenDialog(this.window(),{title:'Open your Notes folder',message:'Press Open to let Notebooks read your notes.',buttonLabel:'Open',defaultPath:this.folder,properties:['openDirectory','showHiddenFiles']});
  if(r.canceled||r.filePaths.length!==1)return {cancelled:true};
  // macOS asks at this first look, and waits for the answer.
  let root;try{root=await fs.realpath(r.filePaths[0]);await (await fs.open(path.join(root,STORE),'r')).close();}catch(e){return DENIED.includes(e?.code)?{refused:true}:{wrong:true};}
  try{
   await fs.mkdir(this.dir,{recursive:true,mode:0o700});
   // What Notes wrote last is beside the library. Both are copied again if Notes wrote in between.
   const ends=['','-wal'],seen=async()=>JSON.stringify(await Promise.all(ends.map(e=>fs.stat(path.join(root,STORE+e)).then(s=>[s.size,s.mtimeMs],()=>null))));
   for(let n=0,before;n<5;n++){before=await seen();for(const e of ends){await fs.rm(path.join(this.dir,STORE+e),{force:true});await fs.copyFile(path.join(root,STORE+e),path.join(this.dir,STORE+e)).catch(x=>{if(!e||x.code!=='ENOENT')throw x;});}if(await seen()===before)break;}
   const {DatabaseSync}=require('node:sqlite');this.db=new DatabaseSync(path.join(this.dir,STORE));this.root=root;
   const has=new Set(this.db.prepare('PRAGMA table_info(ziccloudsyncingobject)').all().map(c=>c.name.toUpperCase()));
   this.from='(SELECT Z_PK,Z_ENT,'+COLUMNS.map(c=>has.has(c)?c:'NULL AS '+c).join(',')+(has.has('ZMERGEABLEDATA1')?',ZMERGEABLEDATA1':',NULL AS ZMERGEABLEDATA1')+' FROM ziccloudsyncingobject)';
   const kind=Object.fromEntries(this.db.prepare('SELECT Z_ENT AS n,Z_NAME AS name FROM z_primarykey').all().map(k=>[k.name,k.n]));
   if(!kind.ICNote||!kind.ICFolder)throw Error('This Notes library could not be read.');
   const all=(what,columns)=>kind[what]===undefined?[]:this.db.prepare('SELECT '+columns+' FROM '+this.from+' WHERE Z_ENT=? AND COALESCE(ZMARKEDFORDELETION,0)=0').all(kind[what]);
   this.accounts=all('ICAccount','Z_PK AS id,ZNAME AS name,ZIDENTIFIER AS key');
   const folders=all('ICFolder','Z_PK AS id,ZTITLE2 AS name,ZPARENT AS parent,ZOWNER AS account,ZFOLDERTYPE AS type,ZIDENTIFIER AS key').map(({key,...f})=>({...f,trash:f.type===1||/^TrashFolder/.test(key||''),smart:f.type===3}));
   const notes=this.db.prepare('SELECT n.Z_PK AS id,n.ZIDENTIFIER AS key,n.ZTITLE1 AS title,n.ZFOLDER AS folder,COALESCE(n.ZISPASSWORDPROTECTED,0) AS locked FROM '+this.from+' AS n WHERE n.Z_ENT=? AND COALESCE(n.ZMARKEDFORDELETION,0)=0 AND n.Z_PK IN (SELECT ZNOTE FROM zicnotedata WHERE ZDATA IS NOT NULL OR n.ZISPASSWORDPROTECTED=1) ORDER BY n.Z_PK').all(kind.ICNote).map(n=>({...n,locked:!!n.locked}));
   return {accounts:this.accounts.map(({id,name})=>({id,name})),folders,notes};
  }catch(e){await this.close();if(DENIED.includes(e?.code))return {refused:true};console.error('Apple Notes',e?.message);throw Error('This Notes library could not be read.');}
 }
 ready(){if(!this.db)throw Error('Choose your Notes folder first.');}
 async unpacked(blob){return blob?.length?new Uint8Array(await unzip(blob,{maxOutputLength:MAX_NOTE})):null;}
 /** The text of one note, as Notes keeps it. */
 async note({id}){this.ready();const row=this.db.prepare('SELECT ZDATA AS data FROM zicnotedata WHERE ZNOTE=? AND ZDATA IS NOT NULL').get(Number(id));return {data:await this.unpacked(row?.data)};}
 /** What the note points at: tables, pictures, files, tags and links. */
 async thing({key}){
  this.ready();if(!ID.test(String(key)))return null;
  const row=this.db.prepare('SELECT Z_PK AS id,ZTYPEUTI AS type,ZALTTEXT AS alt,ZTITLE AS title,ZURLSTRING AS url,ZMEDIA AS media,ZMERGEABLEDATA1 AS data FROM '+this.from+' WHERE ZIDENTIFIER=?').get(String(key));if(!row)return null;
  const {data,media,...rest}=row,file=media?this.db.prepare('SELECT ZFILENAME AS name FROM '+this.from+' WHERE Z_PK=?').get(media):null,at=await this.place(String(key));
  return {...rest,name:file?.name||null,file:at?path.basename(at):null,data:/table|gallery/.test(row.type||'')?await this.unpacked(data):null};
 }
 /** Where a picture, drawing or file is: the first of its places that is there, and only inside the chosen folder. */
 async place(key,scan=false){
  const get=(where,v)=>this.db.prepare('SELECT * FROM '+this.from+' WHERE '+where+'=?').get(v),a=get('ZIDENTIFIER',key);if(!a)return null;
  const media=a.ZMEDIA?get('Z_PK',a.ZMEDIA):null,places=[],put=(...p)=>{p=p.filter(Boolean);if(p.every(x=>typeof x==='string'&&x!=='..'&&!/[/\\\0]/.test(x)))places.push(path.join(...p));},small=()=>{if(a.ZSIZEWIDTH)put('Previews',`${key}-1-${a.ZSIZEWIDTH}x${a.ZSIZEHEIGHT}-0.jpeg`);};
  // A scanned page is cut to size in its preview only.
  if(scan)small();
  put('FallbackPDFs',key,a.ZFALLBACKPDFGENERATION,'FallbackPDF.pdf');put('FallbackImages',key,a.ZFALLBACKIMAGEGENERATION,'FallbackImage.png');put('FallbackImages',key+'.jpg');
  if(media?.ZFILENAME)for(const g of [media.ZGENERATION1,media.ZGENERATION,null])put('Media',media.ZIDENTIFIER,g,media.ZFILENAME);
  small();
  // The account is not always named, and older versions kept files outside the accounts.
  for(const place of new Set(places))for(const base of [...this.accounts.map(x=>x.key).filter(k=>ID.test(k||'')).map(k=>path.join('Accounts',k)),'']){
   const p=await fs.realpath(path.join(this.root,base,place)).catch(()=>null);if(!p||!p.startsWith(this.root+path.sep))continue;
   const st=await fs.stat(p).catch(()=>null);if(st?.isFile()&&st.size&&st.size<=MAX_FILE)return p;
  }
  return null;
 }
 async file({key,scan}){
  this.ready();const p=ID.test(String(key))?await this.place(String(key),!!scan):null;if(!p)return null;
  // Photos from an iPhone are in a form that only Apple's own tool opens.
  if(/\.(?:hei[cf]|tiff?)$/i.test(p)){const to=path.join(this.dir,'picture.jpg');try{await run('/usr/bin/sips',['-s','format','jpeg',p,'--out',to],{timeout:30000});return {name:path.basename(p).replace(/\.[^.]+$/,'.jpg'),bytes:new Uint8Array(await fs.readFile(to))};}catch{}finally{await fs.rm(to,{force:true});}}
  return {name:path.basename(p),bytes:new Uint8Array(await fs.readFile(p))};
 }
 async close(){try{this.db?.close();}catch{}this.db=null;await fs.rm(this.dir,{recursive:true,force:true});return {ok:true};}
 /** When the app ends in the middle. */
 clear(){try{this.db?.close();}catch{}this.db=null;try{fss.rmSync(this.dir,{recursive:true,force:true});}catch{}}
}
module.exports={AppleNotes,FOLDER};
