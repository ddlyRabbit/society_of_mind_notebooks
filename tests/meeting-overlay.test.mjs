import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recordingOverlayStatus,setRecordingOverlay} from '../web/src/meeting-overlay.js';
test('optional overlay requires Android native, permission and explicit opt-in',async()=>{
 let permission=false,enabled=false,opened=0,writes=0;
 const native={overlayStatus:async()=>({available:true,permissionGranted:permission,enabled}),openOverlaySettings:async({confirmed})=>{assert.equal(confirmed,true);opened++;},setOverlayEnabled:async({enabled:value,confirmed})=>{assert.equal(typeof value,'boolean');if(value){assert.equal(permission,true);assert.equal(confirmed,true);}enabled=value;writes++;}};
 const setPlatform=(kind,isNative=true)=>globalThis.Capacitor={getPlatform:()=>kind,isNativePlatform:()=>isNative,Plugins:{MeetingNative:native}};
 try{
  setPlatform('ios');assert.equal(await recordingOverlayStatus(),null);assert.equal(opened,0);
  setPlatform('android',false);assert.equal(await recordingOverlayStatus(),null);
  setPlatform('android');assert.deepEqual(await recordingOverlayStatus(),{available:true,permissionGranted:false,enabled:false});
  await assert.rejects(()=>setRecordingOverlay(true));assert.equal(opened,0);assert.equal(writes,0);
  assert.equal(await setRecordingOverlay(true,{confirmed:true}),false);assert.equal(opened,1);assert.equal(writes,0);
  permission=true;assert.equal((await recordingOverlayStatus()).enabled,false);
  assert.equal(await setRecordingOverlay(true,{confirmed:true}),true);assert.equal((await recordingOverlayStatus()).enabled,true);assert.equal(writes,1);
  await setRecordingOverlay(false);assert.equal((await recordingOverlayStatus()).enabled,false);assert.equal(writes,2);
  permission=false;enabled=true;assert.equal((await recordingOverlayStatus()).enabled,false,'Revoked permission cannot show enabled state');
 }finally{delete globalThis.Capacitor;}
});
