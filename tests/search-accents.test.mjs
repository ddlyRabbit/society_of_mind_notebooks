// Accents make no difference to a search, in the list of notebooks, inside them and in Find.
import test from 'node:test';
import assert from 'node:assert/strict';
import {fold,matchRow,toSearchRow} from '../web/src/search-index.js';
import {matchesStudy} from '../web/src/study.js';

const row=text=>toSearchRow({scope:'local',docId:'d',pageId:'p',kind:'typed',revision:'1',entries:[{text,rect:{x:.1,y:.1,w:.5,h:.1}}]});

test('a word is found with or without its accents',()=>{
 for(const [text,...asked] of [['A naïve plan','naive','naïve','NAIVE','nai\u0308ve'],['Café in São Paulo','cafe','café','sao paulo','São'],['nai\u0308ve typed apart','naive','naïve'],['Ελλάδα','ελλαδα'],['ёлка','елка'],['Tiếng Việt','tieng viet']])
  for(const q of asked){
   assert.ok(matchRow(row(text),q),text+' by '+q);
   assert.ok(matchesStudy({title:text},q),'the list: '+text+' by '+q);
  }
});
test('vowel signs and voicing marks still count',()=>{
 assert.equal(matchRow(row('कि'),'का'),null);assert.ok(matchRow(row('हिन्दी नोट'),'हिन्दी'));
 assert.equal(matchRow(row('はは'),'ばば'),null);assert.ok(matchRow(row('がっこう'),'がっこう'));
 assert.equal(matchesStudy({title:'ภาษาไทย'},'ภาษีไทย'),false);assert.ok(matchRow(row('한국어 노트'),'한국어'));
 assert.notEqual(fold('ñ'),'m');assert.equal(fold('Straße'),'straße');
});
test('what was found before is still found, and what was not is not',()=>{
 for(const [text,q] of [['Kalman filter','kalman'],['ＡＢＣ wide','abc'],['ﬁnal','final'],['100 km²','km2']])assert.ok(matchRow(row(text),q),text);
 assert.equal(matchRow(row('A naïve plan'),'nave'),null);assert.equal(matchRow(row('Kalman'),'missing'),null);
});
test('Find marks the whole word, wherever the accents are',async()=>{
 const {occurrences}=await import('../web/src/find-bar.js');
 assert.deepEqual(occurrences('My naïve plan','naive'),[[3,8]]);
 assert.deepEqual(occurrences('My nai\u0308ve plan','naive'),[[3,9]]);
 assert.deepEqual(occurrences('My naive plan','naïve'),[[3,8]]);
 assert.deepEqual(occurrences('हिन्दी नोट','नोट'),[[7,10]]);
});
