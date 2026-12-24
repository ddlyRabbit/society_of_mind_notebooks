// CTC collapse: confidence belongs to a token run, not its uncertain first
// transition frame. Keep the most decisive posterior and runner-up margin
// observed within each nonblank identical-token run. Still require all three
// independent raster readings to agree at strict heuristic thresholds.
export function decode(lg,ln,dictionary){
 const dims=lg.dims,data=lg.data;const [N,steps,classes]=dims;const limit=Number(ln.data[0]);
 if(N!==1||classes!==dictionary.length+2||!Number.isSafeInteger(limit)||limit>steps||limit<1||data.length!==N*steps*classes)throw Error("Unexpected model shape "+dims);
 let text="",previous=-1,count=0,sum=0,min=1,margin=1,bestP=0,bestM=0;
 const empty={text:"",confidence:0,min:0,margin:0};
 function finish(){if(previous>1){text+=dictionary[previous-2];sum+=bestP;min=Math.min(min,bestP);margin=Math.min(margin,bestM);count++;}bestP=0;bestM=0;}
 for(let t=0;t<limit;t++){
  let max=-Infinity,second=-Infinity,id=0;
  for(let j=0;j<classes;j++){const v=data[t*classes+j];if(!Number.isFinite(v))return empty;if(v>max){second=max;max=v;id=j;}else if(v>second)second=v;}
  if(!Number.isFinite(max)||id===1)return empty;
  if(id!==previous){finish();previous=id;}
  if(id>1){let z=0;for(let j=0;j<classes;j++)z+=Math.exp(data[t*classes+j]-max);
   const p=1/z,m=p-Math.exp(second-max)/z;
   if(p>bestP){bestP=p;bestM=m;}}
 }finish();
 return {text:text.trim(),confidence:count?sum/count:0,min:count?min:0,margin:count?margin:0};
}
