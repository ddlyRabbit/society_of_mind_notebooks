import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {mountRecordingIndicator} from '../web/src/meeting-capture.js';

test('Android delegates controls to its foreground notification and removes the tap listener on close',async()=>{
 let tapped,removed=false,opened=false;
 const native={addListener:async(name,fn)=>{
  assert.equal(name,'openRecording');tapped=fn;
  return {remove(){removed=true;}};
 }};
 const previous=globalThis.Capacitor,root={hidden:false};
 try{
  globalThis.Capacitor={getPlatform:()=>'android',isNativePlatform:()=>true,Plugins:{MeetingNative:native}};
  const dispose=mountRecordingIndicator(root,{open:()=>{opened=true;}});
  assert.equal(root.hidden,true);
  await tapped({id:'closed'});
  assert.equal(opened,false);
  dispose();await new Promise(resolve=>setImmediate(resolve));
  assert.equal(removed,true);
 }finally{globalThis.Capacitor=previous;}
});

test('Android requests a live notification without drawing on top of other apps',()=>{
 const read=path=>readFileSync(new URL('../android/app/src/main/'+path,import.meta.url),'utf8');
 const manifest=read('AndroidManifest.xml'),service=read('java/co/societyofmind/notebooks/MeetingRecorderService.java');
 assert.doesNotMatch(manifest,/SYSTEM_ALERT_WINDOW/);
 assert.match(manifest,/POST_PROMOTED_NOTIFICATIONS/);
 assert.match(service,/setUsesChronometer\(!paused\)/);
 // Asked for every time, so it appears as soon as the person allows it; the app can open that setting.
 assert.match(service,/if\(Build\.VERSION\.SDK_INT>=36\)\{\s*builder\.setRequestPromotedOngoing\(true\)/);
 const plugin=read('java/co/societyofmind/notebooks/MeetingNative.java');
 assert.match(plugin,/ACTION_APP_NOTIFICATION_PROMOTION_SETTINGS/);assert.match(plugin,/handleOnResume\(\)\{super\.handleOnResume\(\);MeetingRecorderService\.refresh\(\)/);
 assert.match(service,/paused\?"Resume":"Pause",toggle/);
 assert.match(service,/"Stop",stop/);
});
test('a no to notifications does not stop a recording',()=>{
 const read=path=>readFileSync(new URL('../android/app/src/main/java/co/societyofmind/notebooks/'+path,import.meta.url),'utf8'),plugin=read('MeetingNative.java'),service=read('MeetingRecorderService.java');
 assert.match(plugin,/void notificationResult\(PluginCall call\)\{begin\(call\);\}/);assert.doesNotMatch(plugin,/if\(!MeetingRecorderService\.notificationEnabled/);
 // The channel is there before Android is asked whether it may be seen; without it the service could not start.
 assert.ok(service.indexOf('manager.createNotificationChannel(')<service.indexOf('manager.areNotificationsEnabled()'));
});
