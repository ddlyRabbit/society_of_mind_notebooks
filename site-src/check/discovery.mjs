// Run against the static build, before scripts or edge functions change the page.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const root=new URL('../../site/',import.meta.url);
const read=name=>fs.readFileSync(new URL(name,root),'utf8');
const host='https://notebooks.societyofmind.co';
const robots=read('robots.txt'),index=read('llms.txt');
assert.match(robots,/User-agent: \*\s+Allow: \/$/m);
assert(robots.includes('Sitemap: '+host+'/sitemap.xml'));
for(const name of ['404.html','app/index.html'])assert.match(read(name),/<meta name="robots" content="noindex">/);
const urls=[],titles=new Set(),descriptions=new Set();
for(const file of fs.readdirSync(root).filter(f=>f.endsWith('.html')&&f!=='404.html')){
 const html=read(file),url=host+'/'+(file==='index.html'?'':file.slice(0,-5));
 urls.push(url);
 assert.equal(html.match(/<h1\b/g)?.length,1,file);
 assert(!html.includes('noindex'),file);
 assert(html.includes('<link rel="canonical" href="'+url+'">'),file);
 assert(html.includes('<meta property="og:url" content="'+url+'">'),file);
 const graph=JSON.parse(html.match(/<script type="application\/ld\+json">(.+?)<\/script>/)[1])['@graph'];
 const byId=id=>graph.find(node=>node['@id']===id);
 const page=byId(url);
 assert.equal(page.url,url);
 assert.equal(byId(page.isPartOf['@id'])['@type'],'WebSite');
 const product=byId(page.about['@id']);
 assert.equal(product['@type'],'SoftwareApplication');
 assert.equal(byId(product.publisher['@id']).name,'Society of Mind');
 assert(page.name&&!titles.has(page.name),file);
 assert(page.description&&!descriptions.has(page.description),file);
 titles.add(page.name);descriptions.add(page.description);
 assert(index.includes('['+page.name+']('+url+'): '+page.description),file);
 if(page['@type']==='FAQPage'){
  const main=html.split('<main')[1].split('</main>')[0].replace(/<[^>]+>/g,'').replace(/\s+/g,' ');
  for(const q of page.mainEntity)assert(main.includes(q.name+q.acceptedAnswer.text),q.name);
 }
}
const sitemap=[...read('sitemap.xml').matchAll(/<loc>(.*?)<\/loc>/g)].map(m=>m[1]);
const links=[...index.matchAll(/\]\((https?:\/\/[^)]+)\)/g)].map(m=>m[1]).filter(u=>u.startsWith(host+'/'));
assert.deepEqual(sitemap.sort(),urls.sort());
assert.deepEqual(links.sort(),urls);
console.log('Verified discovery metadata and both indexes for '+urls.length+' public pages.');
