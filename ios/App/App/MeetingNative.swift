import Foundation
import AVFoundation
import UIKit
import Capacitor

/// Private, explicitly initiated microphone capture on the native app.
/// AVAudioSession background audio continues only while the user is recording.
/// Each finalized file is independently playable, and one begins on the sample after the last.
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
    public override func load(){DispatchQueue.main.async{
        self.activity.clearStale()
        RecordingControls.act={[weak self] action in guard let self else{return};try self.engine.fromSystem(action);self.activity.refresh()}
    }}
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
                            self.engine.changed={[weak self] in DispatchQueue.main.async{self?.activity.refresh()}}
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

private final class MeetingRecorder: NSObject {
    static let shared=MeetingRecorder()
    static let limit=8*60*60*1000, maxChunk=2*1024*1024
    static func failure(_ message:String)->NSError{NSError(domain:"SoM.Meeting",code:1,userInfo:[NSLocalizedDescriptionKey:message])}
    static func valid(_ scope:String,_ id:String)->Bool{
        scope.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil &&
        id.range(of:"^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$",options:.regularExpression) != nil
    }
    var busy=false
    /// Told when the recording pauses, goes on or ends without the page having asked.
    var changed:(()->Void)?
    private var liveScope:String?,liveId:String?,dir:URL?,microphone:AVAudioEngine?,files:GaplessAudioFiles?
    private var state:[String:Any]=[:],base:TimeInterval=0,closing=false
    /// Paused by a call or another app, not by the person: it goes on by itself.
    private var held=false
    private let audioQueue=DispatchQueue(label:"notebooks.recording",qos:.userInitiated)
    // Only on audioQueue.
    private var pieces:[GaplessAudioFiles.Piece]=[],heard:TimeInterval=0
    private let fm=FileManager.default
    private override init(){
        super.init()
        NotificationCenter.default.addObserver(self,selector:#selector(interruption(_:)),name:AVAudioSession.interruptionNotification,object:nil)
        NotificationCenter.default.addObserver(self,selector:#selector(reset(_:)),name:AVAudioSession.mediaServicesWereResetNotification,object:nil)
        NotificationCenter.default.addObserver(self,selector:#selector(back(_:)),name:UIApplication.didBecomeActiveNotification,object:nil)
        NotificationCenter.default.addObserver(self,selector:#selector(rewired(_:)),name:.AVAudioEngineConfigurationChange,object:nil)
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
    /// Goes on while the device sleeps.
    private func clock()->TimeInterval{Double(clock_gettime_nsec_np(CLOCK_MONOTONIC_RAW))/1e9}
    /// The time of the recording. It stands still while paused, so a pause is in no time, no length and no limit, as on Android.
    private var stood:Int?
    private func timeline()->Int{stood ?? max(0,min(Self.limit,Int((clock()-base)*1000)))}
    private func ensure(_ s:String,_ i:String)throws{guard liveScope==s,liveId==i,dir != nil else {throw Self.failure("Recording is not active")}}
    func start(scope:String,id:String)throws{
        guard liveId==nil else{throw Self.failure("Another recording is active")}
        let folder=try directory(scope,id);guard !fm.fileExists(atPath:journal(folder).path) else{throw Self.failure("Recording already exists")}
        try fm.createDirectory(at:folder,withIntermediateDirectories:true,attributes:[.protectionKey:FileProtectionType.completeUntilFirstUserAuthentication])
        var excluded=folder;var vals=URLResourceValues();vals.isExcludedFromBackup=true;try excluded.setResourceValues(vals)
        liveScope=scope;liveId=id;dir=folder;closing=false;held=false;base=clock();stood=nil
        let files=GaplessAudioFiles(folder:folder,position:0,made:0,limit:Int64(Self.limit)*16)
        files.onPiece={[weak self] piece in self?.pieces.append(piece);DispatchQueue.main.async{self?.collect()}} // on audioQueue
        self.files=files
        state=["schema":1,"scope":scope,"id":id,"state":"starting","startedAt":Int(Date().timeIntervalSince1970*1000),"elapsedMs":0,"chunks":[[String:Any]]()]
        try save(state,folder);try activateAudio();try begin()
    }
    private func activateAudio()throws{
        let session=AVAudioSession.sharedInstance()
        var options:AVAudioSession.CategoryOptions=[.defaultToSpeaker,.allowBluetooth]
        if #available(iOS 26.0,*){options.insert(.bluetoothHighQualityRecording)}
        try session.setCategory(.playAndRecord,mode:.default,options:options)
        // A ringing phone is not a reason to stop. Answering it is.
        try? session.setPrefersNoInterruptionsFromSystemAlerts(true)
        try? session.setPreferredSampleRate(16000);try? session.setPreferredInputNumberOfChannels(1)
        try session.setActive(true)
    }
    func invalidate(){if liveId != nil{finish("interrupted","Private notebook access changed")};busy=false}
    func failedStart(){if liveId != nil {finish("interrupted","Microphone start failed")};busy=false}
    private func deactivate(){try? AVAudioSession.sharedInstance().setActive(false,options:.notifyOthersOnDeactivation)}
    private func begin()throws{
        guard let folder=dir,let files,!closing,timeline()<Self.limit else{throw Self.failure("Recording limit reached")}
        let now=Int64(timeline())*16;audioQueue.sync{files.move(to:now)}
        try listen(files)
        if let at=stood{base=clock()-Double(at)/1000;stood=nil}
        held=false;state["state"]="recording";state["elapsedMs"]=timeline();state.removeValue(forKey:"reason");try save(state,folder)
    }
    private func listen(_ files:GaplessAudioFiles)throws{
        hush()
        let engine=AVAudioEngine(),input=engine.inputNode,format=input.outputFormat(forBus:0)
        guard format.sampleRate>0,format.channelCount>0 else{throw Self.failure("Microphone recording could not start")}
        audioQueue.sync{heard=clock()}
        input.installTap(onBus:0,bufferSize:4096,format:nil){[weak self] buffer,_ in self?.hear(buffer,files)}
        engine.prepare()
        do{try engine.start()}catch{input.removeTap(onBus:0);throw error}
        microphone=engine
    }
    private func hush(){microphone?.inputNode.removeTap(onBus:0);microphone?.stop();microphone=nil}
    private func hear(_ buffer:AVAudioPCMBuffer,_ files:GaplessAudioFiles){
        let end:String?=audioQueue.sync{
            heard=clock()
            do{try files.append(buffer);return files.position>=Int64(Self.limit)*16 ? "stopped" : nil}catch{return "interrupted"}
        }
        if let end{DispatchQueue.main.async{[weak self] in guard let self,self.files===files else{return};self.finish(end,end=="stopped" ? "Maximum recording duration reached" : "Audio encoding interrupted; completed audio retained");self.changed?()}}
    }
    /// Stops listening and closes the last file.
    private func finishChunk()throws{
        hush();guard let files else{return}
        let problem:Error?=audioQueue.sync{do{try files.finish();return nil}catch{return error}}
        collect();if let problem{throw problem}
        if let dir{state["elapsedMs"]=timeline();try save(state,dir)}
    }
    /// Files that are complete go into the journal, in order.
    private func collect(){
        let ready:[GaplessAudioFiles.Piece]=audioQueue.sync{defer{pieces=[]};return pieces}
        do{for piece in ready{try keep(piece)}}
        catch{if !closing{finish("interrupted","Recording interrupted; completed audio retained");changed?()}}
    }
    private func keep(_ piece:GaplessAudioFiles.Piece)throws{
        guard let folder=dir,let id=liveId else{return}
        var chunks=state["chunks"] as? [[String:Any]] ?? []
        guard let attrs=try? fm.attributesOfItem(atPath:piece.url.path),let size=(attrs[.size] as? NSNumber)?.intValue,size>=16,size<=Self.maxChunk else{try? fm.removeItem(at:piece.url);return}
        let index=chunks.count,final=folder.appendingPathComponent("chunk-\(index).m4a")
        let descriptor:[String:Any]=["recordingId":id,"index":index,"startMs":Int(piece.startFrame/16),"durationMs":max(1,piece.frames/16),"size":size,"mime":"audio/mp4"]
        state["pendingFinalize"]=descriptor;state["pendingFile"]=piece.url.lastPathComponent;try save(state,folder)
        try fm.moveItem(at:piece.url,to:final)
        try fm.setAttributes([.protectionKey:FileProtectionType.completeUntilFirstUserAuthentication],ofItemAtPath:final.path)
        chunks.append(descriptor);state.removeValue(forKey:"pendingFinalize");state.removeValue(forKey:"pendingFile")
        state["chunks"]=chunks;state["elapsedMs"]=timeline();try save(state,folder)
    }
    /// A call, Siri or another app took the microphone.
    private func hold(){
        guard liveId != nil,!closing,state["state"] as? String=="recording" else{return}
        stood=timeline()
        do{try finishChunk()}catch{finish("interrupted","Recording interrupted; completed audio retained");changed?();return}
        held=true;state["state"]="paused";state["reason"]="Paused while another app uses the microphone";if let dir{try? save(state,dir)}
        changed?()
    }
    private func carryOn(){
        guard held,liveId != nil,!closing else{return}
        do{try activateAudio();try begin();changed?()}catch{/* Tried again when the app is opened, or on Resume. */}
    }
    /// The microphone changed: a headset came or went. The meeting goes on with the one there is now.
    private func relisten(){
        guard let files,liveId != nil,!closing,state["state"] as? String=="recording" else{return}
        do{try finishChunk();try activateAudio();let now=Int64(timeline())*16;audioQueue.sync{files.move(to:now)};try listen(files)}
        catch{guard !closing,liveId != nil else{return};hold();DispatchQueue.main.asyncAfter(deadline:.now()+1){[weak self] in self?.carryOn()}}
    }
    private func finish(_ result:String,_ why:String){
        if closing{return};closing=true;held=false
        do{try finishChunk();if let dir{state["state"]=result;state["elapsedMs"]=timeline();if !why.isEmpty{state["reason"]=why}else{state.removeValue(forKey:"reason")};try save(state,dir)}}
        catch{if let dir{state["state"]="interrupted";state["reason"]="Audio finalization interrupted; completed chunks retained";try? save(state,dir)}}
        hush();files=nil;deactivate();liveId=nil;liveScope=nil;dir=nil;busy=false;closing=false
    }
    func pause(_ scope:String,_ id:String)throws{try ensure(scope,id);held=false;stood=timeline();if microphone != nil{try finishChunk()};state["state"]="paused";state.removeValue(forKey:"reason");state["elapsedMs"]=timeline();try save(state,dir!);deactivate()}
    func resume(_ scope:String,_ id:String)throws{
        try ensure(scope,id);guard state["state"] as? String=="paused",UIApplication.shared.applicationState == .active else{throw Self.failure("Resume from the visible recording panel")}
        try goOn()
    }
    private func goOn()throws{
        do{try activateAudio();try begin()}catch{hush();deactivate();throw Self.failure("The microphone is in use. Try again after the call.")}
    }
    /// The buttons on the lock screen and in the Dynamic Island.
    func fromSystem(_ action:String)throws{
        guard let scope=liveScope,let id=liveId,!closing else{return}
        switch action{case "pause":if state["state"] as? String=="recording"{try pause(scope,id)};case "resume":if state["state"] as? String=="paused"{try goOn()};case "stop":finish("stopped","");default:return}
    }
    func stop(_ scope:String,_ id:String)throws{try ensure(scope,id);finish("stopped","")}
    func status(scope:String,id:String)throws->[String:Any]{
        let d=try directory(scope,id)
        guard fm.fileExists(atPath:journal(d).path) else{return ["state":"missing","chunks":[[String:Any]]()]}
        if liveScope==scope,liveId==id{
            let (recorded,silent)=audioQueue.sync{(Int((files?.recorded ?? 0)/16),clock()-heard)}
            // Nothing arrived for a while though the microphone should be on: start it again.
            if microphone != nil,silent>5{relisten()}
            var copy=state;copy["elapsedMs"]=timeline();copy["recordedMs"]=recorded;return copy
        }
        var record=try load(d);guard record["scope"] as? String==scope,record["id"] as? String==id else{throw Self.failure("Recording identity mismatch")}
        if let pending=record["pendingFinalize"] as? [String:Any],var chunks=record["chunks"] as? [[String:Any]],let index=pending["index"] as? Int,index==chunks.count,let size=pending["size"] as? Int {
            let target=d.appendingPathComponent("chunk-\(index).m4a"),tmp=d.appendingPathComponent((record["pendingFile"] as? String).flatMap{$0.range(of:"^closed-[0-9]+\\.tmp\\.m4a$",options:.regularExpression)==nil ? nil : $0} ?? "current.tmp.m4a")
            if !fm.fileExists(atPath:target.path),let attrs=try? fm.attributesOfItem(atPath:tmp.path),(attrs[.size] as? NSNumber)?.intValue==size{try? fm.moveItem(at:tmp,to:target)}
            if let attrs=try? fm.attributesOfItem(atPath:target.path),(attrs[.size] as? NSNumber)?.intValue==size{chunks.append(pending);record["chunks"]=chunks;record["elapsedMs"]=(pending["startMs"] as? Int ?? 0)+(pending["durationMs"] as? Int ?? 0)}
            record.removeValue(forKey:"pendingFinalize");record.removeValue(forKey:"pendingFile");try save(record,d)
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
        for url in try fm.contentsOfDirectory(at:d,includingPropertiesForKeys:nil){let n=url.lastPathComponent;if n=="current.tmp.m4a"||n.range(of:"^(chunk-[0-9]+|closed-[0-9]+\\.tmp)\\.m4a$",options:.regularExpression) != nil{try fm.removeItem(at:url)}}
    }
    @objc private func interruption(_ notice:Notification){DispatchQueue.main.async{[weak self] in guard let self,let raw=notice.userInfo?[AVAudioSessionInterruptionTypeKey] as? UInt,let kind=AVAudioSession.InterruptionType(rawValue:raw) else{return};if kind == .began{self.hold()}else{self.carryOn()}}}
    @objc private func reset(_ notice:Notification){DispatchQueue.main.async{[weak self] in self?.relisten()}}
    @objc private func back(_ notice:Notification){DispatchQueue.main.async{[weak self] in self?.carryOn()}}
    @objc private func rewired(_ notice:Notification){
        let source=notice.object as AnyObject?
        DispatchQueue.main.async{[weak self] in guard let self,let engine=self.microphone,source===engine,!engine.isRunning else{return};self.relisten()}
    }
}
