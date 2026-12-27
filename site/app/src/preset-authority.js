// Check the live source even for geometric presets without an image. A preset
// picked before relock/account switch may not be used after it.
export async function readReusablePreset({source,library,sync,guard,isVisible=()=>true}){
 if(!source)return null;
 if(!isVisible(source.docId))throw Error('Paper template source unavailable');
 const initial=await library.get(source.docId);
 if(!initial||initial.deleted||initial.trashed)throw Error('Paper template source unavailable');
 const authorize=await guard(initial);
 const inspect=async()=>{
  await authorize();
  if(!isVisible(source.docId))throw Error('Paper template source unavailable');
  const live=await library.get(source.docId),page=live?.pages?.find(p=>p.id===source.pageId);
  if(!live||live.deleted||live.trashed||!page||JSON.stringify(page.paper)!==JSON.stringify(source.paper))throw Error('Paper template changed. Choose it again.');
  await authorize();return live;
 };
 const doc=await inspect(),backgroundId=source.paper?.backgroundId;
 if(!backgroundId)return {authorize:inspect,asset:null};
 const object=(doc.objects||[]).find(o=>o.id===backgroundId&&o.pageId===source.pageId&&o.paperBackground);
 if(!object)throw Error('Template image changed. Choose it again.');
 const bytes=await sync.ensureAsset(doc.id,object);const latest=await inspect();
 if(!latest.objects.some(o=>o.id===object.id&&o.assetHash===object.assetHash&&o.paperBackground))throw Error('Template image changed. Choose it again.');
 return {authorize:inspect,asset:{object,bytes}};
}
