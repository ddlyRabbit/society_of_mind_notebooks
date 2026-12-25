import AppKit
import AVFoundation
import CoreMedia
import ScreenCaptureKit
import AudioToolbox
import CryptoKit

/// Only selected-app audio and optionally the microphone are delivered to the
/// app. No screen output, frame handler, screenshot, video file or cloud
/// transfer is registered by this implementation.
@available(macOS 15.0,*)
@MainActor final class MacOnlineCoordinator {
 private struct Selection{let filter:SCContentFilter,pid:pid_t,bundle:String,name:String,expires:TimeInterval}
 private var chosen:[String:Selection]=[:],selectionBusy=false,epoch=0
 private var session:OnlineAudioSession?,activeName:String?
 var busy:Bool{session?.isLive==true}
 func choose(window:NSWindow?,reply:@escaping Reply){
  guard !selectionBusy,!busy,NSApp.isActive,let window,window.isKeyWindow else{reply(nil,"Open Notebooks to choose the online meeting app.");return}
  selectionBusy=true;epoch+=1;let request=epoch
  Task{@MainActor in
   do{
    // Public ScreenCaptureKit authorization. We inspect only app names/IDs
    // required to create a single-app filter; never access windows or images.
    let content=try await SCShareableContent.excludingDesktopWindows(true,onScreenWindowsOnly:true)
    guard epoch==request,NSApp.isActive,let display=content.displays.first else{throw OnlineAudioSession.failure("No permitted screen audio source")}
    let own=Bundle.main.bundleIdentifier ?? "",apps=content.applications.filter{!$0.applicationName.isEmpty && !$0.bundleIdentifier.isEmpty && $0.bundleIdentifier != own && $0.processID != ProcessInfo.processInfo.processIdentifier}.sorted{$0.applicationName.localizedCaseInsensitiveCompare($1.applicationName) == .orderedAscending}
    guard !apps.isEmpty else{throw OnlineAudioSession.failure("No eligible running meeting app. Open the meeting first.")}
    let popup=NSPopUpButton(frame:NSRect(x:0,y:0,width:280,height:30),pullsDown:false);for app in apps{popup.addItem(withTitle:app.applicationName)}
    let alert=NSAlert();alert.messageText="Select online meeting audio";alert.informativeText="Only audio from the selected application is recorded. No video is received or saved. Please obtain participant consent first. The OS may ask for screen and system audio recording permission.";alert.accessoryView=popup;alert.addButton(withTitle:"Select");alert.addButton(withTitle:"Cancel")
    alert.beginSheetModal(for:window){result in
     self.selectionBusy=false;guard result == .alertFirstButtonReturn,self.epoch==request,popup.indexOfSelectedItem>=0,popup.indexOfSelectedItem<apps.count else{reply(nil,"Source selection cancelled");return}
     let app=apps[popup.indexOfSelectedItem],token=UUID().uuidString.lowercased(),filter=SCContentFilter(display:display,includingApplications:[app],exceptingWindows:[])
     self.chosen=[token:Selection(filter:filter,pid:app.processID,bundle:app.bundleIdentifier,name:app.applicationName,expires:ProcessInfo.processInfo.systemUptime+120)]
     reply(["sourceToken":token,"displayName":app.applicationName],nil)
    }
   }catch{selectionBusy=false;reply(nil,"Selected-app audio permission or source unavailable. No recording started.")}
  }
 }
 func start(scope:String,id:String,token:String,microphone:Bool)async throws{
  guard !busy,!selectionBusy,NSApp.isActive,let source=chosen.removeValue(forKey:token),source.expires>=ProcessInfo.processInfo.systemUptime,let app=NSRunningApplication(processIdentifier:source.pid),!app.isTerminated,app.bundleIdentifier==source.bundle else{throw OnlineAudioSession.failure("Select the running online meeting app again")}
  chosen.removeAll();epoch+=1;let startEpoch=epoch
  if microphone{guard await AVCaptureDevice.requestAccess(for:.audio) else{throw OnlineAudioSession.failure("Microphone was not authorized. Choose remote audio only if you prefer.")}}
  guard epoch==startEpoch,NSApp.isActive else{throw OnlineAudioSession.failure("Recording authorization changed")}
  let next=try OnlineAudioSession(scope:scope,id:id,filter:source.filter,sourcePID:source.pid,microphone:microphone)
  session=next;activeName=source.name
  do{try await next.start();guard epoch==startEpoch else{await next.end("interrupted","Private recording authorization changed");throw OnlineAudioSession.failure("Recording authorization changed")}}
  catch{await next.end("interrupted","Selected source could not start; no fallback recording");throw OnlineAudioSession.failure("Selected-app audio could not start. Check OS permission and the running meeting.")}
 }
 func contains(_ scope:String,_ id:String)->Bool{OnlineAudioSession.exists(scope,id)}
 func status(_ s:String,_ i:String)throws->[String:Any]{if let session,session.scope==s,session.id==i{var j=session.status();j["sourceDisplayName"]=activeName;return j};return try OnlineAudioSession.savedStatus(s,i)}
 func chunk(_ s:String,_ i:String,_ index:Int)throws->Data{try OnlineAudioSession.chunk(s,i,index:index)}
 func purge(_ s:String,_ i:String)throws{guard !(session?.scope==s && session?.id==i && busy) else{throw OnlineAudioSession.failure("Stop recording before deleting audio")};try OnlineAudioSession.purge(s,i)}
 func pause(_ s:String,_ i:String)async throws{guard let session,session.scope==s,session.id==i else{throw OnlineAudioSession.failure("Recording is not active")};await session.end("paused","");try await session.awaitPhase("paused")}
 func resume(_ s:String,_ i:String)async throws{guard NSApp.isActive,let session,session.scope==s,session.id==i,session.status()["state"] as? String=="paused",NSRunningApplication(processIdentifier:session.sourcePID)?.isTerminated==false else{throw OnlineAudioSession.failure("Reopen the original selected app before resuming")};try await session.start()}
 func stop(_ s:String,_ i:String)async throws{guard let session,session.scope==s,session.id==i else{throw OnlineAudioSession.failure("Recording is not active")};await session.end("stopped","");try await session.awaitPhase("stopped")}
 func invalidate(){epoch+=1;chosen.removeAll();if let session,session.isLive{Task{await session.end("interrupted","Private notebook access changed")}}}
}

@available(macOS 15.0,*)
private final class OnlineChunkWriter {
 let writer:AVAssetWriter,input:AVAssetWriterInput,url:URL,index:Int,source:String,startPTS:CMTime,startMs:Int
 var endPTS:CMTime
 init(folder:URL,index:Int,source:String,pts:CMTime,startMs:Int)throws{
  self.index=index;self.source=source;startPTS=pts;endPTS=pts;self.startMs=startMs
  url=folder.appendingPathComponent("pending-\(index).m4a")
  guard !FileManager.default.fileExists(atPath:url.path) else{throw OnlineAudioSession.failure("Previous audio chunk still pending")}
  writer=try AVAssetWriter(outputURL:url,fileType:.m4a)
  input=AVAssetWriterInput(mediaType:.audio,outputSettings:[AVFormatIDKey:Int(kAudioFormatMPEG4AAC),AVSampleRateKey:16000,AVNumberOfChannelsKey:1,AVEncoderBitRateKey:48000])
  input.expectsMediaDataInRealTime=true;guard writer.canAdd(input) else{throw OnlineAudioSession.failure("Audio encoder unavailable")};writer.add(input)
  guard writer.startWriting()else{throw OnlineAudioSession.failure("Audio encoder could not start")};writer.startSession(atSourceTime:pts)
 }
 func append(_ sample:CMSampleBuffer,end:CMTime)throws{
  guard input.isReadyForMoreMediaData,input.append(sample) else{throw OnlineAudioSession.failure("Audio encoder could not keep up; recording stopped")}
  endPTS=end
 }
 var durationMs:Int{max(1,min(60000,Int(CMTimeGetSeconds(CMTimeSubtract(endPTS,startPTS))*1000)))}
}

@available(macOS 15.0,*)
final class OnlineAudioSession:NSObject,SCStreamOutput,SCStreamDelegate {
 let scope:String,id:String,sourcePID:pid_t
 private let filter:SCContentFilter,microphone:Bool,folder:URL,queue=DispatchQueue(label:"som.mac.online.audio")
 private var stream:SCStream?,state:[String:Any],writers:[String:OnlineChunkWriter]=[:],nextIndex=["remote":1,"microphone":0],pending=0,target:String?,watch:DispatchSourceTimer?
 private var monotonicStart=ProcessInfo.processInfo.systemUptime,segmentOffset=0,origin:CMTime?,lastRemote=0.0,lastMic=0.0,lastVoice=0.0,firstRemote=0.0,signalKnown=false,levels:[String:Double]=[:]
 private let fm=FileManager.default
 static func failure(_ reason:String)->NSError{NSError(domain:"SoM.OnlineAudio",code:1,userInfo:[NSLocalizedDescriptionKey:reason])}
 static func directory(_ s:String,_ i:String)throws->URL{guard MeetingRecorder.valid(s,i)else{throw failure("Invalid recording identity")};return try FileManager.default.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true).appendingPathComponent("meeting-online-v1",isDirectory:true).appendingPathComponent(s,isDirectory:true).appendingPathComponent(i,isDirectory:true)}
 private static func digest(_ bytes:Data)->String{SHA256.hash(data:bytes).map{String(format:"%02x",$0)}.joined()}
 static func exists(_ s:String,_ i:String)->Bool{guard let dir=try? directory(s,i)else{return false};return FileManager.default.fileExists(atPath:dir.appendingPathComponent("journal.json").path)}
 private static func load(_ s:String,_ i:String)throws->[String:Any]{let u=try directory(s,i).appendingPathComponent("journal.json"),v=try u.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey]);guard v.isRegularFile==true,v.isSymbolicLink != true,(v.fileSize ?? 0)>0,(v.fileSize ?? 0)<1024*1024,let j=try JSONSerialization.jsonObject(with:Data(contentsOf:u)) as? [String:Any],j["scope"] as? String==s,j["id"] as? String==i,j["mode"] as? String=="online" else{throw failure("Invalid recording journal")};return j}
 private static func write(_ folder:URL,_ row:[String:Any])throws{try JSONSerialization.data(withJSONObject:row,options:[.sortedKeys]).write(to:folder.appendingPathComponent("journal.json"),options:.atomic)}
 static func savedStatus(_ s:String,_ i:String)throws->[String:Any]{
  guard exists(s,i) else{return ["state":"missing","chunks":[[String:Any]]()]}
  let folder=try directory(s,i);var j=try load(s,i)
  // Durable pending descriptor before rename; recover only exact verified size.
  if let rows=j["pendingFinalize"] as? [[String:Any]],var chunks=j["chunks"] as? [[String:Any]]{
   for row in rows{guard let n=row["index"] as? Int,n>=0,n<9999,let size=row["size"] as? Int,size>0,size<=2*1024*1024,let hash=row["sha256"] as? String,hash.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil,!chunks.contains(where:{$0["index"] as? Int==n}) else{continue};let target=folder.appendingPathComponent("chunk-\(n).m4a"),tmp=folder.appendingPathComponent("pending-\(n).m4a")
    if !FileManager.default.fileExists(atPath:target.path),let v=try? tmp.resourceValues(forKeys:[.fileSizeKey,.isSymbolicLinkKey,.isRegularFileKey]),v.fileSize==size,v.isRegularFile==true,v.isSymbolicLink != true,let bytes=try? Data(contentsOf:tmp),bytes.count==size,digest(bytes)==hash{try? FileManager.default.moveItem(at:tmp,to:target)}
    if let values=try? target.resourceValues(forKeys:[.fileSizeKey,.isSymbolicLinkKey,.isRegularFileKey]),values.fileSize==size,values.isRegularFile==true,values.isSymbolicLink != true,let bytes=try? Data(contentsOf:target),bytes.count==size,digest(bytes)==hash{chunks.append(row)}
   };j["chunks"]=chunks.sorted{($0["index"] as? Int ?? 0)<($1["index"] as? Int ?? 0)};j.removeValue(forKey:"pendingFinalize")
  }
  if ["starting","recording","paused","stopping"].contains(j["state"] as? String ?? ""){j["state"]="interrupted";j["reason"]="App closed before online audio finished. Finalized clips retained."};try write(folder,j)
  return j
 }
 static func chunk(_ s:String,_ i:String,index:Int)throws->Data{let j=try load(s,i);guard j["state"] as? String != "deleted",let chunks=j["chunks"] as? [[String:Any]],let row=chunks.first(where:{$0["index"] as? Int==index}),let size=row["size"] as? Int,size>0,size<=2*1024*1024,let hash=row["sha256"] as? String else{throw failure("Audio chunk unavailable")};let u=try directory(s,i).appendingPathComponent("chunk-\(index).m4a"),v=try u.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey,.fileSizeKey]);guard v.isRegularFile==true,v.isSymbolicLink != true,v.fileSize==size else{throw failure("Private chunk changed")};let bytes=try Data(contentsOf:u);guard bytes.count==size,digest(bytes)==hash else{throw failure("Private chunk changed")};return bytes}
 static func purge(_ s:String,_ i:String)throws{let folder=try directory(s,i);var j=try savedStatus(s,i);guard !["recording","starting","paused","stopping"].contains(j["state"] as? String ?? "") else{throw failure("Stop recording first")};j["state"]="deleted";j["chunks"]=[[String:Any]]();j.removeValue(forKey:"pendingFinalize");try write(folder,j);for u in try FileManager.default.contentsOfDirectory(at:folder,includingPropertiesForKeys:[.isRegularFileKey,.isSymbolicLinkKey]) where u.lastPathComponent.range(of:"^(?:chunk|pending)-[0-9]+\\.m4a$",options:.regularExpression) != nil{let v=try u.resourceValues(forKeys:[.isRegularFileKey,.isSymbolicLinkKey]);guard v.isRegularFile==true,v.isSymbolicLink != true else{throw failure("Audio cleanup retry required")};try FileManager.default.removeItem(at:u)}}
 init(scope:String,id:String,filter:SCContentFilter,sourcePID:pid_t,microphone:Bool)throws{
  self.scope=scope;self.id=id;self.filter=filter;self.sourcePID=sourcePID;self.microphone=microphone;folder=try Self.directory(scope,id)
  guard !Self.exists(scope,id) else{throw Self.failure("Recording already exists")}
  try fm.createDirectory(at:folder,withIntermediateDirectories:true,attributes:[.posixPermissions:0o700])
  state=["schema":1,"scope":scope,"id":id,"mode":"online","microphone":microphone,"state":"starting","startedAt":Int(Date().timeIntervalSince1970*1000),"elapsedMs":0,"chunks":[[String:Any]]()]
  super.init();try Self.write(folder,state)
 }
 var isLive:Bool{queue.sync{["starting","recording","paused","stopping"].contains(state["state"] as? String ?? "")}}
 private func elapsed()->Int{max(0,min(8*3600*1000,Int((ProcessInfo.processInfo.systemUptime-monotonicStart)*1000)))}
 func status()->[String:Any]{queue.sync{var j=state;j["elapsedMs"]=elapsed();let chunks=state["chunks"] as? [[String:Any]] ?? [];j["recordedMs"]=chunks.filter{$0["source"] as? String=="remote"}.reduce(0){$0+($1["durationMs"] as? Int ?? 0)}+(writers["remote"]?.durationMs ?? 0);let now=ProcessInfo.processInfo.systemUptime;j["remoteSignal"]=lastRemote==0 ? "waiting":signalKnown ? (now-max(firstRemote,lastVoice)<4 ? "audible-or-waiting":"silent"):"unknown";j["remoteSilent"]=signalKnown && now-max(firstRemote,lastVoice)>4;j["sourceLevels"]=["remote":(levels["remote"] as Any?) ?? NSNull(),"microphone":(levels["microphone"] as Any?) ?? NSNull()];return j}}
 func start()async throws{
  let config=SCStreamConfiguration();config.capturesAudio=true;config.excludesCurrentProcessAudio=true;config.captureMicrophone=microphone;config.sampleRate=16000;config.channelCount=1;config.showsCursor=false;config.width=16;config.height=16;config.queueDepth=3;config.minimumFrameInterval=CMTime(value:1,timescale:1)
  let stream=SCStream(filter:filter,configuration:config,delegate:self)
  try stream.addStreamOutput(self,type:.audio,sampleHandlerQueue:queue)
  if microphone{try stream.addStreamOutput(self,type:.microphone,sampleHandlerQueue:queue)}
  var selectionConfig=SCContentSharingPickerConfiguration();selectionConfig.allowedPickerModes=[.singleApplication];selectionConfig.allowsChangingSelectedContent=false;selectionConfig.excludedBundleIDs=[Bundle.main.bundleIdentifier ?? "co.societyofmind.notebooks.mac"];SCContentSharingPicker.shared.setConfiguration(selectionConfig,for:stream)
  // Intentionally no .screen output and no SCRecordingOutput.
  try queue.sync{self.stream=stream;target=nil;segmentOffset=elapsed();origin=nil;lastRemote=0;lastMic=0;lastVoice=0;firstRemote=0;signalKnown=false;levels.removeAll();state["state"]="starting";try Self.write(folder,state)}
  try await stream.startCapture()
  try queue.sync{guard target==nil else{throw Self.failure("Recording authorization changed")};state["state"]="recording";try Self.write(folder,state);startWatch()}
 }
 private func startWatch(){watch?.cancel();let timer=DispatchSource.makeTimerSource(queue:queue);let start=ProcessInfo.processInfo.systemUptime;timer.schedule(deadline:.now()+1,repeating:1);timer.setEventHandler{[weak self] in guard let self,self.target==nil else{return};let now=ProcessInfo.processInfo.systemUptime
   if self.elapsed()>=8*3600*1000{self.interrupt("Maximum recording duration reached",result:"stopped")}
   else if now-(self.lastRemote==0 ? start:self.lastRemote)>12{self.interrupt("Selected app stopped delivering digital audio. No source was switched.")}
   else if self.microphone && now-(self.lastMic==0 ? start:self.lastMic)>12{self.interrupt("Microphone source stopped delivering audio.")}
  };watch=timer;timer.resume()}
 func stream(_ stream:SCStream,didStopWithError error:Error){queue.async{guard self.stream===stream,self.target==nil else{return};self.finish("interrupted","Selected source or OS permission ended. Finalized clips retained.")}}
 func stream(_ stream:SCStream,didOutputSampleBuffer sample:CMSampleBuffer,of type:SCStreamOutputType){
  guard self.stream===stream,target==nil,["starting","recording"].contains(state["state"] as? String ?? ""),CMSampleBufferIsValid(sample),CMSampleBufferDataIsReady(sample) else{return}
  if elapsed()>=8*3600*1000{interrupt("Maximum recording duration reached",result:"stopped");return}
  let source:String;if type == .audio{source="remote"}else if type == .microphone && microphone{source="microphone"}else{return}
  do{
   let pts=CMSampleBufferGetPresentationTimeStamp(sample);guard pts.isValid,pts.isNumeric else{throw Self.failure("Invalid source timing")}
   var duration=CMSampleBufferGetDuration(sample);if !duration.isNumeric||CMTimeGetSeconds(duration)<=0{guard let fmt=CMSampleBufferGetFormatDescription(sample),let asbd=CMAudioFormatDescriptionGetStreamBasicDescription(fmt),asbd.pointee.mSampleRate>0 else{throw Self.failure("Invalid audio format")};duration=CMTime(seconds:Double(CMSampleBufferGetNumSamples(sample))/asbd.pointee.mSampleRate,preferredTimescale:1000000)}
   guard CMTimeGetSeconds(duration)>0,CMTimeGetSeconds(duration)<=2 else{throw Self.failure("Invalid audio buffer duration")}
   if origin==nil{origin=pts};guard let base=origin else{return}
   let offset=CMTimeGetSeconds(CMTimeSubtract(pts,base));guard offset.isFinite,offset >= -0.5,offset<8*3600 else{throw Self.failure("Audio source timestamp changed")}
   let now=ProcessInfo.processInfo.systemUptime
   if source=="remote"{lastRemote=now;if firstRemote==0{firstRemote=now}}else{lastMic=now};observeSignal(sample,source:source,now:now)
   if let old=writers[source],CMTimeGetSeconds(CMTimeSubtract(pts,old.startPTS))>=15{writers.removeValue(forKey:source);finalize(old)}
   if writers[source]==nil{guard pending<4,let index=nextIndex[source],index<9999 else{throw Self.failure("Audio finalization lagged")};nextIndex[source]=index+2;writers[source]=try OnlineChunkWriter(folder:folder,index:index,source:source,pts:pts,startMs:segmentOffset+max(0,Int(offset*1000)))}
   guard let writer=writers[source],CMTimeCompare(pts,writer.startPTS)>=0 else{throw Self.failure("Audio timestamp moved backwards")}
   try writer.append(sample,end:CMTimeAdd(pts,duration))
  }catch{interrupt("Online audio interrupted. Finalized clips retained; no alternate source started.")}
 }
 private func observeSignal(_ sample:CMSampleBuffer,source:String,now:TimeInterval){
  guard let format=CMSampleBufferGetFormatDescription(sample),let asbd=CMAudioFormatDescriptionGetStreamBasicDescription(format),asbd.pointee.mFormatID==kAudioFormatLinearPCM,asbd.pointee.mBitsPerChannel==32,asbd.pointee.mFormatFlags & kAudioFormatFlagIsFloat != 0,let block=CMSampleBufferGetDataBuffer(sample) else{return}
  let count=min(4096,CMBlockBufferGetDataLength(block));guard count>=4 else{return};var data=Data(count:count)
  let result=data.withUnsafeMutableBytes{buffer in CMBlockBufferCopyDataBytes(block,atOffset:0,dataLength:count,destination:buffer.baseAddress!)};guard result==kCMBlockBufferNoErr else{return}
  let rms=data.withUnsafeBytes{raw -> Double in var sum=0.0,n=0;for offset in stride(from:0,to:raw.count-3,by:4){let value=Float(bitPattern:UInt32(littleEndian:raw.loadUnaligned(fromByteOffset:offset,as:UInt32.self)));if value.isFinite{sum+=Double(value)*Double(value);n+=1}};return n>0 ? sqrt(sum/Double(n)):0}
  levels[source]=max(0,min(1,rms));if source=="remote"{signalKnown=true;if rms>0.003{lastVoice=now}}
 }
 private func finalize(_ w:OnlineChunkWriter){pending+=1;w.input.markAsFinished();w.writer.endSession(atSourceTime:w.endPTS);w.writer.finishWriting{[weak self] in guard let self else{return};self.queue.async{
   defer{self.pending-=1;self.settle()}
   do{guard w.writer.status == .completed,let size=try w.url.resourceValues(forKeys:[.fileSizeKey]).fileSize,size>=16,size<=2*1024*1024 else{throw Self.failure("Incomplete audio chunk")}
    let bytes=try Data(contentsOf:w.url);guard bytes.count==size else{throw Self.failure("Audio chunk changed before finalization")};let hash=Self.digest(bytes)
    let row:[String:Any]=["recordingId":self.id,"index":w.index,"startMs":w.startMs,"durationMs":w.durationMs,"mime":"audio/mp4","size":size,"source":w.source,"sha256":hash]
    var staged=self.state["pendingFinalize"] as? [[String:Any]] ?? [];staged.append(row);self.state["pendingFinalize"]=staged;try Self.write(self.folder,self.state)
    let final=self.folder.appendingPathComponent("chunk-\(w.index).m4a");try self.fm.moveItem(at:w.url,to:final);var chunks=self.state["chunks"] as? [[String:Any]] ?? [];chunks.append(row);self.state["chunks"]=chunks.sorted{($0["index"] as? Int ?? 0)<($1["index"] as? Int ?? 0)}
    staged.removeAll{$0["index"] as? Int==w.index};self.state["pendingFinalize"]=staged;self.state["elapsedMs"]=self.elapsed();try Self.write(self.folder,self.state)
   }catch{self.target="interrupted";self.state["reason"]="Audio finalization failed; completed clips retained.";try? Self.write(self.folder,self.state);if let current=self.stream{Task{try? await current.stopCapture()}}}
  }}}
 private func settle(){guard pending==0,let target else{return};state["state"]=target;state["elapsedMs"]=elapsed();try? Self.write(folder,state)}
 private func finish(_ result:String,_ reason:String){if target != nil{if state["state"] as? String=="paused" && result != "paused"{target=result;state["state"]=result;if !reason.isEmpty{state["reason"]=reason};try? Self.write(folder,state)};return};target=result;watch?.cancel();watch=nil;state["state"]="stopping";if !reason.isEmpty{state["reason"]=reason};try? Self.write(folder,state)
  let remaining=Array(writers.values);writers.removeAll();for w in remaining{finalize(w)};settle()
 }
 private func interrupt(_ reason:String,result:String="interrupted"){let current=stream;finish(result,reason);if let current{Task{try? await current.stopCapture()}}}
 func end(_ result:String,_ reason:String)async{let current:SCStream?=queue.sync{let current=stream;finish(result,reason);return current};if let current{try? await current.stopCapture()}}
 func awaitPhase(_ phase:String)async throws{for _ in 0..<100{let s=status()["state"] as? String;if s==phase{return};if s=="interrupted"{throw Self.failure("Source interrupted; finalized clips retained")};try await Task.sleep(nanoseconds:100_000_000)};throw Self.failure("Waiting for local audio finalization")}
}

/// Ordinary native encoder smoke on two synthetic PCM buffers. Does not ask
/// for screen/mic permission or capture any other app.
@available(macOS 15.0,*)
enum OnlineAudioSmoke {
 static func run()async throws->[String:Bool]{
  let folder=FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString,isDirectory:true)
  try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:false)
  defer{try? FileManager.default.removeItem(at:folder)}
  let frames=1600,sourcePTS=CMTime(seconds:10,preferredTimescale:16000)
  var asbd=AudioStreamBasicDescription(mSampleRate:16000,mFormatID:kAudioFormatLinearPCM,mFormatFlags:kAudioFormatFlagIsFloat|kAudioFormatFlagIsPacked,mBytesPerPacket:4,mFramesPerPacket:1,mBytesPerFrame:4,mChannelsPerFrame:1,mBitsPerChannel:32,mReserved:0)
  var desc:CMAudioFormatDescription?
  guard CMAudioFormatDescriptionCreate(allocator:kCFAllocatorDefault,asbd:&asbd,layoutSize:0,layout:nil,magicCookieSize:0,magicCookie:nil,extensions:nil,formatDescriptionOut:&desc)==noErr,let desc else{throw OnlineAudioSession.failure("Synthetic format")}
  func sample(_ value:Float)throws->CMSampleBuffer{
   var block:CMBlockBuffer?;guard CMBlockBufferCreateWithMemoryBlock(allocator:kCFAllocatorDefault,memoryBlock:nil,blockLength:frames*4,blockAllocator:kCFAllocatorDefault,customBlockSource:nil,offsetToData:0,dataLength:frames*4,flags:0,blockBufferOut:&block)==noErr,let block else{throw OnlineAudioSession.failure("Synthetic buffer")}
   let data=(0..<frames).map{index in Float(sin(Double(index)*0.2))*value}
   guard data.withUnsafeBytes({CMBlockBufferReplaceDataBytes(with:$0.baseAddress!,blockBuffer:block,offsetIntoDestination:0,dataLength:frames*4)})==noErr else{throw OnlineAudioSession.failure("Synthetic PCM")}
   var timing=CMSampleTimingInfo(duration:CMTime(value:1,timescale:16000),presentationTimeStamp:sourcePTS,decodeTimeStamp:.invalid),sampleSize=4,out:CMSampleBuffer?
   guard CMSampleBufferCreateReady(allocator:kCFAllocatorDefault,dataBuffer:block,formatDescription:desc,sampleCount:frames,sampleTimingEntryCount:1,sampleTimingArray:&timing,sampleSizeEntryCount:1,sampleSizeArray:&sampleSize,sampleBufferOut:&out)==noErr,let out else{throw OnlineAudioSession.failure("Synthetic sample")}
   return out
  }
  let remote=try OnlineChunkWriter(folder:folder,index:1,source:"remote",pts:sourcePTS,startMs:0),mic=try OnlineChunkWriter(folder:folder,index:0,source:"microphone",pts:sourcePTS,startMs:0)
  let end=CMTimeAdd(sourcePTS,CMTime(value:1600,timescale:16000))
  try remote.append(sample(0.10),end:end);try mic.append(sample(0.25),end:end)
  for w in [remote,mic]{w.input.markAsFinished();w.writer.endSession(atSourceTime:end);await withCheckedContinuation{(continuation:CheckedContinuation<Void,Never>) in w.writer.finishWriting{continuation.resume()}};guard w.writer.status == .completed else{throw OnlineAudioSession.failure("Audio encoder fixture failed")}}
  let a=try Data(contentsOf:remote.url),b=try Data(contentsOf:mic.url)
  func mp4(_ bytes:Data)->Bool{bytes.count>=16&&bytes.count<=2*1024*1024&&String(data:bytes.subdata(in:4..<8),encoding:.ascii)=="ftyp"}
  return ["independentAAC":mp4(a)&&mp4(b)&&a != b,"parity":remote.index==1&&mic.index==0,"sharedClock":remote.startMs==mic.startMs&&remote.durationMs==mic.durationMs,"bounded":a.count<=2*1024*1024&&b.count<=2*1024*1024]
 }
}
