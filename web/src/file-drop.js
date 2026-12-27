// Files dragged in from the computer. A browser opens a dropped file in place of the page, so
// every file drag is answered here from the first moment, also before the app itself is ready.
let app=null,ghost=null,row=null,leaving=0;
const types=e=>[...(e.dataTransfer?.types||[])],carriesFiles=e=>types(e).includes('Files');
// GNOME's browser shows a file as a bare address and never hands it over, but would still open
// it here. So an address is only let into text.
const straysOff=e=>!carriesFiles(e)&&types(e).includes('text/uri-list')&&!e.target?.closest?.('input,textarea,[contenteditable]');
// A file field takes its own drops.
const fileField=e=>e.target?.closest?.('input[type=file]:not(:disabled)');
function clear(){clearTimeout(leaving);leaving=0;row?.classList.remove('drop');row=null;ghost?.remove();ghost=null;}
function show(e,spot){
 const at=spot.refused?null:spot.row;if(row!==at){row?.classList.remove('drop');row=at;}row?.classList.add('drop');
 if(!ghost){ghost=document.createElement('div');ghost.className='drag-ghost';document.body.append(ghost);}
 ghost.textContent=spot.refused||'Add to '+spot.name;
 ghost.style.transform='translate('+Math.max(0,Math.min(e.clientX+16,innerWidth-ghost.offsetWidth-8))+'px,'+Math.max(0,Math.min(e.clientY+20,innerHeight-ghost.offsetHeight-8))+'px)';
}
const over=e=>{
 if(!carriesFiles(e)||fileField(e)){clear();if(straysOff(e)){e.preventDefault();e.dataTransfer.dropEffect='none';}return;}
 e.preventDefault();clearTimeout(leaving);leaving=0;const spot=app?.spot(e.target)||null;
 e.dataTransfer.dropEffect=spot?'copy':'none';if(spot)show(e,spot);else clear();
};
window.addEventListener('dragenter',over);window.addEventListener('dragover',over);
// Some browsers never say where a drag went, so it has left when nothing follows.
window.addEventListener('dragleave',e=>{if(!e.relatedTarget&&!leaving)leaving=setTimeout(clear,120);});
window.addEventListener('drop',e=>{
 if(!carriesFiles(e)||fileField(e)){clear();if(straysOff(e))e.preventDefault();return;}
 e.preventDefault();const spot=app?.spot(e.target)||null,files=[...e.dataTransfer.files];clear();if(spot&&files.length)app.take(files,spot);
});
/** spot(node) says where a drop there would land, or nothing; take(files,spot) brings them in. */
export function takeDroppedFiles(handlers){app=handlers;}
