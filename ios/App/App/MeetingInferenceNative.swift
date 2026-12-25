import Foundation
import CryptoKit
import Metal
import Capacitor
import whisper

// This bridge has no recording APIs, arbitrary URL/paths, inference networking,
// or permission requests. Only public pinned model downloads use the network.
private struct MeetingModelPack {
    let id: String, file: String, hash: String, bytes: Int64, name: String, minimumRAM: UInt64
    var url: URL { let revision=id=="native-whisper-turbo-q5_0" ? "fb5ed9369c26eaf08392504d8446da431e0fffb9":"c521a4b02f422512d734391fdf08bb08c0862f68";return URL(string: "https://huggingface.co/ggerganov/whisper.cpp/resolve/"+revision+"/"+file)! }
    static let values = [
        MeetingModelPack(id:"native-whisper-base-q5_1",file:"ggml-base-q5_1.bin",hash:"422f1ae452ade6f30a004d7e5c6a43195e4433bc370bf23fac9cc591f01a8898",bytes:59707625,name:"Whisper Base multilingual q5_1",minimumRAM:3_000_000_000),
        MeetingModelPack(id:"native-whisper-small-q5_1",file:"ggml-small-q5_1.bin",hash:"ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb",bytes:190085487,name:"Whisper Small multilingual q5_1",minimumRAM:4_000_000_000),
        MeetingModelPack(id:"native-whisper-turbo-q5_0",file:"ggml-large-v3-turbo-q5_0.bin",hash:"394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2",bytes:574041195,name:"Whisper Large V3 Turbo multilingual q5_0",minimumRAM:6_000_000_000)
    ]
    static func named(_ id: String?) -> MeetingModelPack? { values.first { $0.id == id && ProcessInfo.processInfo.physicalMemory >= $0.minimumRAM && ($0.id != "native-whisper-turbo-q5_0" || MeetingWhisperEngine.metalCapable) } }
}
private enum LocalInferenceError: Error { case invalid, cancelled, unavailable, integrity, busy, timeout }
private final class InferenceCancellation {
    private let lock=NSLock(); private var stopped=false; private var cancelTask:(()->Void)?
    private let deadline: TimeInterval
    init(seconds:TimeInterval) { deadline=ProcessInfo.processInfo.systemUptime+seconds }
    var cancelled: Bool { lock.lock(); defer{lock.unlock()}; return stopped||ProcessInfo.processInfo.systemUptime>=deadline }
    func onCancel(_ body:@escaping()->Void) { lock.lock(); if stopped {lock.unlock();body();return}; cancelTask=body;lock.unlock() }
    func stop(){lock.lock();stopped=true;let callback=cancelTask;cancelTask=nil;lock.unlock();callback?()}
    func check()throws { if cancelled {throw LocalInferenceError.cancelled} }
}
private struct NativeModelStore {
    private static let fm=FileManager.default
    static func folder()throws->URL {
        var dir=try fm.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true).appendingPathComponent("local-meeting-models-v1",isDirectory:true)
        try fm.createDirectory(at:dir,withIntermediateDirectories:true)
        // Models are public, re-downloadable assets, not user meeting content.
        var values=URLResourceValues();values.isExcludedFromBackup=true;try dir.setResourceValues(values);return dir
    }
    static func path(_ pack:MeetingModelPack)throws->URL { try folder().appendingPathComponent(pack.file) }
    static func verified(_ file:URL,_ pack:MeetingModelPack,_ token:InferenceCancellation)throws->Bool {
        guard let attrs=try? file.resourceValues(forKeys:[.fileSizeKey,.isRegularFileKey,.isSymbolicLinkKey]),attrs.isRegularFile==true,attrs.isSymbolicLink != true,Int64(attrs.fileSize ?? -1)==pack.bytes else {return false}
        let input=try FileHandle(forReadingFrom:file);defer{try? input.close()};var hash=SHA256(),count:Int64=0
        while let data=try input.read(upToCount:1024*1024),!data.isEmpty{try token.check();count+=Int64(data.count);guard count<=pack.bytes else{return false};hash.update(data:data)}
        return count==pack.bytes && hash.finalize().map{String(format:"%02x",$0)}.joined()==pack.hash
    }
}
/// Bounded single file download, with HTTPS publisher CDN allowlist and exact
/// size/hash verification before atomic publication. Never receives audio.
private final class PinnedModelDownload: NSObject, URLSessionDownloadDelegate {
    private let pack:MeetingModelPack, token:InferenceCancellation, progress:(Int64)->Void, complete:(Bool)->Void
    private var session:URLSession?, finished=false
    init(pack:MeetingModelPack,token:InferenceCancellation,progress:@escaping(Int64)->Void,complete:@escaping(Bool)->Void){self.pack=pack;self.token=token;self.progress=progress;self.complete=complete}
    private static func allowed(_ url:URL)->Bool{
        guard url.scheme=="https",url.user==nil,url.password==nil,url.port==nil||url.port==443,let host=url.host?.lowercased() else{return false}
        return host=="huggingface.co"||host.hasSuffix(".huggingface.co")||host.hasSuffix(".hf.co")
    }
    func start(){let config=URLSessionConfiguration.ephemeral;config.httpShouldSetCookies=false;config.httpCookieStorage=nil;config.urlCredentialStorage=nil;config.urlCache=nil;config.timeoutIntervalForRequest=60;config.timeoutIntervalForResource=900
        let queue=OperationQueue();queue.maxConcurrentOperationCount=1
        let s=URLSession(configuration:config,delegate:self,delegateQueue:queue);session=s;let task=s.downloadTask(with:pack.url);token.onCancel{task.cancel()};task.resume()
    }
    private func finish(_ ok:Bool){guard !finished else{return};finished=true;session?.finishTasksAndInvalidate();session=nil;complete(ok)}
    func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,completionHandler:@escaping(URLRequest?)->Void){guard let u=request.url,Self.allowed(u),!token.cancelled else{completionHandler(nil);task.cancel();return};var safe=URLRequest(url:u);safe.httpMethod="GET";safe.httpShouldHandleCookies=false;completionHandler(safe)}
    func urlSession(_ session:URLSession,downloadTask:URLSessionDownloadTask,didWriteData bytesWritten:Int64,totalBytesWritten:Int64,totalBytesExpectedToWrite:Int64){if token.cancelled||totalBytesWritten>pack.bytes||totalBytesExpectedToWrite>pack.bytes{downloadTask.cancel();return};progress(totalBytesWritten)}
    func urlSession(_ session:URLSession,downloadTask:URLSessionDownloadTask,didFinishDownloadingTo location:URL){
        do {try token.check();guard let r=downloadTask.response as? HTTPURLResponse,r.statusCode==200,let u=r.url,Self.allowed(u),try NativeModelStore.verified(location,pack,token) else{throw LocalInferenceError.integrity};let destination=try NativeModelStore.path(pack);try token.check();let temporary=destination.deletingLastPathComponent().appendingPathComponent(UUID().uuidString+".partial");defer{try? FileManager.default.removeItem(at:temporary)};try FileManager.default.moveItem(at:location,to:temporary);try token.check();if FileManager.default.fileExists(atPath:destination.path){_ = try FileManager.default.replaceItemAt(destination,withItemAt:temporary)}else{try FileManager.default.moveItem(at:temporary,to:destination)};let ok=try NativeModelStore.verified(destination,pack,token);if ok{progress(pack.bytes)};finish(ok)
        }catch{finish(false)}
    }
    func urlSession(_ session:URLSession,task:URLSessionTask,didCompleteWithError error:Error?){if error != nil || !finished{finish(false)}}
}
private final class WhisperBackendEvidence {
    private let lock=NSLock();private var selected=false,failed=false
    func observe(_ line:String){lock.lock();defer{lock.unlock()};if line.contains("whisper_backend_init_gpu: using Metal backend"){selected=true};if line.contains("failed to initialize Metal backend")||line.contains("no GPU found"){failed=true}}
    var metalSelected:Bool{lock.lock();defer{lock.unlock()};return selected && !failed}
}
private final class MeetingWhisperEngine {
    private var context:OpaquePointer?, modelID:String?, evidence:WhisperBackendEvidence?
    static var metalCapable:Bool {
        #if targetEnvironment(simulator)
        return false // exact simulator tests are native CPU only, never GPU timing
        #else
        if #available(iOS 16.4,macOS 13.3,*) { return MTLCreateSystemDefaultDevice() != nil };return false
        #endif
    }
    func unload(){if let context{whisper_free(context)};context=nil;modelID=nil;whisper_log_set(nil,nil);evidence=nil}
    deinit{unload()}
    func run(_ pack:MeetingModelPack,pcm:Data,language:String,token:InferenceCancellation)throws->[String:Any]{
        try token.check();guard pcm.count>0,pcm.count%4==0,pcm.count<=15*16000*4 else{throw LocalInferenceError.invalid}
        let samples:[Float]=pcm.withUnsafeBytes {raw in (0..<pcm.count/4).map {i in Float(bitPattern:UInt32(littleEndian:raw.loadUnaligned(fromByteOffset:i*4,as:UInt32.self)))}}
        guard samples.allSatisfy({$0.isFinite && abs($0)<=1.001}) else{throw LocalInferenceError.invalid}
        let duration=Double(samples.count)/16000,peak=samples.reduce(Float(0)){max($0,abs($1))},rms=sqrt(samples.reduce(Double(0)){$0+Double($1)*Double($1)}/Double(samples.count))
        if peak<0.015 || rms<0.002{return ["segments":[],"silence":true,"engine":pack.name,"backend":"native-silence-check","modelId":pack.id]}
        guard language=="auto" else{throw LocalInferenceError.invalid}
        if modelID != pack.id || context==nil{
            unload();let url=try NativeModelStore.path(pack);guard try NativeModelStore.verified(url,pack,token) else{throw LocalInferenceError.integrity};try token.check()
            let proof=WhisperBackendEvidence();evidence=proof;whisper_log_set({_,message,user in guard let message,let user else{return};let state=Unmanaged<WhisperBackendEvidence>.fromOpaque(user).takeUnretainedValue();state.observe(String(cString:message))},Unmanaged.passUnretained(proof).toOpaque())
            var params=whisper_context_default_params();params.use_gpu=Self.metalCapable;params.flash_attn=Self.metalCapable
            guard let created=url.path.withCString({whisper_init_from_file_with_params($0,params)}) else{unload();throw LocalInferenceError.unavailable};context=created;modelID=pack.id
        }
        try token.check();guard let context else{throw LocalInferenceError.unavailable}
        var params=whisper_full_default_params(WHISPER_SAMPLING_GREEDY);params.n_threads=Int32(max(1,min(4,ProcessInfo.processInfo.activeProcessorCount-1)));params.print_progress=false;params.print_realtime=false;params.print_timestamps=false;params.print_special=false;params.no_context=true;params.translate=false;params.detect_language=false;params.no_timestamps=false;params.single_segment=false;params.suppress_nst=true;params.greedy.best_of=1;params.abort_callback={user in guard let user else{return true};return Unmanaged<InferenceCancellation>.fromOpaque(user).takeUnretainedValue().cancelled};params.abort_callback_user_data=Unmanaged.passUnretained(token).toOpaque()
        let result=language.withCString { code in params.language=code;return samples.withUnsafeBufferPointer{whisper_full(context,params,$0.baseAddress,Int32($0.count))} };try token.check();guard result==0 else{unload();throw LocalInferenceError.unavailable}
        var segments=[[String:Any]]();let n=whisper_full_n_segments(context);guard n>=0,n<=512 else{throw LocalInferenceError.invalid}
        for i in 0..<n{guard let raw=whisper_full_get_segment_text(context,i)else{continue};let text=String(cString:raw).trimmingCharacters(in:.whitespacesAndNewlines);guard !text.isEmpty,text.count<=4000 else{continue};let start=max(0,min(duration,Double(whisper_full_get_segment_t0(context,i))/100)),end=max(start,min(duration,Double(whisper_full_get_segment_t1(context,i))/100));segments.append(["text":text,"start":start,"end":end])}
        // Successful inference after the pinned engine selected Metal is
        // evidence of provider selection, not proof every operator ran there.
        let metal=evidence?.metalSelected==true
        return ["segments":segments,"silence":false,"engine":pack.name,"backend":metal ? "native-metal-selected" : "native-cpu","metalBackendSelected":metal,"modelId":pack.id]
    }
}
@objc(MeetingInferenceNative)
public final class MeetingInferenceNative: CAPPlugin, CAPBridgedPlugin {
    public let identifier="MeetingInferenceNative",jsName="MeetingInferenceNative"
    public let pluginMethods:[CAPPluginMethod]=[.init(name:"probe",returnType:CAPPluginReturnPromise),.init(name:"modelStatus",returnType:CAPPluginReturnPromise),.init(name:"installModel",returnType:CAPPluginReturnPromise),.init(name:"transcribePCM",returnType:CAPPluginReturnPromise),.init(name:"summaryStatus",returnType:CAPPluginReturnPromise),.init(name:"selectSummary",returnType:CAPPluginReturnPromise),.init(name:"cancel",returnType:CAPPluginReturnPromise),.init(name:"releaseEngine",returnType:CAPPluginReturnPromise)]
    private let queue=DispatchQueue(label:"som.meeting.inference",qos:.userInitiated),stateLock=NSLock();private var active:[String:InferenceCancellation]=[:];private let engine=MeetingWhisperEngine()
    private func start(_ call:CAPPluginCall,seconds:TimeInterval=180)throws->(String,InferenceCancellation){guard let id=call.getString("requestId"),UUID(uuidString:id) != nil else{throw LocalInferenceError.invalid};stateLock.lock();defer{stateLock.unlock()};guard active.isEmpty else{throw LocalInferenceError.busy};let token=InferenceCancellation(seconds:seconds);active[id]=token;return(id,token)}
    private func complete(_ id:String,_ token:InferenceCancellation){stateLock.lock();if active[id]===token{active.removeValue(forKey:id)};stateLock.unlock();token.stop()}
    private func error(_ call:CAPPluginCall){call.reject("Local inference unavailable or cancelled. Your recording and notes are retained.")}
    @objc public func probe(_ call:CAPPluginCall){call.resolve(["speechAvailable":!MeetingModelPack.values.filter{MeetingModelPack.named($0.id) != nil}.isEmpty,"packs":MeetingModelPack.values.compactMap{MeetingModelPack.named($0.id)?.id},"metalCapable":MeetingWhisperEngine.metalCapable,"runtime":"whisper.cpp 1.7.5"])}
    @objc public func modelStatus(_ call:CAPPluginCall){guard let pack=MeetingModelPack.named(call.getString("pack"))else{error(call);return};do{let(id,token)=try start(call);queue.async{defer{self.complete(id,token)};do{call.resolve(["installed":try NativeModelStore.verified(NativeModelStore.path(pack),pack,token)])}catch{self.error(call)}}}catch{error(call)}}
    @objc public func installModel(_ call:CAPPluginCall){guard call.getBool("consent")==true,let pack=MeetingModelPack.named(call.getString("pack"))else{error(call);return};do{let(id,token)=try start(call,seconds:900);queue.async{do{if try NativeModelStore.verified(NativeModelStore.path(pack),pack,token){self.complete(id,token);call.resolve(["installed":true]);return};try token.check();let download=PinnedModelDownload(pack:pack,token:token,progress:{loaded in self.notifyListeners("modelProgress",data:["requestId":id,"loaded":loaded,"total":pack.bytes])},complete:{ok in let accepted=ok && !token.cancelled;self.complete(id,token);if accepted{call.resolve(["installed":true])}else{self.error(call)}});download.start()}catch{self.complete(id,token);self.error(call)}}}catch{error(call)}}
    @objc public func transcribePCM(_ call:CAPPluginCall){guard let pack=MeetingModelPack.named(call.getString("pack")),let raw=call.getString("pcmBase64"),raw.utf8.count<=1_280_004,let pcm=Data(base64Encoded:raw),let language=call.getString("language") else{error(call);return};do{let(id,token)=try start(call);queue.async{defer{self.complete(id,token)};do{let response=try self.engine.run(pack,pcm:pcm,language:language,token:token);try token.check();call.resolve(response)}catch{self.engine.unload();self.error(call)}}}catch{error(call)}}
    @objc public func cancel(_ call:CAPPluginCall){if let id=call.getString("requestId"){stateLock.lock();let token=active[id];stateLock.unlock();token?.stop()};call.resolve()}
    @objc public func releaseEngine(_ call:CAPPluginCall){queue.async{self.engine.unload();call.resolve()}}
    // Qwen3.5 2B is the sole approved generative option. The Apple system
    // model is deliberately NOT substituted. This version exposes no Qwen
    // runtime until its exact files and local generation path are verified.
    @objc public func summaryStatus(_ call:CAPPluginCall){call.resolve(["available":false,"modelId":"qwen3.5-2b","reason":"The verified Qwen3.5 2B native runtime is not installed or available. Local extractive summaries remain available."])}
    @objc public func selectSummary(_ call:CAPPluginCall){error(call)}
}
