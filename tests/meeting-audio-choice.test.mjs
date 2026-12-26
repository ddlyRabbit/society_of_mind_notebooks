import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {audioSyncChosen,chooseAudioSync} from '../web/src/meeting-section.js';
test('meeting audio stays on the device until its owner chooses otherwise',()=>{
 const kept=new Map(),store={getItem:k=>kept.get(k)??null,setItem:(k,v)=>kept.set(k,v),removeItem:k=>kept.delete(k)};
 assert.equal(audioSyncChosen(store),false);chooseAudioSync(true,store);assert.equal(audioSyncChosen(store),true);chooseAudioSync(false,store);assert.equal(audioSyncChosen(store),false);
 assert.equal(audioSyncChosen(null),false);assert.equal(audioSyncChosen({getItem(){throw Error('blocked');}}),false);
 const src=readFileSync(new URL('../web/src/meeting-section.js',import.meta.url),'utf8');assert.match(src,/sync=Boolean\(place\)&&audioSyncChosen\(\)/);
});
