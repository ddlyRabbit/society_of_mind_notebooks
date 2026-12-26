import Foundation
import AVFoundation
import UIKit
import Capacitor

/// Private, explicitly initiated microphone capture on the native app.
/// AVAudioSession background audio continues only while the user is recording.
/// Each finalized file is independently playable, with gaps shown in the timeline.
@objc(MeetingNative)
public final class MeetingNative: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MeetingNative"
    public let jsName = "MeetingNative"
    public let pluginMethods: [CAPPluginMethod] = [
        .init(name:"probe",returnType:CAPPluginReturnPromise),.init(name:"start",returnType:CAPPluginReturnPromise),
        .init(name:"invalidate",returnType:CAPPluginReturnPromise),.init(name:"pause",returnType:CAPPluginReturnPromise),.init(name:"resume",returnType:CAPPluginReturnPromise),
        .init(name:"stop",returnType:CAPPluginReturnPromise),.init(name:"status",returnType:CAPPluginReturnPromise),
        .init(name:"readChunk",returnType:CAPPluginReturnPromise),.init(name:"purge",returnType:CAPPluginReturnPromise),.init(name:"setFloatingTimer",returnType:CAPPluginReturnPromise),.init(name:"onlineCapability",returnType:CAPPluginReturnPromise),.init(name:"selectOnlineSource",returnType:CAPPluginReturnPromise)
    ]
    private let engine = MeetingRecorder.shared
    private var startEpoch=0
    @MainActor private var activity:MeetingLiveSurface{MeetingLiveSurface.shared}
    private func identity(_ call: CAPPluginCall) throws -> (String,String) {
        guard let scope=call.getString("scope"),let id=call.getString("id"),MeetingRecorder.valid(scope,id) else { throw MeetingRecorder.failure("Invalid private recording identity") }
        return (scope,id)
    }
    public override func load(){DispatchQueue.main.async{self.activity.clearStale()}}
    @objc public func probe(_ call:CAPPluginCall){DispatchQueue.main.async{call.resolve(["available":true,"background":true,"persistentTimer":self.activity.available ? "system-live-activity":"unavailable"])}}
    @objc public func setFloatingTimer(_ call:CAPPluginCall){DispatchQueue.main.async{guard let enabled=call.getBool("enabled") else{call.reject("Invalid timer preference");return};self.activity.setEnabled(enabled);call.resolve()}}
    @objc public func onlineCapability(_ call:CAPPluginCall){call.resolve(["supported":false,"reason":"iPhone and iPad cannot universally capture private third-party meeting app audio. Import permitted audio or use the microphone where allowed."])}
    @objc public func selectOnlineSource(_ call:CAPPluginCall){call.reject("Digital third-party meeting audio is not available on this platform")}
    @objc public func start(_ call:CAPPluginCall) {
        DispatchQueue.main.async {
            do {
                let (scope,id)=try self.identity(call)
                guard (call.getString("mode") ?? "in-person")=="in-person",call.getBool("consent")==true, UIApplication.shared.applicationState == .active else {throw MeetingRecorder.failure("Start recording from the visible consent screen")}
                guard !self.engine.busy else {throw MeetingRecorder.failure("Another meeting recording is active")}
                self.engine.busy=true;self.startEpoch += 1;let epoch=self.startEpoch
                AVAudioSession.sharedInstance().requestRecordPermission { allowed in
                    DispatchQueue.main.async {
                        do {
                            guard self.startEpoch == epoch else { call.reject("Private recording authorization changed");return };guard allowed, UIApplication.shared.applicationState == .active else {throw MeetingRecorder.failure("Microphone permission denied or app no longer visible")}
                            try self.engine.start(scope:scope,id:id)
                            self.activity.bind{[weak self] in guard let self else{return nil};return try? self.engine.status(scope:scope,id:id)}
                            call.resolve(["state":"recording"])
                        } catch { self.engine.failedStart(); call.reject(error.localizedDescription) }
                    }
                }
            } catch { call.reject(error.localizedDescription) }
        }
    }
    @MainActor private func command(_ call:CAPPluginCall,_ action:(String,String)throws->Void){
        do{let (scope,id)=try identity(call);try action(scope,id);self.activity.refresh();call.resolve()}catch{call.reject(error.localizedDescription)}
    }
    @objc public func invalidate(_ call:CAPPluginCall){DispatchQueue.main.async{self.startEpoch += 1;self.activity.end();self.engine.invalidate();call.resolve()}}
    @objc public func pause(_ call:CAPPluginCall){DispatchQueue.main.async{self.command(call,self.engine.pause)}}
    @objc public func resume(_ call:CAPPluginCall){DispatchQueue.main.async{self.command(call,self.engine.resume)}}
    @objc public func stop(_ call:CAPPluginCall){DispatchQueue.main.async{self.command(call,self.engine.stop)}}
    @objc public func status(_ call:CAPPluginCall){DispatchQueue.main.async{do{let(s,i)=try self.identity(call);var m=try self.engine.status(scope:s,id:i);m["persistentTimerActive"]=self.activity.active;call.resolve(m)}catch{call.reject("Private recording journal unavailable")}}}
    @objc public func readChunk(_ call:CAPPluginCall){DispatchQueue.main.async{
        do{let(s,i)=try self.identity(call);guard let index=call.getInt("index") else{throw MeetingRecorder.failure("Invalid audio chunk")};let bytes=try self.engine.chunk(scope:s,id:i,index:index);call.resolve(["base64":bytes.base64EncodedString()])}
        catch{call.reject("Private audio chunk unavailable")}
    }}
    @objc public func purge(_ call:CAPPluginCall){DispatchQueue.main.async{do{let(s,i)=try self.identity(call);guard call.getBool("confirmed")==true else{throw MeetingRecorder.failure("Confirm permanent audio removal")};try self.engine.purge(scope:s,id:i);call.resolve()}catch{call.reject("Local audio deletion incomplete; retry")}}}
}

private final class MeetingRecorder: NSObject, AVAudioRecorderDelegate {
    static let shared=MeetingRecorder()
    static let limit=8*60*60*1000, maxChunk=2*1024*1024
    static func failure(_ message:String)->NSError{NSError(domain:"SoM.Meeting",code:1,userInfo:[NSLocalizedDescriptionKey:message])}
    static func valid(_ scope:String,_ id:String)->Bool{
        scope.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil &&
        id.range(of:"^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$",options:.regularExpression) != nil
    }
    var busy=false
    private var liveScope:String?,liveId:String?,dir:URL?,recorder:AVAudioRecorder?,timer:DispatchSourceTimer?
    private var state:[String:Any]=[:],base:TimeInterval=0,chunkStart=0,closing=false
    private let fm=FileManager.default
    private override init(){
        super.init()
        NotificationCenter.default.addObserver(self,selector:#selector(interruption(_:)),name:AVAudioSession.interruptionNotification,object:nil)
        NotificationCenter.default.addObserver(self,selector:#selector(routeChange(_:)),name:AVAudioSession.routeChangeNotification,object:nil)
        NotificationCenter.default.addObserver(self,selector:#selector(reset(_:)),name:AVAudioSession.mediaServicesWereResetNotification,object:nil)
    }
    private func directory(_ scope:String,_ id:String)throws->URL{
        guard Self.valid(scope,id) else{throw Self.failure("Invalid audio path")}
        let root=try fm.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true).appendingPathComponent("meeting-audio-v1",isDirectory:true)
        let result=root.appendingPathComponent(scope,isDirectory:true).appendingPathComponent(id,isDirectory:true)
        guard result.standardizedFileURL.path.hasPrefix(root.standardizedFileURL.path+"/") else{throw Self.failure("Invalid audio path")};return result
    }
    private func journal(_ dir:URL)->URL{dir.appendingPathComponent("journal.json")}
    private func save(_ data:[String:Any],_ dir:URL)throws{
        let bytes=try JSONSerialization.data(withJSONObject:data,options:[.sortedKeys])
        try bytes.write(to:journal(dir),options:[.atomic,.completeFileProtectionUntilFirstUserAuthentication])
    }
    private func load(_ dir:URL)throws->[String:Any]{
        let data=try Data(contentsOf:journal(dir));guard data.count<1024*1024,let j=try JSONSerialization.jsonObject(with:data) as? [String:Any] else{throw Self.failure("Invalid recording journal")};return j
    }
    private func timeline()->Int{max(0,min(Self.limit,Int((ProcessInfo.processInfo.systemUptime-base)*1000)))}
    private func ensure(_ s:String,_ i:String)throws{guard liveScope==s,liveId==i,dir != nil else {throw Self.failure("Recording is not active")}}
    func start(scope:String,id:String)throws{
        guard liveId==nil else{throw Self.failure("Another recording is active")}
        let folder=try directory(scope,id);guard !fm.fileExists(atPath:journal(folder).path) else{throw Self.failure("Recording already exists")}
        try fm.createDirectory(at:folder,withIntermediateDirectories:true,attributes:[.protectionKey:FileProtectionType.completeUntilFirstUserAuthentication])
        var excluded=folder;var vals=URLResourceValues();vals.isExcludedFromBackup=true;try excluded.setResourceValues(vals)
        liveScope=scope;liveId=id;dir=folder;closing=false;base=ProcessInfo.processInfo.systemUptime
        state=["schema":1,"scope":scope,"id":id,"state":"starting","startedAt":Int(Date().timeIntervalSince1970*1000),"elapsedMs":0,"chunks":[[String:Any]]()]
        try save(state,folder);try activateAudio();try begin()
    }
    private func activateAudio()throws{
        let session=AVAudioSession.sharedInstance()
        try session.setCategory(.playAndRecord,mode:.default,options:[.defaultToSpeaker,.allowBluetooth])
        try? session.setPreferredSampleRate(16000);try? session.setPreferredInputNumberOfChannels(1)
        try session.setActive(true)
    }
    func invalidate(){if liveId != nil{finish("interrupted","Private notebook access changed")};busy=false}
    func failedStart(){if liveId != nil {finish("interrupted","Microphone start failed")};busy=false}
    private func deactivate(){try? AVAudioSession.sharedInstance().setActive(false,options:.notifyOthersOnDeactivation)}
    private func begin()throws{
        guard let folder=dir,!closing,timeline()<Self.limit else{throw Self.failure("Recording limit reached")}
        let pending=folder.appendingPathComponent("current.tmp.m4a");try? fm.removeItem(at:pending)
        let config:[String:Any]=[AVFormatIDKey:Int(kAudioFormatMPEG4AAC),AVSampleRateKey:16000,AVNumberOfChannelsKey:1,AVEncoderBitRateKey:48000,AVEncoderAudioQualityKey:AVAudioQuality.medium.rawValue]
        let next=try AVAudioRecorder(url:pending,settings:config);next.delegate=self
        guard next.prepareToRecord(),next.record() else{throw Self.failure("Microphone recording could not start")}
        recorder=next;chunkStart=timeline();state["state"]="recording";state["elapsedMs"]=chunkStart;try save(state,folder)
        timer?.cancel();let tick=DispatchSource.makeTimerSource(queue:.main);tick.schedule(deadline: .now() + .milliseconds(min(15000,Self.limit-chunkStart)));tick.setEventHandler{[weak self] in
            guard let self,!self.closing,self.recorder != nil else{return}
            do{try self.finishChunk();if self.timeline()>=Self.limit{self.finish("stopped","Maximum recording duration reached")}else{try self.begin()}}
            catch{self.finish("interrupted","Recording interrupted; completed audio retained")}
        };timer=tick;tick.resume()
    }
    private func finishChunk()throws{
        timer?.cancel();timer=nil;guard let old=recorder,let folder=dir,let id=liveId else{return};recorder=nil
        old.delegate=nil;let duration=max(1,min(60000,Int(old.currentTime*1000)));old.stop()
        let pending=folder.appendingPathComponent("current.tmp.m4a")
        var chunks=state["chunks"] as? [[String:Any]] ?? []
        guard let attrs=try? fm.attributesOfItem(atPath:pending.path),let size=(attrs[.size] as? NSNumber)?.intValue,size>=16,size<=Self.maxChunk else{try? fm.removeItem(at:pending);state["elapsedMs"]=timeline();try save(state,folder);return}
        let index=chunks.count,final=folder.appendingPathComponent("chunk-\(index).m4a")
        let descriptor:[String:Any]=["recordingId":id,"index":index,"startMs":chunkStart,"durationMs":duration,"size":size,"mime":"audio/mp4"]
        state["pendingFinalize"]=descriptor;try save(state,folder)
        try fm.moveItem(at:pending,to:final)
        try fm.setAttributes([.protectionKey:FileProtectionType.completeUntilFirstUserAuthentication],ofItemAtPath:final.path)
        chunks.append(descriptor);state.removeValue(forKey:"pendingFinalize")
        state["chunks"]=chunks;state["elapsedMs"]=timeline();try save(state,folder)
    }
    private func finish(_ result:String,_ why:String){
        if closing{return};closing=true;timer?.cancel();timer=nil
        do{try finishChunk();if let dir{state["state"]=result;state["elapsedMs"]=timeline();if !why.isEmpty{state["reason"]=why};try save(state,dir)}}
        catch{if let dir{state["state"]="interrupted";state["reason"]="Audio finalization interrupted; completed chunks retained";try? save(state,dir)}}
        recorder?.delegate=nil;recorder?.stop();recorder=nil;deactivate();liveId=nil;liveScope=nil;dir=nil;busy=false;closing=false
    }
    func pause(_ scope:String,_ id:String)throws{try ensure(scope,id);if recorder != nil{try finishChunk()};state["state"]="paused";state["elapsedMs"]=timeline();try save(state,dir!);deactivate()}
    func resume(_ scope:String,_ id:String)throws{try ensure(scope,id);guard state["state"] as? String=="paused",UIApplication.shared.applicationState == .active else{throw Self.failure("Resume from the visible recording panel")};do{try activateAudio();try begin()}catch{finish("interrupted","Resume failed; completed chunks retained");throw error}}
    func stop(_ scope:String,_ id:String)throws{try ensure(scope,id);finish("stopped","")}
    func status(scope:String,id:String)throws->[String:Any]{
        let d=try directory(scope,id)
        guard fm.fileExists(atPath:journal(d).path) else{return ["state":"missing","chunks":[[String:Any]]()]}
        if liveScope==scope,liveId==id{var copy=state;copy["elapsedMs"]=timeline();let chunks=state["chunks"] as? [[String:Any]] ?? [];copy["recordedMs"]=chunks.reduce(0){$0+($1["durationMs"] as? Int ?? 0)}+Int((recorder?.currentTime ?? 0)*1000);return copy}
        var record=try load(d);guard record["scope"] as? String==scope,record["id"] as? String==id else{throw Self.failure("Recording identity mismatch")}
        if let pending=record["pendingFinalize"] as? [String:Any],var chunks=record["chunks"] as? [[String:Any]],let index=pending["index"] as? Int,index==chunks.count,let size=pending["size"] as? Int {
            let target=d.appendingPathComponent("chunk-\(index).m4a"),tmp=d.appendingPathComponent("current.tmp.m4a")
            if !fm.fileExists(atPath:target.path),let attrs=try? fm.attributesOfItem(atPath:tmp.path),(attrs[.size] as? NSNumber)?.intValue==size{try? fm.moveItem(at:tmp,to:target)}
            if let attrs=try? fm.attributesOfItem(atPath:target.path),(attrs[.size] as? NSNumber)?.intValue==size{chunks.append(pending);record["chunks"]=chunks;record["elapsedMs"]=(pending["startMs"] as? Int ?? 0)+(pending["durationMs"] as? Int ?? 0)}
            record.removeValue(forKey:"pendingFinalize");try save(record,d)
        }
        if ["starting","recording","paused"].contains(record["state"] as? String ?? ""){record["state"]="interrupted";record["reason"]="Recording ended before finalization; completed chunks retained";try? fm.removeItem(at:d.appendingPathComponent("current.tmp.m4a"));try save(record,d)}
        return record
    }
    func chunk(scope:String,id:String,index:Int)throws->Data{
        let m=try status(scope:scope,id:id);guard m["state"] as? String != "deleted",let chunks=m["chunks"] as? [[String:Any]],index>=0,index<chunks.count,let size=chunks[index]["size"] as? Int,size>0,size<=Self.maxChunk else{throw Self.failure("Audio chunk missing")}
        let d=try directory(scope,id),url=d.appendingPathComponent("chunk-\(index).m4a")
        let bytes=try Data(contentsOf:url,options:.mappedIfSafe);guard bytes.count==size else{throw Self.failure("Audio chunk changed")};return bytes
    }
    func purge(scope:String,id:String)throws{
        guard !(liveScope==scope&&liveId==id) else{throw Self.failure("Stop recording first")}
        let d=try directory(scope,id);guard fm.fileExists(atPath:journal(d).path) else{return};var m=try status(scope:scope,id:id);m["state"]="deleted";m["chunks"]=[[String:Any]]();try save(m,d)
        for url in try fm.contentsOfDirectory(at:d,includingPropertiesForKeys:nil){let n=url.lastPathComponent;if n=="current.tmp.m4a"||n.range(of:"^chunk-[0-9]+\\.m4a$",options:.regularExpression) != nil{try fm.removeItem(at:url)}}
    }
    @objc private func interruption(_ notice:Notification){DispatchQueue.main.async{[weak self] in guard let self,self.liveId != nil,let raw=notice.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,AVAudioSession.InterruptionType(rawValue:raw) == .began else{return};self.finish("interrupted","Audio session interrupted. Start a new recording to continue.")}}
    @objc private func routeChange(_ notice:Notification){DispatchQueue.main.async{[weak self] in guard let self,self.liveId != nil,let raw=notice.userInfo?[AVAudioSessionRouteChangeReasonKey] as? UInt,AVAudioSession.RouteChangeReason(rawValue:raw) == .oldDeviceUnavailable else{return};self.finish("interrupted","Microphone route changed. Start a new recording to continue.")}}
    @objc private func reset(_ notice:Notification){DispatchQueue.main.async{[weak self] in if let self,self.liveId != nil{self.finish("interrupted","Audio subsystem reset")}}}
    func audioRecorderEncodeErrorDidOccur(_ recorder:AVAudioRecorder,error:Error?){DispatchQueue.main.async{[weak self] in self?.finish("interrupted","Audio encoding interrupted")}}
}
