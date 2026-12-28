// Before the folder window opens: what to choose there, and what comes of it, shown once round every nine seconds.
// Left is the vault, right the library. The vault's lines stay where they are, because it is only copied.
const VAULT=[['folder','Trips'],['note','Lisbon.md'],['note','Ideas.md'],['pdf','Map.pdf']];
const FOLDER='M3 6.5h6l2 2.5h10v10.5H3z',NOTE='M6 3h9l4 4v14H6zM9 11h7M9 15h7';
function line(el,icon,kind,text){
 const row=el('span',undefined,{class:'vault-row '+kind});
 if(kind==='book')row.append(icon('notebook'));else if(kind==='pdf')row.append(icon('pdf'));
 else{const s=document.createElementNS('http://www.w3.org/2000/svg','svg'),p=document.createElementNS(s.namespaceURI,'path');for(const [k,v] of Object.entries({class:'ui-icon',viewBox:'0 0 24 24','aria-hidden':'true'}))s.setAttribute(k,v);p.setAttribute('d',kind==='folder'?FOLDER:NOTE);s.append(p);row.append(s);}
 row.append(el('span',text));return row;
}
/** The nodes of the sheet. browser: a browser's own window speaks of an upload, which this is not. */
export function vaultGuide({el,icon,browser=false}){
 const stage=el('div',undefined,{class:'vault-stage',role:'img','aria-label':'The folders, notes and PDFs of a vault are copied into Notebooks, where each note becomes a notebook.'}),card=(title,cls,rows)=>{const c=el('div',undefined,{class:'vault-card '+cls,'aria-hidden':'true'});c.append(el('b',title),...rows);return c;};
 stage.append(card('Your vault','from',VAULT.map(([k,t])=>line(el,icon,k,t))),card('Notebooks','to',VAULT.map(([k,t])=>line(el,icon,k==='note'?'book':k,t.replace(/\.\w+$/,'')))),el('i',undefined,{class:'vault-hand','aria-hidden':'true'}));
 const steps=el('ol',undefined,{class:'vault-steps'});for(const t of ['Choose the folder named like your vault','Folders, notes, pictures and PDFs are copied','Open one and write on'])steps.append(el('li',t));
 return [stage,steps,el('p','Your vault stays as it is.'+(browser?' If your browser says “upload”: nothing comes to us.':''),{class:'muted small'})];
}
