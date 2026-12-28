// The pencil is written twice, for the web apps and for the tablet. The same lines must come out the same.
import {PencilLine,graphiteWidth} from '../../web/src/graphite.js';
import {readFile,writeFile} from 'node:fs/promises';import assert from 'node:assert/strict';
const wave=(y,n,pressure,tilt,x=.1,to=.9)=>Array.from({length:n},(_,i)=>({x:x+(to-x)*i/(n-1),y:y+Math.sin(i/5)*.02,pressure:pressure(i/(n-1)),tilt:tilt(i/(n-1))}));
const lines=[{points:wave(.2,60,()=>.3,()=>10)},{points:wave(.4,90,u=>u,()=>0)},{points:wave(.6,80,()=>.6,u=>Math.round(100*u))},{points:wave(.8,400,()=>.9,()=>95)},{points:[{x:.5,y:.5,pressure:.7,tilt:80}]},{points:wave(.01,30,()=>.8,()=>90,0,1)}].map(l=>({...l,width:.0032,color:'#123456',page:[700,900]}));
function draw({points,width,color,page}){
 const line=new PencilLine({width,color},...page);line.add(points);const [a,b,c,d]=line.box,alpha=[];line.opacity(line.box,(i,v)=>{alpha[i]=v;});
 return {box:[a,b,c-a,d-b],alpha,widths:points.slice(0,5).map(graphiteWidth)};
}
if(process.argv[2]==='generate')await writeFile(process.argv[3],JSON.stringify(lines));
else{
 const native=JSON.parse(await readFile(process.argv[3],'utf8'));let most=0,all=0;assert.equal(native.length,lines.length);
 for(const [i,l] of lines.entries()){
  const want=draw(l),got=native[i];assert.deepEqual(got.box,want.box,'line '+i);assert.equal(got.alpha.length,want.alpha.length);
  for(const [k,v] of want.alpha.entries()){most=Math.max(most,Math.abs(v-got.alpha[k]));all+=v>0;}for(const [k,v] of want.widths.entries())assert.ok(Math.abs(v-got.widths[k])<1e-9);
 }
 assert.ok(most<=1&&all>10000,'at most a rounding apart, not '+most);console.log('The pencil draws the same on the tablet as in the other apps:',all,'pixels, at most',most,'of 255 apart.');
}
