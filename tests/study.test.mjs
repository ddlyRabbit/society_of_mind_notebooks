import test from 'node:test';
import assert from 'node:assert/strict';
import 'fake-indexeddb/auto';
import {Library,uuid,reduceEvents} from '../web/src/library.js';
import {sourceUrl,parseTimestamp,timestampLabel,cleanReference,referenceUrl,cleanOrganization,matchesStudy,sortStudy,sharedText} from '../web/src/study.js';

test('study links reject unsafe URLs without fetching or interpreting content',()=>{
 for(const url of ['javascript:alert(1)','data:text/html,hello','file:///secret','https://user:pass@example.org','http://example.org','https://example.org/'+ 'a'.repeat(4096)])assert.throws(()=>sourceUrl(url));
 assert.equal(sourceUrl('https://example.org/paper#page=2'),'https://example.org/paper#page=2');
 const ref=cleanReference({id:uuid(),kind:'quote',excerpt:'<script>alert(1)</script>'});assert.equal(ref.excerpt,'<script>alert(1)</script>');
 assert.throws(()=>cleanReference({id:uuid(),kind:'quote'}));
});
test('video timestamps and PDF page anchors are correct, existing query preserved',()=>{
 for(const [value,seconds,label] of [['17',17,'0:17'],['1:05',65,'1:05'],['2:04:03',7443,'2:04:03'],[0,0,'0:00']]){
  assert.equal(parseTimestamp(value),seconds);assert.equal(timestampLabel(seconds),label);
 }
 for(const value of ['-1','1:99','2:80:01','1::2','abc',1.25])assert.throws(()=>parseTimestamp(value));
 const yt=cleanReference({id:uuid(),kind:'video',url:'https://www.youtube.com/watch?v=xyz&list=abc&t=3',timestamp:'1:05'});
 const yu=new URL(referenceUrl(yt));assert.equal(yu.searchParams.get('t'),'65s');assert.equal(yu.searchParams.get('list'),'abc');assert.equal(yu.searchParams.get('v'),'xyz');
 assert.equal(referenceUrl(cleanReference({id:uuid(),kind:'video',url:'https://vimeo.com/123',timestamp:20})),'https://vimeo.com/123#t=20s');
 assert.equal(referenceUrl(cleanReference({id:uuid(),kind:'video',url:'https://youtube.com.attacker.org/watch?v=x',timestamp:20})),'https://youtube.com.attacker.org/watch?v=x');
 assert.equal(referenceUrl(cleanReference({id:uuid(),kind:'pdf',url:'https://example.org/p.pdf#zoom=100',pdfPage:9})),'https://example.org/p.pdf#zoom=100&page=9');
 assert.throws(()=>cleanReference({id:uuid(),kind:'pdf',url:'https://example.org/p.pdf',pdfPage:-1}));
});
test('share text extracts a single safe HTTPS reference and retains the excerpt',()=>{
 const r=sharedText('A helpful lecture\nhttps://youtu.be/foo');
 assert.equal(r.kind,'video');assert.equal(r.url,'https://youtu.be/foo');assert.equal(r.excerpt,'A helpful lecture');
 assert.equal(sharedText('A plain passage').kind,'quote');assert.equal(sharedText('javascript:alert(1)').kind,'quote');
 assert.equal(sharedText('Paper: https://example.org/p.pdf').kind,'pdf');
});
test('references, organization and tombstones persist and merge between independent stores',async()=>{
 const a=new Library({name:'study-a-'+uuid()}),b=new Library({name:'study-b-'+uuid()});
 let doc=await a.createNotebook('Signals','ruled');const id=doc.id,pageId=doc.pages[0].id;
 const ref=cleanReference({id:uuid(),kind:'video',pageId,url:'https://youtu.be/abc',title:'Control theory',timestamp:'12:30',excerpt:'A useful explanation'});
 const second=cleanReference({id:uuid(),kind:'quote',title:'Lecture notes',excerpt:'Kalman filtering by hand'});
 await a.addStudyReference(id,ref);await a.addStudyReference(id,second);
 await a.organizeStudy(id,{folder:'Engineering',tags:['robotics','Dynamics','ROBOTICS'],pinned:true});
 await b.mergeEvents(await a.events(id));doc=await b.get(id);
 assert.equal(doc.study.references.length,2);assert.equal(doc.study.references[0].pageId,pageId);
 assert.equal(doc.study.folder,'Engineering');assert.deepEqual(doc.study.tags,['ROBOTICS','Dynamics']);assert.equal(doc.study.pinned,true);
 assert.equal(matchesStudy(doc,'Kalman engineering'),true);assert.equal(matchesStudy(doc,'missing'),false);
 await a.removeStudyReference(id,ref.id);
 await b.addStudyReference(id,cleanReference({id:uuid(),kind:'web',url:'https://example.org/lab'}));
 await a.mergeEvents(await b.events(id));await b.mergeEvents(await a.events(id));doc=await b.get(id);
 assert.equal(doc.study.references.length,2);assert.ok(!doc.study.references.some(x=>x.id===ref.id));
 assert.deepEqual((await a.get(id)).study,(await b.get(id)).study);
 assert.deepEqual(reduceEvents((await b.events(id)).reverse()).study,doc.study);
 assert.equal(sortStudy(doc,{id:'other',updatedAt:Date.now()+999999}),-1);
 await assert.rejects(a.addStudyReference(id,{id:uuid(),kind:'quote',excerpt:'orphan',pageId:'missing'}));
});
test('organization begrudges untrusted malformed metadata and bounds tags',()=>{
 const result=cleanOrganization({folder:'x'.repeat(1000),tags:Array.from({length:100},(_,i)=>'tag '+i),pinned:'yes'});
 assert.equal(result.folder.length,80);assert.equal(result.tags.length,20);assert.equal(result.pinned,false);
});

test('study metadata and original PDF source sync through actual SyncEngine, isolated by account',async()=>{
 const {SyncEngine}=await import('../web/src/sync.js'),{sha256}=await import('../web/src/library.js');let accountId='study-person-a';
 const buckets=new Map(),bucket=()=>{if(!buckets.has(accountId))buckets.set(accountId,new Map());return buckets.get(accountId);};
 const check=o=>assert.equal(o.accountId,accountId);
 const adapter={listConnections:async()=>[{provider:'google',accountId}],
   listPrivate:async(p,prefix,o)=>{check(o);return [...bucket()].filter(([path])=>path.startsWith(prefix)).map(([path,v])=>({path,hash:v.hash,size:v.bytes.length}));},
   readPrivate:async(p,path,o)=>{check(o);return bucket().get(path)?.bytes;},
   uploadPrivate:async(p,path,bytes,o)=>{check(o);const hash=await sha256(bytes);if(bucket().has(path))assert.equal(bucket().get(path).hash,hash);bucket().set(path,{bytes,hash});return {path,hash};}
 };
 const emptyInk={pendingPages:async()=>[],mergeRemote:async()=>{}};
 const a=new Library({name:'study-cloud-a-'+uuid()}),b=new Library({name:'study-cloud-b-'+uuid()});
 const sa=new SyncEngine(a,emptyInk,{cloudAdapter:adapter}),sb=new SyncEngine(b,emptyInk,{cloudAdapter:adapter});
 const doc=await a.importPdf('Study PDF',new TextEncoder().encode('%PDF-1.4\n%%EOF'),{webUrl:'https://example.org/study.pdf'});
 await a.update(doc.id,{pages:[{id:'pdf-1'}]});
 await sa.bindDoc(doc.id,'google');
 const ref=cleanReference({id:uuid(),pageId:'pdf-1',kind:'web',url:'https://example.org/article',excerpt:'Private quote'});
 await a.addStudyReference(doc.id,ref);await a.organizeStudy(doc.id,{folder:'Math',tags:['Research'],pinned:true});
 await sa.sync('google');await sb.sync('google');
 assert.equal((await b.get(doc.id)).source.webUrl,'https://example.org/study.pdf');
 assert.deepEqual((await a.get(doc.id)).study,(await b.get(doc.id)).study);
 await b.removeStudyReference(doc.id,ref.id);await sb.sync('google');await sa.sync('google');
 assert.deepEqual((await a.get(doc.id)).study.references,[]);
 accountId='study-person-b';await sa.sync('google');assert.equal(bucket().size,0);
});

test('native study contract advertises bounded Android share intake and external browser open on both OSes',async()=>{
 const {readFileSync}=await import('node:fs');const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
 const android=read('android/app/src/main/java/co/societyofmind/notebooks/WorkspaceNative.java');
 const ios=read('ios/App/App/WorkspaceNative.swift');
 const manifest=read('android/app/src/main/AndroidManifest.xml');
 assert.match(manifest,/android.intent.action.SEND/);assert.match(manifest,/android:mimeType="application\/pdf"/);assert.match(manifest,/android:mimeType="image\/\*"/);
 assert.match(android,/@PluginMethod public void takeIncomingShare\(/);assert.match(android,/FLAG_GRANT_READ_URI_PERMISSION/);
 assert.match(android,/copyBounded\(in,out,limit\)/);assert.match(android,/20L\*1024\*1024/);
 assert.match(android,/@PluginMethod public void openExternalLink\(/);
 assert.match(ios,/name: "openExternalLink"/);assert.match(ios,/UIApplication.shared.open\(url/);
});
