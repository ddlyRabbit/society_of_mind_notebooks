import test from 'node:test';
import assert from 'node:assert/strict';
import {meetingSpeechSelector,THEWHISPER_NATIVE_TARGET,SELECTED_TRANSCRIPTION_FAMILY} from '../web/src/meeting-speech-selector.js';
import {ANDROID_NATIVE_SPEECH_PACK,ANDROID_NATIVE_SPEECH_BYTES} from '../web/src/meeting-native-android-speech.js';
test('native speech selector never exposes uncompiled adapter or embedded Learn',async()=>{
 const fake={getPlatform:()=> 'android',isNativePlatform:()=>true,Plugins:{AndroidSpeechNative:{probe:async()=>({available:false})}}};
 const no=await meetingSpeechSelector({cap:fake});assert.ok(!no.packs[ANDROID_NATIVE_SPEECH_PACK]);
 const embedded=await meetingSpeechSelector({cap:fake,enabled:false});assert.deepEqual(Object.keys(embedded.packs),[]);assert.throws(()=>embedded.create(ANDROID_NATIVE_SPEECH_PACK),/unavailable/);
});
test('original native Whisper Small is not silently substituted for selected TheWhisper',async()=>{
 let install=0;const cap={getPlatform:()=> 'android',isNativePlatform:()=>true,Plugins:{AndroidSpeechNative:{probe:async()=>({available:true,pack:ANDROID_NATIVE_SPEECH_PACK,bytes:ANDROID_NATIVE_SPEECH_BYTES,vulkanCompiled:false}),install:()=>install++,status:async()=>({installed:false}),close:async()=>{}}}};
 const s=await meetingSpeechSelector({cap});assert.equal(SELECTED_TRANSCRIPTION_FAMILY,'thewhisper-turbo');assert.ok(!s.packs[ANDROID_NATIVE_SPEECH_PACK]);assert.equal(install,0);assert.throws(()=>s.create(ANDROID_NATIVE_SPEECH_PACK),/unavailable/);
});
test('Apple native selector validates actual reported pack allowlist and does not install',async()=>{
 let installs=0;
 const plugin={probe:async()=>({speechAvailable:true,packs:['native-whisper-small-q5_1','forged-native-pack'],metalCapable:true,runtime:'mock'}),modelStatus:async()=>({installed:false}),installModel:async()=>{installs++;},transcribePCM:async()=>{},cancel:async()=>{},releaseEngine:async()=>{}};
 const cap={getPlatform:()=> 'ios',isNativePlatform:()=>true,Plugins:{MeetingInferenceNative:plugin}},prior=globalThis.Capacitor;
 globalThis.Capacitor=cap;
 try{const s=await meetingSpeechSelector({cap});assert.ok(!s.packs['native-whisper-small-q5_1']);assert.ok(!s.packs['forged-native-pack']);assert.equal(installs,0);}
 finally{globalThis.Capacitor=prior;}
});
