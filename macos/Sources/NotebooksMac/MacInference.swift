import Foundation
final class MacInference {
 static let methods=["probe","modelStatus","installModel","transcribePCM","cancel","releaseEngine","summaryStatus","selectSummary"]
 private let queue=DispatchQueue(label:"som.mac.inference"),lock=NSLock(),engine=MeetingWhisperEngine()
 private var active:[String:InferenceCancellation]=[:]
 var emit:((String,[String:Any])->Void)?
 private func start(_ a:[String:Any],_ seconds:TimeInterval)throws->(String,InferenceCancellation){guard let id=a["requestId"] as? String,UUID(uuidString:id) != nil else{throw LocalInferenceError.invalid};lock.lock();defer{lock.unlock()};guard active.isEmpty else{throw LocalInferenceError.busy};let t=InferenceCancellation(seconds:seconds);active[id]=t;return(id,t)}
 private func done(_ id:String,_ t:InferenceCancellation){lock.lock();if active[id]===t{active.removeValue(forKey:id)};lock.unlock();t.stop()}
 func call(_ method:String,_ a:[String:Any],_ reply:@escaping Reply){
  if method=="probe"{reply(["speechAvailable":MeetingModelPack.values.contains{MeetingModelPack.named($0.id) != nil},"packs":MeetingModelPack.values.compactMap{MeetingModelPack.named($0.id)?.id},"metalCapable":MeetingWhisperEngine.metalCapable,"runtime":"whisper.cpp 1.7.5"],nil);return}
  if method=="summaryStatus"{reply(["available":false,"modelId":"qwen3.5-2b","reason":"Verified local generative runtime unavailable; extractive summary remains available."],nil);return}
  if method=="cancel"{lock.lock();let t=active[a["requestId"] as? String ?? ""];lock.unlock();t?.stop();reply([:],nil);return}
  if method=="releaseEngine"{queue.async{self.engine.unload();reply([:],nil)};return}
  let failure={reply(nil,"Local inference unavailable or cancelled. Notes and recordings are retained.")}
  do{guard ["modelStatus","installModel","transcribePCM"].contains(method),let pack=MeetingModelPack.named(a["pack"] as? String),method != "installModel" || a["consent"] as? Bool==true else{throw LocalInferenceError.invalid}
   let(id,t)=try start(a,method=="installModel" ? 900:180)
   queue.async{do{
    if method=="transcribePCM"{guard let raw=a["pcmBase64"] as? String,raw.utf8.count<=1280004,let pcm=Data(base64Encoded:raw),let language=a["language"] as? String else{throw LocalInferenceError.invalid};let out=try self.engine.run(pack,pcm:pcm,language:language,token:t);try t.check();self.done(id,t);reply(out,nil);return}
    let exists=try NativeModelStore.verified(NativeModelStore.path(pack),pack,t);if exists||method=="modelStatus"{self.done(id,t);reply(["installed":exists],nil);return}
    let download=PinnedModelDownload(pack:pack,token:t,progress:{loaded in self.emit?("modelProgress",["requestId":id,"loaded":loaded,"total":pack.bytes])},complete:{ok in let accepted=ok && !t.cancelled;self.done(id,t);if accepted{reply(["installed":true],nil)}else{failure()}});download.start()
   }catch{self.engine.unload();self.done(id,t);failure()}}
  }catch{failure()}
 }
}
