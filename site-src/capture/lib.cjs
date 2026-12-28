const fs=require('node:fs'),path=require('node:path'),{execFileSync}=require('node:child_process');
const scene=JSON.parse(fs.readFileSync(path.join(__dirname,'scene.json'),'utf8')),OUT=process.env.OUT||path.join(__dirname,'out');fs.mkdirSync(OUT,{recursive:true});
const pdf=fs.readFileSync(path.join(__dirname,'moon.pdf')).toString('base64'),sleep=ms=>new Promise(r=>setTimeout(r,ms)),log=(...a)=>console.log(new Date().toISOString().slice(11,19),...a);
async function prime(page){await page.addInitScript(()=>{globalThis.notebooksQuiet=true;});await page.evaluate(()=>{localStorage.setItem('som-primary-language','en');localStorage.setItem('som-notebooks-tour-v2','done');});}
async function seed(page){
 const ids=await page.evaluate(async({scene,pdf})=>{
  const at=p=>import(new URL('/src/'+p,location.href).href),{Library}=await at('library.js'),{InkStore}=await at('ink.js'),{createTextObject,textLayout}=await at('objects.js'),{writeCells}=await at('text-blocks.js'),{inkDocumentId}=await at('sync.js'),{ensureFonts}=await at('fonts.js');
  try{await ensureFonts?.(['calibri']);}catch{}
  const l=new Library();await l.open();const ink=await InkStore.open(),folders={},ids={},ctx=document.createElement('canvas').getContext('2d'),W=1190,H=W*841.89/595.28;
  const put=async(doc,name)=>{folders[name]??=(await l.changeFolder(null,'create',{name})).id;await l.setDocumentFolder(doc,folders[name],{binding:null,lockTokens:[]});};
  for(const n of [...scene.notebooks].reverse()){
   const pages=n.pages.map(p=>p.objects.map(o=>{const t=o.cells?createTextObject(writeCells(o.cells),{x:o.x,y:o.y,w:o.w,table:{widths:o.widths}}):createTextObject(o.text,{x:o.x,y:o.y,w:o.w,...o.opts});return {...t,h:Math.min(1-t.y,textLayout(ctx,t,W,H).requiredHeight+.004)};}));
   const d=await l.createFilledNotebook(n.title,pages,{template:'ruled'});ids[n.key]=d.id;await put(d.id,n.folder);
   for(let i=0;i<n.pages.length;i++)for(const s of n.pages[i].strokes)await ink.addStroke(inkDocumentId(d),d.pages[i].id,{...s,points:s.points.map(([x,y,p])=>({x:Math.max(0,Math.min(1,x)),y:Math.max(0,Math.min(1,y)),pressure:p}))});
  }
  const d=await l.importPdf('Observing the Moon.pdf',Uint8Array.from(atob(pdf),c=>c.charCodeAt(0)));ids.pdf=d.id;await put(d.id,'Astronomy');await l.update(d.id,{pages:[{id:'pdf-1',template:null},{id:'pdf-2',template:null}]});const full=await l.get(d.id);
  const pageId=full.pages[0].id;for(const s of scene.pdf)await ink.addStroke(inkDocumentId(full),pageId,{...s,points:s.points.map(([x,y,p])=>({x,y,pressure:p}))});
  return ids;
 },{scene,pdf});log('seeded',ids);return ids;
}
const ready=page=>page.waitForFunction(()=>document.querySelector('#pageFrame')?.dataset.pageReady==='true',null,{timeout:60000});
async function openDoc(page,title){
 const item=page.locator('#documents .document',{hasText:title}).first();if(!await item.isVisible().catch(()=>false))await page.locator('#libraryToggle').click();
 const all=page.locator('[data-folder=""]').first();if(await all.isVisible().catch(()=>false))await all.click();await item.click();await ready(page);await sleep(900);}
async function drawer(page,open){const shown=await page.locator('#newNotebook').evaluate(n=>{const r=n.getBoundingClientRect();return r.width>0&&r.right>20&&r.left>=0;});if(shown!==open){const t=page.locator(shown?'#closeLibrary':'#libraryToggle');if(await t.isVisible().catch(()=>false))await t.click();else await page.locator('#libraryToggle').click();await sleep(700);}}
const scroll=(page,y)=>page.evaluate(y=>{document.querySelector('#pageArea').scrollTop=y;},y);
async function shot(page,name){await sleep(350);await page.screenshot({path:path.join(OUT,name+'.png')});log('shot',name);}
/** Frames to a small looping film. Every frame is a real screen of the running app. */
class Film{constructor(name,fps=30,clip=null){this.clip=clip;this.last=null;this.name=name;this.fps=fps;this.dir=path.join(process.env.RUNNER_TEMP||'/tmp','film-'+name);fs.rmSync(this.dir,{recursive:true,force:true});fs.mkdirSync(this.dir,{recursive:true});this.n=0;}
 async frame(page,repeat=1){const b=await page.screenshot({type:'jpeg',quality:95,...(this.clip?{clip:this.clip}:{})});this.last=b;for(let i=0;i<repeat;i++)fs.writeFileSync(path.join(this.dir,String(this.n++).padStart(5,'0')+'.jpg'),b);}
 /** Keeps a frame only when the screen has changed. */
 async changed(page,hold=5){const b=await page.screenshot({type:'jpeg',quality:95,...(this.clip?{clip:this.clip}:{})});if(this.last?.equals(b))return false;this.last=b;for(let i=0;i<hold;i++)fs.writeFileSync(path.join(this.dir,String(this.n++).padStart(5,'0')+'.jpg'),b);return true;}
 /** Glides the picture from where it is to another part of the screen. */
 async glide(page,to,frames=14){const from=this.clip||to;for(let i=1;i<=frames;i++){const t=i/frames,e=t<.5?2*t*t:1-(-2*t+2)**2/2;this.clip=Object.fromEntries(['x','y','width','height'].map(k=>[k,from[k]+(to[k]-from[k])*e]));await this.frame(page);}this.clip=to;}
 end(width=1280){if(!this.n)return;if(this.clip)execFileSync('python3',['-c','import sys,glob\nfrom PIL import Image\nw=int(sys.argv[2])\nfor f in sorted(glob.glob(sys.argv[1]+"/*.jpg")):\n i=Image.open(f);i.convert("RGB").resize((w,round(w*.625/2)*2),Image.LANCZOS).save(f,quality=95)',this.dir,String(width)]);const base=path.join(OUT,this.name),src=['-loglevel','error','-y','-framerate',String(this.fps),'-i',path.join(this.dir,'%05d.jpg')],vf='scale='+width+':-2:flags=lanczos';
  execFileSync('ffmpeg',[...src,'-vf',vf+',format=yuv420p','-c:v','libx264','-preset','slow','-crf','23','-movflags','+faststart','-an',base+'.mp4']);
  execFileSync('ffmpeg',['-loglevel','error','-y','-i',path.join(this.dir,'00000.jpg'),'-vf',vf,base+'-first.png']);execFileSync('ffmpeg',['-loglevel','error','-y','-i',path.join(this.dir,String(this.n-1).padStart(5,'0')+'.jpg'),'-vf',vf,base+'-last.png']);log('film',this.name,this.n,fs.statSync(base+'.mp4').size);}}
/** Draws with the real pen: pointer events on the app's own canvas. */
async function write(page,strokes,film,perFrame=9){
 const box=()=>page.locator('#inkCanvas').boundingBox();let k=0;
 for(const s of strokes){const b=await box(),at=([x,y])=>[b.x+x*b.width,b.y+y*b.height];await page.mouse.move(...at(s.points[0]));await page.mouse.down();for(const p of s.points.slice(1)){await page.mouse.move(...at(p));if(film&&++k%perFrame===0)await film.frame(page);}await page.mouse.up();}
}
/** A drawn pointer, so a film shows where each press happens. */
class Hand{constructor(page,film){this.page=page;this.film=film;this.x=640;this.y=520;}
 async show(){await this.page.evaluate(([x,y])=>{document.querySelector('#filmHand')?.remove();const n=document.createElement('div');n.id='filmHand';n.style.cssText='position:fixed;left:0;top:0;width:34px;height:34px;z-index:2147483647;pointer-events:none';n.innerHTML='<svg width="34" height="34" viewBox="0 0 34 34"><circle id="filmTap" cx="6" cy="5" r="0" fill="#7a4fc4" opacity=".35"/><path d="M6 4v22l5.6-5 3.6 8.200 4-1.800-3.600-8h7.600z" fill="#1c1e2a" stroke="#fff" stroke-width="1.800" stroke-linejoin="round"/></svg>';n.style.overflow='visible';n.firstChild.style.overflow='visible';document.body.append(n);n.style.transform=`translate(${x-6}px,${y-4}px)`;},[this.x,this.y]);}
 async put(x,y){this.x=x;this.y=y;await this.page.evaluate(([x,y])=>{const n=document.querySelector('#filmHand');if(n)n.style.transform=`translate(${x-6}px,${y-4}px)`;},[x,y]);}
 async to(x,y,frames=9){const a=this.x,b=this.y;for(let i=1;i<=frames;i++){const t=i/frames,e=t<.5?2*t*t:1-(-2*t+2)**2/2;await this.put(a+(x-a)*e,b+(y-b)*e);await this.film.frame(this.page);}}
 async tap(on){await this.page.evaluate(r=>document.querySelector('#filmTap')?.setAttribute('r',r),on?14:0);}
 /** Moves to an element, presses it with the real mouse and shows the press. */
 async press(target,{frames=9,after=3,real=true}={}){const b=await target.boundingBox();if(!b)throw Error('Nothing to press: '+target);const x=b.x+b.width/2,y=b.y+b.height/2;await this.to(x,y,frames);await this.tap(true);await this.film.frame(this.page,2);if(real)await this.page.mouse.click(x,y);else await target.click();await this.film.frame(this.page);await this.tap(false);await this.film.frame(this.page,after);}
 async pressAt(x,y,frames=8){await this.to(x,y,frames);await this.tap(true);await this.film.frame(this.page,2);await this.page.mouse.click(x,y);await this.tap(false);await this.film.frame(this.page,2);}
 async type(text,every=2){let i=0;for(const c of text){if(c==='\n')await this.page.keyboard.press('Enter');else await this.page.keyboard.type(c);if(++i%every===0)await this.film.frame(this.page);}await this.film.frame(this.page,3);}
}
/** Scrolls the notebook smoothly by some pixels. */
async function slide(page,film,by,frames=14){const a=await page.evaluate(()=>document.querySelector('#pageArea').scrollTop);for(let i=1;i<=frames;i++){const t=i/frames,e=t<.5?2*t*t:1-(-2*t+2)**2/2;await scroll(page,a+by*e);await film.frame(page);}}
module.exports={Hand,slide,scene,OUT,sleep,log,prime,seed,ready,openDoc,drawer,scroll,shot,Film,write};
