// The web app writes a notebook file, the tablet reads it and writes its own, the web app reads that.
import {readFile,writeFile} from 'node:fs/promises';import assert from 'node:assert/strict';
import {pack,unpack} from '../../web/src/notebook-files.js';import {encodeOps} from '../../web/src/ink.js';import {sha256} from '../../web/src/library.js';
const text=o=>new TextEncoder().encode(JSON.stringify(o)),op={id:'s1',doc:'shared',page:'page-1',time:5,kind:'add',stroke:{id:'s1',tool:'pen',color:'#112233',width:.003,points:Array.from({length:90},(_,i)=>({x:i/128,y:.25,pressure:.5}))}},ink=await encodeOps([op]);
const records=new Map([['m/shared/a.json',text({id:'a',docId:'shared',kind:'create',clock:1,payload:{type:'notebook',title:'Größe ✓ हिंदी',pages:[{id:'page-1',template:'ruled'}]}})],['m/shared/b.json',text({id:'b',docId:'shared',kind:'patch',clock:2,payload:{title:'B'}})],['i/shared/page-1/'+(await sha256(ink)).slice(0,32)+'.bin',ink]]);
if(process.argv[2]==='generate')await writeFile(process.argv[3],await pack(records));
else{const back=await unpack(new Uint8Array(await readFile(process.argv[3])),'shared');assert.deepEqual([...back.keys()].sort(),[...records.keys()].sort());for(const [k,v] of records)assert.deepEqual([...back.get(k)],[...v]);console.log('Web app → tablet → web app notebook file passed.');}
