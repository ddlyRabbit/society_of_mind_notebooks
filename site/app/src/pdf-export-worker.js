import {createPdfExport} from './pdf-export-core.js';
let output=null,prior=Promise.resolve();
self.onmessage=e=>{
 const {id,method,value}=e.data||{};
 prior=prior.then(async()=>{
  try{
   if(method==='init'){if(output)throw Error('PDF export already started');output=await createPdfExport(value);self.postMessage({id,ok:true,result:{geometry:output.geometry,selected:output.selected}});}
   else if(method==='page'){if(!output)throw Error('PDF export not started');await output.addPage(value);self.postMessage({id,ok:true});}
   else if(method==='finish'){if(!output)throw Error('PDF export not started');const result=await output.finish();output=null;self.postMessage({id,ok:true,result},[result.buffer]);}
   else throw Error('Unknown PDF export request');
  }catch(error){self.postMessage({id,ok:false,error:String(error?.message||error)});}
 });
};
