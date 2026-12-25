// Test-only helper. Append to packaged native-editor-smoke.js in disposable QA
// and call from nativeEditorSmoke before returning to original active page.
// It uses the exact actual WebView UI and IndexedDB, no user data or paid account.
async function checkNativeContinuous({lib,ink,original,phase,wait,check,click}){
 phase('native-quick-note');
 if(!document.querySelector('#quickNote').getClientRects().length)click('libraryToggle');click('quickNote');
 await wait(()=>document.querySelector('#docName')?.textContent.startsWith('Quick note')&&document.querySelector('#pageFrame').dataset.pageReady==='true','explicit native Quick Note');
 const note=(await lib.list()).find(d=>d.title.startsWith('Quick note'));check(note&&note.pages.length===1,'Quick Note did not create exactly one blank notebook');
 const p=note.pages[0].id;
 phase('native-continuous-template');
 const paper={width:792,height:612,spacing:20,margin:20,color:'#fffff0',name:'Native QA landscape'};
 await lib.setPageMeta(note.id,p,{paper,bookmarked:true,outlineTitle:'Native page'});
 for(let n=0;n<2;n++)await lib.addPage(note.id,'grid',(await lib.get(note.id)).pages.at(-1).id,{paper});
 const card=await wait(()=>[...document.querySelectorAll('#documents button')].find(x=>x.textContent.includes(note.title)),'Quick Note library card');card.click();
 await wait(()=>document.querySelector('#pageLabel').textContent==='1 / 3'&&document.querySelector('#pageFrame').dataset.pageReady==='true','native custom landscape page');
 check(document.querySelector('#inkCanvas').width>document.querySelector('#inkCanvas').height,'Custom physical paper geometry not applied');
 click('docActions');let action=await wait(()=>[...document.querySelectorAll('#dialog[open] button')].find(x=>x.textContent==='Continuous pages'),'continuous button');action.click();
 await wait(()=>document.querySelector('#pageArea').classList.contains('continuous-mode')&&document.querySelector('#pageFrame').dataset.pageReady==='true','native continuous view');
 click('next');await wait(()=>document.querySelector('#pageLabel').textContent==='2 / 3'&&document.querySelector('#pageFrame').dataset.pageReady==='true','native next continuous page');
 check(document.querySelectorAll('.continuous-preview').length<=8,'Continuous preview budget exceeded');
 phase('native-page-navigation');
 click('pages');await wait(()=>[...document.querySelectorAll('#dialog[open] button')].find(x=>x.textContent==='Bookmarks'),'native bookmarks navigation');[...document.querySelectorAll('#dialog[open] button')].find(x=>x.textContent==='Bookmarks').click();
 await wait(()=>document.querySelector('#dialog[open] .page-nav-go')?.textContent.includes('Native page'),'native bookmark and outline');
 click('dialogClose');click('docActions');action=await wait(()=>[...document.querySelectorAll('#dialog[open] button')].find(x=>x.textContent==='Writing window'),'native writing window button');action.click();
 await wait(()=>!document.querySelector('#writingWindow').hidden&&document.querySelector('#pageFrame').dataset.pageReady==='true','native writing window mode');
 const area=document.querySelector('#pageArea'),canvas=document.querySelector('#inkCanvas'),before=area.scrollTop,maximum=area.scrollHeight-area.clientHeight,step=paper.spacing*document.querySelector('#pageFrame').clientHeight/paper.height;
 check(before===0&&document.querySelector('#writingPrev').disabled&&!document.querySelector('#writingNext').disabled&&maximum>=step,'Native writing area lacks physical line room '+JSON.stringify({before,maximum,step,area:[area.clientWidth,area.clientHeight],canvas:[canvas.width,canvas.height]}));
 check(Math.max(canvas.width,canvas.height)<=3200,'Native writing canvas exceeded raster cap');click('writingNext');
 await wait(()=>area.scrollTop>before,'native magnified physical line step');check(Math.abs(area.scrollTop-before-step)<=2,'Native magnified line stepping did not follow physical paper spacing');
 click('writingPrev');await wait(()=>area.scrollTop<=.5&&document.querySelector('#writingPrev').disabled,'native previous writing line and boundary');click('writingDone');
 await wait(()=>document.querySelector('#pageArea').classList.contains('continuous-mode')&&document.querySelector('#pageFrame').dataset.pageReady==='true','native resume continuous after writing window');
 // Return to original fixture so the existing real pointer test remains valid.
 const originalCard=await wait(()=>[...document.querySelectorAll('#documents button')].find(x=>x.textContent.includes(original.title)),'original library card');originalCard.click();
 await wait(()=>document.querySelector('#docName').textContent===original.title&&document.querySelector('#pageLabel').textContent==='1 / '+original.pages.length&&document.querySelector('#pageFrame').dataset.pageReady==='true','restore original native pointer target');
 return {quickNote:true,continuous:true,physicalPaper:true,outline:true,writingWindow:true};
}
