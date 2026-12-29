// "Paste a link" in the web app: which file it asks for, and what it says when there is none.
import test from 'node:test';import assert from 'node:assert/strict';
import {onRequest,fileOf,checked} from '../functions/api/link.js';import {CLIENT_ID} from '../site-src/community/settings.js';
const PDF=new TextEncoder().encode('%PDF-1.7\n%%EOF'),SITE='https://notebooks.societyofmind.co';let who=0;
async function ask(url,answers){
 const asked=[],id='person'+who++,go=async u=>{const s=String(u);if(s.startsWith('https://oauth2.googleapis.com/'))return new Response(JSON.stringify({aud:CLIENT_ID,expires_in:3000}));if(s.startsWith('https://www.googleapis.com/'))return new Response(JSON.stringify({user:{permissionId:id}}));if(s.startsWith('https://cloudflare-dns.com/'))return new Response(JSON.stringify({Answer:s.includes('type=AAAA')?[]:[{type:1,data:'93.184.216.34'}]}));asked.push(s);const a=answers[s];if(!a)throw Error('not expected: '+s);return a();};
 const r=await onRequest({request:new Request(SITE+'/api/link',{method:'POST',headers:{'content-type':'application/json',origin:SITE},body:JSON.stringify({url,pass:'abcdefgh.12345678'})}),env:{TEST_FETCH:go}});
 return {ok:r.ok,said:r.ok?'':(await r.json()).error,asked};
}
const file=()=>new Response(PDF,{headers:{'content-type':'application/pdf'}}),to=where=>()=>new Response(null,{status:302,headers:{location:where}}),no=status=>()=>new Response('no',{status});
test('a site that refuses, a wrong address, a busy site and a page each get their own words',async()=>{
 const a='https://papers.example.org/a.pdf',said=async answer=>(await ask(a,{[a]:answer})).said;
 assert.match(await said(no(403)),/papers\.example\.org doesn’t let apps fetch this file\. Open the link in your browser and save the PDF, then press Import PDF\./);assert.match(await said(no(404)),/no file at that address/);for(const s of [429,503])assert.match(await said(no(s)),/busy or not working just now/);
 assert.match(await said(()=>new Response('<html>a page</html>',{headers:{'content-type':'text/html'}})),/leads to a web page, not to a PDF/);assert.match(await said(()=>{throw Error('gone');}),/papers\.example\.org didn’t answer/);
});
test('a detour over an old http address is taken the safe way, and never to a private one',async()=>{
 const a='https://a.example.org/x.pdf',b='https://b.example.org/y.pdf';let r=await ask(a,{[a]:to('http://b.example.org/y.pdf'),[b]:file});assert.ok(r.ok);assert.deepEqual(r.asked,[a,b],'http is never asked');
 for(const bad of ['http://localhost/x.pdf','http://10.0.0.1/x.pdf','http://b.example.org:8080/y.pdf','ftp://b.example.org/y.pdf']){r=await ask(a,{[a]:to(bad)});assert.equal(r.ok,false,bad);assert.deepEqual(r.asked,[a]);}
});
test('the address of the page around a PDF leads to the PDF',()=>{
 const f=u=>fileOf(checked(u));assert.equal(f('https://arxiv.org/abs/1706.03762'),'https://arxiv.org/pdf/1706.03762');assert.equal(f('https://github.com/mozilla/pdf.js/blob/master/test/pdfs/basicapi.pdf'),'https://github.com/mozilla/pdf.js/raw/master/test/pdfs/basicapi.pdf');
 assert.equal(f('https://www.dropbox.com/scl/fi/abc/Plan.pdf?rlkey=k&dl=0'),'https://www.dropbox.com/scl/fi/abc/Plan.pdf?rlkey=k&dl=1');assert.equal(f('https://drive.google.com/file/d/1AbCdEfGhIjKlMn/view?usp=sharing'),'https://drive.google.com/uc?export=download&id=1AbCdEfGhIjKlMn');
 assert.equal(f('https://openreview.net/forum?id=YicbFdNTTy'),'https://openreview.net/pdf?id=YicbFdNTTy');for(const same of ['https://example.org/a.pdf?x=1','https://github.com/mozilla/pdf.js/blob/master/README.md'])assert.equal(f(same),same);
});
