// What is typed on a page is drawn into its PDF as a picture, so that every script and font looks as it does in the app. These
// are the same words once more, with nothing to see: they can be found, selected and copied, and read aloud.
// The font has only empty letters; what each stands for is in its ToUnicode table.
import {PDFName} from '../vendor/pdf-lib.mjs';
const N=PDFName.of,PER_FONT=250,WIDE=500,num=x=>String(Math.round(x*1000)/1000),hex=(n,w)=>n.toString(16).padStart(w,'0').toUpperCase();
const utf16=c=>Array.from({length:c.length},(_,i)=>hex(c.charCodeAt(i),4)).join('');
export class HiddenWords{
 constructor(pdf){this.pdf=pdf;this.codes=new Map();this.fonts=[];}
 /** Which font and code stand for this letter. */
 code(letter){let at=this.codes.get(letter);if(at)return at;const last=this.fonts.at(-1),font=last&&last.letters.length<PER_FONT?last:(this.fonts.push({ref:this.pdf.context.nextRef(),letters:[]}),this.fonts.at(-1));font.letters.push(letter);at=[font,font.letters.length];this.codes.set(letter,at);return at;}
 /** words: [{text,x,y,width,size}] in points; x and y are where the line begins on its base line, turn how the page lies. */
 draw(page,words,turn=[1,0,0,1]){
  const names=new Map(),name=f=>{if(!names.has(f))names.set(f,page.node.newFontDictionary('SomWords',f.ref).asString());return names.get(f);},out=[];
  for(const {text,x,y,width,size} of words){
   const letters=[...text];if(!letters.length||!(size>0)||!(width>0)||![x,y].every(Number.isFinite))continue;const step=width/letters.length;out.push(num(step/(size*WIDE/1000)*100)+' Tz');
   // One piece for each run of letters from the same font.
   for(let i=0;i<letters.length;){const [f]=this.code(letters[i]);let codes='',n=i;for(;n<letters.length;n++){const [g,c]=this.code(letters[n]);if(g!==f)break;codes+=hex(c,2);}
    out.push(name(f)+' '+num(size)+' Tf',[...turn.map(num),num(x+turn[0]*step*i),num(y+turn[1]*step*i)].join(' ')+' Tm','<'+codes+'> Tj');i=n;}
  }
  if(out.length)page.node.addContentStream(this.pdf.context.register(this.pdf.context.flateStream(['q','BT','3 Tr',...out,'ET','Q'].join('\n')+'\n')));
 }
 /** Before the PDF is saved: the letters that were used. */
 close(){
  const c=this.pdf.context;if(!this.fonts.length)return;const empty=c.register(c.stream(WIDE+' 0 d0\n'));
  for(const {ref,letters} of this.fonts){
   const rows=letters.map((l,i)=>'<'+hex(i+1,2)+'> <'+utf16(l)+'>'),blocks=[];for(let i=0;i<rows.length;i+=100)blocks.push(Math.min(100,rows.length-i)+' beginbfchar\n'+rows.slice(i,i+100).join('\n')+'\nendbfchar');
   const table=c.register(c.flateStream('/CIDInit /ProcSet findresource begin\n12 dict begin\nbegincmap\n/CMapName /SomWords def\n/CMapType 2 def\n1 begincodespacerange\n<00> <FF>\nendcodespacerange\n'+blocks.join('\n')+'\nendcmap\nCMapName currentdict /CMap defineresource pop\nend\nend\n'));
   c.assign(ref,c.obj({Type:'Font',Subtype:'Type3',FontBBox:[0,-200,WIDE,800],FontMatrix:[.001,0,0,.001,0,0],CharProcs:{e:empty},Encoding:{Type:'Encoding',Differences:[1,...letters.map(()=>'e')]},FirstChar:1,LastChar:letters.length,Widths:letters.map(()=>WIDE),Resources:{},ToUnicode:table}));
  }
 }
}
