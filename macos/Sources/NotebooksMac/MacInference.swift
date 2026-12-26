import Foundation
final class MacInference {
 static let methods=["probe","modelStatus","installModel","transcribePCM","probeLanguagePCM","cancel","releaseEngine","summaryCapability","summaryStatus","installSummary","selectSummary","releaseSummary","diarizationCapability","diarizationStatus","installDiarization","startDiarization","stepDiarization","releaseDiarization"]
 private let queue=DispatchQueue(label:"som.mac.inference"),lock=NSLock(),engine=MeetingWhisperEngine()
 private var active:[String:InferenceCancellation]=[:];private let qwen=MeetingQwenEngine();private let diarization=MeetingDiarizationEngine()
 var emit:((String,[String:Any])->Void)?
 private func start(_ a:[String:Any],_ seconds:TimeInterval)throws->(String,InferenceCancellation){guard let id=a["requestId"] as? String,UUID(uuidString:id) != nil else{throw LocalInferenceError.invalid};lock.lock();defer{lock.unlock()};guard active.isEmpty else{throw LocalInferenceError.busy};let t=InferenceCancellation(seconds:seconds);active[id]=t;return(id,t)}
 private func done(_ id:String,_ t:InferenceCancellation){lock.lock();if active[id]===t{active.removeValue(forKey:id)};lock.unlock();t.stop()}
 func call(_ method:String,_ a:[String:Any],_ reply:@escaping Reply){
  if method=="probe"{reply(["speechAvailable":MeetingModelPack.values.contains{MeetingModelPack.named($0.id) != nil},"packs":MeetingModelPack.values.compactMap{MeetingModelPack.named($0.id)?.id},"metalCapable":MeetingWhisperEngine.metalCapable,"runtime":MeetingModelPack.runtime,"runtimeCandidate":MeetingModelPack.selectedAvailable,"runtimeBuildVerified":MeetingModelPack.selectedAvailable,"vadVerified":false,"vadVersion":"6.2.0","vadModelSHA256":MeetingModelPack.vad.hash],nil);return}
  if method=="diarizationCapability"{reply(MeetingDiarizationEngine.capability,nil);return}
  if method=="releaseDiarization"{queue.async{self.diarization.unload();reply([:],nil)};return}
  if ["diarizationStatus","installDiarization","startDiarization","stepDiarization"].contains(method){
   let failure={reply(nil,"Verified local speaker helper unavailable or cancelled. Notes retained.")}
   do{
    if method=="installDiarization"{guard a["consent"] as? Bool==true,MeetingDiarizationEngine.buildVerified else{throw LocalInferenceError.invalid}}
    let(id,t)=try start(a,method=="installDiarization" ? 1200:180)
    queue.async{do{
      if method=="diarizationStatus"{let out=try self.diarization.status(t);self.done(id,t);reply(out,nil);return}
      if method=="startDiarization"{self.engine.unload();self.qwen.unload();let out=try self.diarization.start(t);self.done(id,t);reply(out,nil);return}
      if method=="stepDiarization"{guard let f=a["features"] as? String,let c=a["cached"] as? String,let frames=a["frames"] as? Int,let attention=a["attention"] as? [Int],attention.count<=684 else{throw LocalInferenceError.invalid};let out=try self.diarization.step(f,c,frames,attention.map{Int64($0)},t);self.done(id,t);reply(out,nil);return}
      self.engine.unload();self.qwen.unload();self.diarization.unload();self.diarization.install(t,queue:self.queue,progress:{loaded in self.emit?("modelProgress",["requestId":id,"loaded":loaded,"total":MeetingDiarizationEngine.bytes])},complete:{ok in let accepted=ok && !t.cancelled;self.done(id,t);if accepted{reply(["modelId":MeetingDiarizationEngine.id,"bytes":MeetingDiarizationEngine.bytes,"installed":true,"verified":true,"runtimeVerified":true],nil)}else{failure()}})
    }catch{self.diarization.unload();self.done(id,t);failure()}}
   }catch{failure()};return
  }
  if method=="summaryCapability"{reply(["available":MeetingQwenEngine.available,"compiled":true,"runtimeCandidate":MeetingQwenEngine.runtimeCandidate,"runtimeBuildVerified":MeetingQwenEngine.runtimeBuildVerified,"modelId":"qwen3.5-2b","bytes":MeetingQwenEngine.pack.bytes,"runtime":MeetingQwenEngine.runtime,"metalCapable":MeetingQwenEngine.metalCapable],nil);return}
  if method=="releaseSummary"{queue.async{self.qwen.unload();reply([:],nil)};return}
  if ["summaryStatus","installSummary","selectSummary"].contains(method){
   let failure={reply(nil,"Verified local Qwen summary unavailable or cancelled. Notes retained.")}
   do{
    if method=="installSummary"{guard a["consent"] as? Bool==true,MeetingQwenEngine.available else{throw LocalInferenceError.invalid}}
    let(id,t)=try start(a,method=="installSummary" ? 3600:180),pack=MeetingQwenEngine.pack
    queue.async{do{
     self.engine.unload()
     if method=="summaryStatus"{let out=try self.qwen.status(t);self.done(id,t);reply(out,nil);return}
     if method=="selectSummary"{guard let raw=a["evidenceJSON"] as? String else{throw LocalInferenceError.invalid};let out=try self.qwen.select(raw,t);self.done(id,t);reply(out,nil);return}
     func verify(){self.queue.async{defer{self.done(id,t)};do{reply(try self.qwen.verifyFixture(t),nil)}catch{failure()}}}
     if try NativeModelStore.verified(NativeModelStore.path(pack),pack,t){verify();return}
     let download=PinnedModelDownload(pack:pack,token:t,progress:{loaded in self.emit?("modelProgress",["requestId":id,"loaded":loaded,"total":pack.bytes])},complete:{ok in if ok && !t.cancelled{verify()}else{self.done(id,t);failure()}});download.start()
    }catch{self.done(id,t);failure()}}
   }catch{failure()};return
  }
  if method=="cancel"{lock.lock();let t=active[a["requestId"] as? String ?? ""];lock.unlock();t?.stop();reply([:],nil);return}
  if method=="releaseEngine"{queue.async{self.engine.unload();reply([:],nil)};return}
  let failure={reply(nil,"Local inference unavailable or cancelled. Notes and recordings are retained.")}
  do{guard ["modelStatus","installModel","transcribePCM","probeLanguagePCM"].contains(method),let pack=MeetingModelPack.named(a["pack"] as? String),method != "installModel" || a["consent"] as? Bool==true else{throw LocalInferenceError.invalid}
   let(id,t)=try start(a,method=="installModel" ? 900:180)
   queue.async{do{
    if method=="probeLanguagePCM"{guard pack.id==MeetingModelPack.selected.id,let raw=a["pcmBase64"] as? String,raw.utf8.count<=682668,let pcm=Data(base64Encoded:raw),try MeetingSpeechAssets.admitted(pack) else{throw LocalInferenceError.invalid};self.qwen.unload();let out=try self.engine.languageProbe(pack,pcm:pcm,token:t);try t.check();self.done(id,t);reply(out,nil);return}
    if method=="transcribePCM"{guard let raw=a["pcmBase64"] as? String,raw.utf8.count<=2560004,let pcm=Data(base64Encoded:raw),let language=a["language"] as? String else{throw LocalInferenceError.invalid};self.qwen.unload();if pack.id==MeetingModelPack.selected.id{guard try MeetingSpeechAssets.admitted(pack) else{throw LocalInferenceError.integrity}};let out=try self.engine.run(pack,pcm:pcm,language:language,token:t);try t.check();self.done(id,t);reply(out,nil);return}
    if method=="modelStatus"{let exists=try MeetingSpeechAssets.ready(pack,t);self.done(id,t);reply(["installed":exists,"verified":exists,"vadVerified":exists && pack.id==MeetingModelPack.selected.id],nil);return}
    self.engine.unload();self.qwen.unload();MeetingSpeechAssets.install(pack,t,queue:self.queue,progress:{loaded in self.emit?("modelProgress",["requestId":id,"loaded":loaded,"total":pack.totalBytes])},complete:{ok in let accepted=ok && !t.cancelled;self.done(id,t);if accepted{reply(["installed":true,"verified":true,"vadVerified":pack.id==MeetingModelPack.selected.id],nil)}else{failure()}})

   }catch{self.engine.unload();self.done(id,t);failure()}}
  }catch{failure()}
 }
}
