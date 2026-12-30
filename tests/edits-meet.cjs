'use strict';
// Someone has a field open while the same words change underneath: another device sends a correction, or the notes model
// writes one. Leaving the field must never put the old words back, and nothing that either side wrote may be lost.
// Used by tests/notes-arrive-ui.cjs with two devices and by tests/android-journey.cjs in the installed app.
const assert=require('node:assert/strict');
const ID='edits-meet-recording',KEY=i=>ID+'-'+i,LINES=['We start with the hotl','La reunion empieza ahora','The robbot walks on friday','We meet at for'];
const session={recordingId:ID,deviceKey:'11111111-1111-4111-8111-111111111111',state:'stopped',startedAt:1700000000000,elapsedMs:60000,engine:'native-aac',consent:true,mode:'in-person',sources:['microphone'],processing:{state:'complete',origin:'11111111-1111-4111-8111-111111111111'}};
const line=(i,text,more={})=>['meetingText',KEY(i),{recordingId:ID,index:i,startMs:i*15000,endMs:i*15000+9000,text,language:'en',...more}];
const summary=(keyPoints,actions,more={})=>['meetingSummary',ID,{recordingId:ID,schema:3,language:'en',generatedAt:1700000000000,keyPoints:keyPoints.map(text=>({text})),actions:actions.map(text=>({text})),questions:[],...more}];
const title=text=>['meetingInfo','header',{title:text,manual:{title:true}}];
const rows=()=>[['meetingSessions',ID,session],...LINES.map((t,i)=>line(i,t,i===1?{untranslated:true,language:'es'}:{})),summary(['The hotl is booked','Ramp tests are done'],['Test on gravel']),title('Weekly')];
/** Writes records on this very device, the way the notes model does, and says so the way it does. quiet: before anyone was told. */
const putHere=(page,name)=>async(list,{quiet=false}={})=>page.evaluate(async({name,list,quiet,ID})=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),doc=(await l.list()).find(x=>x.title===name),s=doc.sections.find(x=>x.type==='meeting'),a={binding:await l.cacheState('binding:'+doc.id)||null,lockTokens:[]};
 for(const [col,id,value] of list)await l.putSectionRecord(doc.id,s.id,col,id,value,a,s.records[col]?.[id]??null);l.db.close();
 if(!quiet)window.dispatchEvent(new CustomEvent('som-meeting-processing',{detail:{docId:doc.id,sectionId:s.id,recordingId:ID,stage:'Translating '+list[0][1],completed:1,total:4}}));},{name,list,quiet,ID});
/** A notebook of its own, for a device without another one. */
const makeHere=(page,name)=>page.evaluate(async({name,list})=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),a={binding:null,lockTokens:[]},d=await l.createNotebook(name,'ruled'),doc=await l.createSection(d.id,{title:'Meeting',type:'meeting',afterPageId:d.pages[0].id,replacePlaceholder:false},a),s=doc.sections.find(x=>x.type==='meeting');for(const [c,i,v] of list)await l.putSectionRecord(d.id,s.id,c,i,v,a);l.db.close();},{name,list:rows()});
/** The meeting is open on page. arrives(rows) makes news come in from elsewhere. */
async function editsMeet(page,name,check,arrives){
 const here=putHere(page,name),read=()=>page.evaluate(async({name,ID})=>{const {Library}=await import('./src/library.js'),l=await new Library().open(),r=(await l.list()).find(x=>x.title===name).sections.find(x=>x.type==='meeting').records;l.db.close();const s=r.meetingSummary[ID];return {lines:[0,1,2,3].map(i=>r.meetingText[ID+'-'+i].text),edited:[0,1,2,3].map(i=>!!r.meetingText[ID+'-'+i].edited),points:s.keyPoints.map(p=>p.text),actions:s.actions.map(p=>p.text),title:r.meetingInfo.header.title};},{name,ID});
 const at=i=>page.locator('p[data-block="'+KEY(i)+'"]'),status=()=>page.locator('.meeting-status').first().textContent(),news=()=>page.waitForTimeout(2600),leave=async()=>{await page.evaluate(()=>document.activeElement.blur());await page.waitForTimeout(700);};
 const end=async()=>{await page.keyboard.press('End');},stand=async(field,want)=>{assert.equal(await field(),want);await page.waitForTimeout(2200);assert.equal(await field(),want,'and it stays');};
 const details=page.locator('.meeting-detail',{has:page.locator('.meeting-transcript')}).first();// The card may be drawn anew while the app is still finding out about its models. Beside the word are buttons.
 for(let i=0;!await at(0).isVisible();i++){if(i>10)throw Error('The transcript does not open');if(!await details.evaluate(d=>d.open))await details.locator(':scope > summary > span').first().click();await page.waitForTimeout(1500);}
 // The card may be drawn anew in the very moment the line is touched. A person touches it again.
 const focus=async i=>{const there=()=>at(i).evaluate(p=>p===document.activeElement);for(let n=0;n<6;n++){await at(i).evaluate(p=>{p.scrollIntoView({block:'center'});p.focus();const r=document.createRange();r.selectNodeContents(p);r.collapse(false);const s=getSelection();s.removeAllRanges();s.addRange(r);});if(await there())return;await page.waitForTimeout(400);}assert.fail('The line cannot be typed in');};
 const words=i=>async()=>{const r=await read();assert.equal(await at(i).textContent(),r.lines[i],'the page shows what is stored');return r.lines[i];};
 await check('a line that was only looked at takes the correction from another device',async()=>{
  await focus(0);await arrives([line(0,'We start with the hotel',{edited:true})]);await news();assert.equal(await at(0).textContent(),LINES[0],'the line does not change under the cursor');await leave();await stand(words(0),'We start with the hotel');});
 await check('a line that was only looked at takes what the model wrote',async()=>{
  await focus(1);await here([line(1,'The meeting starts now',{translatedFrom:'es'})]);await news();await leave();await stand(words(1),'The meeting starts now');assert.equal((await read()).edited[1],false,'nobody edited it');});
 await check('two changes in one line both stand',async()=>{
  await focus(2);await arrives([line(2,'The robot walks on friday',{edited:true})]);await news();await page.keyboard.type(' at noon');await leave();await stand(words(2),'The robot walks on friday at noon');});
 await check('the same word changed twice: both stay, and it is said',async()=>{
  await focus(3);await arrives([line(3,'We meet at four',{edited:true})]);await news();for(let i=0;i<3;i++)await page.keyboard.press('Backspace');await page.keyboard.type('4');await leave();assert.match(await status(),/Also changed elsewhere/);await stand(words(3),'We meet at four 4');});
 await check('a correction that comes in the same moment, before the page knows',async()=>{
  await focus(3);await page.keyboard.type(' sharp');await here([line(3,'We always meet at four 4',{edited:true}),line(0,'We start at the hotel',{edited:true})],{quiet:true});await leave();await stand(words(3),'We always meet at four 4 sharp');await stand(words(0),'We start at the hotel');});
 await check('typing with nothing new elsewhere is saved as before',async()=>{await focus(2);await page.keyboard.type(' today');await leave();await stand(words(2),'The robot walks on friday at noon today');await focus(2);await leave();await stand(words(2),'The robot walks on friday at noon today');});
 const list=page.getByRole('textbox',{name:'Key points',exact:true}),shown=()=>page.locator('.meeting-part li').evaluateAll(x=>x.map(l=>l.textContent).filter(Boolean));
 await check('points typed while the summary changes elsewhere',async()=>{
  await list.locator('li').nth(1).click();await end();await arrives([summary(['The hotel is booked','Ramp tests are done'],['Test on gravel','Call the hotel'],{edited:true,editedParts:['keyPoints','actions']})]);await news();await page.keyboard.type(' today');await page.waitForTimeout(900);await page.keyboard.type(' at last');await leave();await page.waitForTimeout(2200);
  const r=await read();assert.deepEqual([r.points,r.actions],[['The hotel is booked','Ramp tests are done today at last'],['Test on gravel','Call the hotel']]);assert.deepEqual(await shown(),[...r.points,...r.actions],'the page shows what is stored');});
 const field=page.locator('.meeting-pad input').first();
 await check('a title that was only looked at, and one that is typed in',async()=>{
  await field.focus();await arrives([title('Weekly robotics')]);await news();await leave();assert.equal((await read()).title,'Weekly robotics');await page.waitForTimeout(1900);assert.equal(await field.inputValue(),'Weekly robotics');
  await field.focus();await end();await arrives([title('Our weekly robotics')]);await news();await page.keyboard.type(' call');await leave();assert.equal((await read()).title,'Our weekly robotics call');await page.waitForTimeout(1900);assert.equal(await field.inputValue(),'Our weekly robotics call');});
}
module.exports={editsMeet,putHere,makeHere,rows};
