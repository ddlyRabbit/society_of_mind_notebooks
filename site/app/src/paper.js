// Physical paper geometry is stored in PDF points. Missing metadata keeps old A4 layout exactly.
export const NOTE_SIZE=Object.freeze({width:595.28,height:841.89});
// Distance between ruled lines, squares or dots, in points.
export const MIN_SPACING=5.85,MAX_SPACING=16.9,DEFAULT_SPACING=NOTE_SIZE.width/48;
const hex=/^#[a-fA-F0-9]{6}$/;
const bounded=(v,min,max)=>typeof v==='number'&&Number.isFinite(v)&&v>=min&&v<=max;
export function cleanPaper(value){
 if(value==null)return null;
 if(typeof value!=='object'||Array.isArray(value)||!bounded(value.width,144,1440)||!bounded(value.height,144,1440)||!bounded(value.spacing,5,72)||!bounded(value.margin,0,Math.min(value.width,value.height)/4)||!hex.test(value.color))throw Error('Invalid custom paper geometry or color');
 const backgroundId=value.backgroundId;if(backgroundId!=null&&(typeof backgroundId!=='string'||!/^[-\w]{1,90}$/.test(backgroundId)))throw Error('Invalid paper background');
 const name=String(value.name||'').trim().slice(0,80);if(/[\x00-\x1f\x7f]/.test(name))throw Error('Invalid paper preset name');
 return {width:Math.round(value.width*100)/100,height:Math.round(value.height*100)/100,spacing:Math.round(value.spacing*100)/100,margin:Math.round(value.margin*100)/100,color:value.color.toLowerCase(),...(name?{name}:{}),...(backgroundId?{backgroundId}:{})};
}
export function withoutBackground(paper){if(!paper)return null;const {backgroundId,...rest}=paper;return cleanPaper(rest);}
export function pageGeometry(page){return page?.paper?{width:page.paper.width,height:page.paper.height}:NOTE_SIZE;}
/** How much of a page's height one ruled row, square or dot row takes. */
export function rowShare(page){const g=pageGeometry(page),mark=page?.paper?Math.min(MAX_SPACING,page.paper.spacing):DEFAULT_SPACING*g.width/NOTE_SIZE.width;return 1/Math.max(1,Math.round(g.height/mark));}
export function cleanPageMeta(raw){
 if(!raw||typeof raw!=='object'||Array.isArray(raw)||typeof raw.id!=='string'||!/^[-\w]{1,80}$/.test(raw.id))throw Error('Invalid page metadata');
 const out={id:raw.id};
 for(const k of Object.keys(raw))if(!['id','bookmarked','outlineTitle','paper','template'].includes(k))throw Error('Unknown page metadata');
 if('bookmarked'in raw){if(typeof raw.bookmarked!=='boolean')throw Error('Invalid bookmark');out.bookmarked=raw.bookmarked;}
 if('outlineTitle'in raw){if(raw.outlineTitle===null)out.outlineTitle=null;else{if(typeof raw.outlineTitle!=='string'||raw.outlineTitle.length>180||/[\x00-\x1f\x7f]/.test(raw.outlineTitle))throw Error('Invalid outline heading');out.outlineTitle=raw.outlineTitle.trim()||null;}}
 if('paper'in raw)out.paper=cleanPaper(raw.paper);
 if('template'in raw){if(!['blank','ruled','grid','dot','cornell','isometric','music','blackboard'].includes(raw.template))throw Error('Invalid paper style');out.template=raw.template;}
 return out;
}
export function applyPageMeta(page,meta,{notebook=true}={}){
 if(meta.id!==page.id)return page;
 if('bookmarked'in meta){if(meta.bookmarked)page.bookmarked=true;else delete page.bookmarked;}
 if('outlineTitle'in meta){if(meta.outlineTitle)page.outlineTitle=meta.outlineTitle;else delete page.outlineTitle;}
 if(notebook){if('paper'in meta){if(meta.paper)page.paper=meta.paper;else delete page.paper;}if(meta.template)page.template=meta.template;}
 return page;
}
// w and h are real screen dots. Straight lines fill whole dots, so they are crisp
// at any size, and sit lightly over the paper colour.
// Phones and Android tablets show the lines, squares and dots darker, by a sixth: there they are thin and seen in bright light.
let depth=1;export const setPaperDepth=n=>{depth=n;};
const deeper=hex=>depth===1?hex:'#'+[1,3,5].map(i=>Math.round(parseInt(hex.slice(i,i+2),16)*depth).toString(16).padStart(2,'0')).join('');
export function drawPaper(ctx,w,h,template,paper=null){
  ctx.save();
  ctx.fillStyle=paper?.color||(template==='blackboard'?'#27322f':'#fffdf8');ctx.fillRect(0,0,w,h);
  ctx.globalAlpha=.65;let colour=deeper('#e2edf6'),thick=Math.max(1,Math.round(w/1600));const step=paper?w/paper.width*paper.spacing:w/24,margin=paper?w/paper.width*paper.margin:w/16,mark=paper?w/paper.width*Math.min(MAX_SPACING,paper.spacing):w/48;
  const line=(x,y,X,Y)=>{
    ctx.fillStyle=ctx.strokeStyle=colour;const near=Math.round(Math.min(x,X)),top=Math.round(Math.min(y,Y));
    if(y===Y)ctx.fillRect(near,Math.round(y-thick/2),Math.round(Math.max(x,X))-near,thick);
    else if(x===X)ctx.fillRect(Math.round(x-thick/2),top,thick,Math.round(Math.max(y,Y))-top);
    else{ctx.lineWidth=thick;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(X,Y);ctx.stroke();}
  };
  // Lines run edge to edge with a whole number of rows per page, so pages join
  // without a visible break in continuous scrolling.
  const rowStep=h/Math.max(1,Math.round(h/mark)),colStep=w/Math.max(1,Math.round(w/mark));
  // Cornell and music paper are no longer offered. Pages that have them keep their lines.
  if(template==='cornell')for(let y=margin;y<h-margin;y+=step)line(margin,y,w-margin,y);
  // Ruled and squared lines are a quarter thicker: a whole dot and a light edge beside it.
  if(['ruled','grid'].includes(template))thick*=1.25;
  if(['ruled','grid'].includes(template))for(let y=rowStep/2;y<h;y+=rowStep)line(0,y,w,y);
  if(template==='grid')for(let x=colStep/2;x<w;x+=colStep)line(x,0,x,h);
  if(template==='dot'){ctx.fillStyle=deeper('#c6dbec');for(let y=rowStep/2;y<h;y+=rowStep)for(let x=colStep/2;x<w;x+=colStep){ctx.beginPath();ctx.arc(Math.round(x),Math.round(y),Math.max(.8,w/750),0,2*Math.PI);ctx.fill();}}
  if(template==='cornell'){colour=deeper('#9fa8bf');thick=Math.max(1,Math.round(w/900));line(w*.29,margin,w*.29,h*.8);line(margin,h*.8,w-margin,h*.8);line(margin,margin*1.8,w-margin,margin*1.8);}
  if(template==='isometric'){
    ctx.beginPath();ctx.rect(margin,margin,w-2*margin,h-2*margin);ctx.clip();const rise=step*Math.sqrt(3)/2;
    for(let y=margin;y<h+margin;y+=rise)line(margin,y,w-margin,y);
    for(let x=-h;x<w+h;x+=step){line(x,margin,x+(h-2*margin)/Math.sqrt(3),h-margin);line(x,margin,x-(h-2*margin)/Math.sqrt(3),h-margin);}
  }
  if(template==='music')for(let y=margin+step;y<h-margin-2*step;y+=step*3.5)for(let i=0;i<5;i++)line(margin,y+i*step*.32,w-margin,y+i*step*.32);
  ctx.restore();
}
