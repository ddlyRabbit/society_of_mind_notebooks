// The typefaces a text box can use. All but the two system ones ship with the
// app, so a note looks the same on every device and in an exported PDF.
// Calibri itself cannot be shipped; Carlito has the same letter widths and
// stands in for it wherever Calibri is not installed.
const one=(file,weight)=>[[file,weight]],pair=name=>[[name+'-Regular.ttf','400'],[name+'-Bold.ttf','700']];
export const FONTS=Object.freeze({__proto__:null,
 calibri:{label:'Calibri',css:'Calibri, Carlito, sans-serif',face:'Carlito',files:pair('Carlito')},
 sans:{label:'Plain',css:'system-ui, sans-serif'},
 nunito:{label:'Nunito',css:'Nunito, sans-serif',face:'Nunito',files:one('Nunito.ttf','400 700')},
 poppins:{label:'Poppins',css:'Poppins, sans-serif',face:'Poppins',files:pair('Poppins')},
 oswald:{label:'Oswald',css:'Oswald, sans-serif',face:'Oswald',files:one('Oswald.ttf','400 700')},
 serif:{label:'Serif',css:'Georgia, serif'},
 lora:{label:'Lora',css:'Lora, serif',face:'Lora',files:one('Lora.ttf','400 700')},
 playfair:{label:'Playfair Display',css:'"Playfair Display", serif',face:'Playfair Display',files:one('PlayfairDisplay.ttf','400 700')},
 robotoslab:{label:'Roboto Slab',css:'"Roboto Slab", serif',face:'Roboto Slab',files:one('RobotoSlab.ttf','400 700')},
 mono:{label:'Typewriter',css:'ui-monospace, monospace'},
 courierprime:{label:'Courier Prime',css:'"Courier Prime", monospace',face:'Courier Prime',files:pair('CourierPrime')},
 handwriting:{label:'Handwriting',css:'Caveat, cursive',face:'Caveat',files:pair('Caveat')},
 patrickhand:{label:'Patrick Hand',css:'"Patrick Hand", cursive',face:'Patrick Hand',files:one('PatrickHand-Regular.ttf','400')},
 dancing:{label:'Dancing Script',css:'"Dancing Script", cursive',face:'Dancing Script',files:one('DancingScript.ttf','400 700')}});
export const DEFAULT_FONT='calibri';
export const isFont=id=>typeof id==='string'&&!!FONTS[id];
const loads=new Map();
/** Load what these texts need before measuring or drawing them. Never rejects. */
export function ensureFonts(ids){
 if(!globalThis.document?.fonts||!globalThis.FontFace)return Promise.resolve();
 return Promise.all([...new Set(ids)].filter(id=>FONTS[id]?.files).map(id=>{
  if(!loads.has(id)){const {face,files}=FONTS[id];loads.set(id,Promise.all(files.map(([file,weight])=>new FontFace(face,'url("'+new URL('../fonts/'+file,import.meta.url).href+'")',{weight}).load())).then(list=>{for(const f of list)document.fonts.add(f);},()=>{loads.delete(id);}));}
  return loads.get(id);
 }));
}
