// From the version before, with notes in it.
const {execFileSync}=require('node:child_process');
module.exports=async(kind,L)=>{if(kind.startsWith('web'))return;let c;
 const fill=async()=>{await c.newNote('Old note');await c.textAt(.1,.1,'written in the old version');await c.done();await c.pen();await c.draw([[.2,.4],[.7,.45]]);await c.list();if(!c.android)await c.pdf('reading.pdf');else await c.pdf('reading.pdf');await L.sleep(6000);await c.closeList();await c.shot('old');return [await c.doc('Old note'),await c.doc('reading'),(await c.titles()).length];};
 const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);let before,after;
 if(kind==='ubuntu'){const run=(...a)=>execFileSync('sudo',a,{stdio:'pipe'});run('apt-get','install','-y','--allow-downgrades','/tmp/dl/Notebooks-1.0.12-ubuntu-amd64.deb');c=await L.open(kind,{tag:'1.0.12'});c.tag='ubuntu-old';await c.part('fill the old one',async()=>{before=await fill();});const profile=c.profile;await c.close();run('apt-get','install','-y','/tmp/dl/Notebooks-1.0.13-ubuntu-amd64.deb');c=await L.open(kind,{profile,first:false});}
 else{L.adb('uninstall',L.APP);L.adb('install','/tmp/dl/Notebooks-1.0.8.apk');c=await L.open(kind);await c.part('fill the old one',async()=>{before=await fill();});L.adb('install','-r','/tmp/dl/Notebooks-1.0.9.apk');await c.restart();}
 await c.part('after the update',async()=>{after=[await c.doc('Old note'),await c.doc('reading'),(await c.titles()).length];c.ok(same(before,after),'every note is as it was',{before,after});c.note('welcomed again',await c.page.locator('dialog.hello').count());await c.openNote('Old note');await c.shot('updated');await c.openNote('reading');await c.shot('updated-pdf');});await c.close();
};
