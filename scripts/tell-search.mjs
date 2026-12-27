// Tells Bing, Yandex, Seznam and Naver which public pages changed (indexnow.org). Google reads the site map by itself.
// Run after a release of the website: node scripts/tell-search.mjs [days]. Sends only the addresses in the public site map.
import fs from 'node:fs';
const HOST='https://notebooks.societyofmind.co',key=fs.readFileSync(new URL('../site-src/indexnow.txt',import.meta.url),'utf8').trim(),days=Number(process.argv[2]||2);
if((await(await fetch(`${HOST}/${key}.txt`)).text()).trim()!==key)throw Error('The key is not on the public site yet');
const map=await(await fetch(HOST+'/sitemap.xml')).text(),since=new Date(Date.now()-days*864e5).toISOString().slice(0,10);
const urlList=[...map.matchAll(/<loc>([^<]+)<\/loc><lastmod>([^<]+)</g)].filter(m=>m[2]>=since).map(m=>m[1]);
if(!urlList.length){console.log('nothing changed');process.exit();}
const r=await fetch('https://api.indexnow.org/indexnow',{method:'POST',headers:{'content-type':'application/json; charset=utf-8'},body:JSON.stringify({host:new URL(HOST).host,key,keyLocation:`${HOST}/${key}.txt`,urlList})});
console.log(r.status,urlList.length+' pages',await r.text());
