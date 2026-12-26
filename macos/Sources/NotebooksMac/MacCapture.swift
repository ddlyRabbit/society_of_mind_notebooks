import AppKit
import AVFoundation
@MainActor final class MacCapture{
 static let methods=["probe","start","invalidate","pause","resume","stop","status","readChunk","purge","setFloatingTimer","onlineCapability","selectOnlineSource"]
 private let recorder=MeetingRecorder.shared;private var epoch=0;private let surface=RecordingFloatingSurface();private var online:Any?,onlineStarting=false;weak var window:NSWindow?
 @available(macOS 15.0,*) private func onlineCoordinator()->MacOnlineCoordinator{if let value=online as? MacOnlineCoordinator{return value};let value=MacOnlineCoordinator();online=value;return value}
 func invalidate(){epoch+=1;surface.end();recorder.invalidate();if #available(macOS 15.0,*){(online as? MacOnlineCoordinator)?.invalidate()}}
 private func show(_ s:String,_ i:String){surface.bind(status:{[weak self] in try? self?.recorder.status(scope:s,id:i)},pause:{[weak self] in guard let self else{return};do{let info=try self.recorder.status(scope:s,id:i);if info["state"] as? String=="paused"{NSApp.activate(ignoringOtherApps:true);return};try self.recorder.pause(s,i)}catch{self.surface.end()}},stop:{[weak self] in guard let self else{return};do{try self.recorder.stop(s,i)}catch{};self.surface.end()})}
 @available(macOS 15.0,*) private func showOnline(_ c:MacOnlineCoordinator,_ scope:String,_ id:String){
 surface.bind(status:{try? c.status(scope,id)},pause:{do{let info=try c.status(scope,id);if info["state"] as? String=="paused"{NSApp.activate(ignoringOtherApps:true);return};Task{try? await c.pause(scope,id)}}catch{}},stop:{Task{try? await c.stop(scope,id)}})
 }
 func call(_ method:String,_ a:[String:Any],_ reply:@escaping Reply){
  if method=="onlineCapability"{if #available(macOS 15.0,*){reply(["supported":true,"selectedApp":true,"microphoneOptional":true,"source":"digital-app-audio"],nil)}else{reply(["supported":false,"reason":"Selected-app online audio requires macOS 15 or newer. Import permitted audio or use the microphone where allowed."],nil)};return}
  if method=="selectOnlineSource"{if #available(macOS 15.0,*){guard !recorder.busy,!onlineStarting else{reply(nil,"Stop the current recording first");return};onlineCoordinator().choose(window:window,reply:reply)}else{reply(nil,"Selected-app online audio unavailable on this macOS version")};return}

  if method=="probe"{reply(["available":true,"background":true,"persistentTimer":"floating-panel"],nil);return}
  if method=="setFloatingTimer"{guard let value=a["enabled"] as? Bool else{reply(nil,"Invalid timer preference");return};surface.setEnabled(value);reply([:],nil);return}
  if method=="invalidate"{invalidate();reply([:],nil);return}
  do{
   guard let s=a["scope"] as? String,let i=a["id"] as? String,MeetingRecorder.valid(s,i) else{throw MeetingRecorder.failure("Invalid recording identity")}
   if method=="start",a["mode"] as? String=="online"{
    guard #available(macOS 15.0,*) else{throw MeetingRecorder.failure("Selected-app online audio requires macOS 15 or newer")}
    guard a["consent"] as? Bool==true,NSApp.isActive,!recorder.busy,!onlineStarting,let token=a["sourceToken"] as? String,let microphone=a["microphone"] as? Bool else{throw MeetingRecorder.failure("Confirm the selected digital audio source first")}
    let c=onlineCoordinator();guard !c.busy else{throw MeetingRecorder.failure("Another recording is active")};onlineStarting=true;epoch+=1;let request=epoch
    Task{@MainActor in defer{self.onlineStarting=false};do{try await c.start(scope:s,id:i,token:token,microphone:microphone);guard self.epoch==request else{c.invalidate();reply(nil,"Recording authorization changed");return};self.showOnline(c,s,i);reply(["state":"recording","mode":"online"],nil)}catch{reply(nil,error.localizedDescription)}};return
   }
   if #available(macOS 15.0,*),["status","readChunk","pause","resume","stop","purge"].contains(method){
    let c=onlineCoordinator();if c.contains(s,i){
     switch method{
     case "status":reply(try c.status(s,i),nil);return
     case "readChunk":guard let index=a["index"] as? Int else{throw MeetingRecorder.failure("Invalid online audio chunk")};reply(["base64":try c.chunk(s,i,index).base64EncodedString()],nil);return
     case "purge":guard a["confirmed"] as? Bool==true else{throw MeetingRecorder.failure("Confirm deletion")};try c.purge(s,i);reply([:],nil);return
     default:Task{@MainActor in do{if method=="pause"{try await c.pause(s,i)}else if method=="resume"{try await c.resume(s,i)}else{try await c.stop(s,i);self.surface.end()};self.surface.refresh();reply([:],nil)}catch{reply(nil,error.localizedDescription)}};return
     }
    }
   }
   switch method{
   case "start":
    guard (a["mode"] as? String ?? "in-person") == "in-person",a["consent"] as? Bool==true,NSApp.isActive,!recorder.busy,!onlineStarting else{throw MeetingRecorder.failure("Start from visible consent screen")}
    if #available(macOS 15.0,*),onlineCoordinator().busy{throw MeetingRecorder.failure("Another recording is active")}
    recorder.busy=true;epoch+=1;let request=epoch
    AVCaptureDevice.requestAccess(for:.audio){allowed in DispatchQueue.main.async{do{guard self.epoch==request else{reply(nil,"Recording authorization changed");return};guard allowed,NSApp.isActive else{throw MeetingRecorder.failure("Microphone permission denied")};try self.recorder.start(scope:s,id:i);self.show(s,i);reply(["state":"recording"],nil)}catch{self.recorder.failedStart();reply(nil,error.localizedDescription)}}};return
   case "status":reply(try recorder.status(scope:s,id:i),nil);return
   case "readChunk":guard let index=a["index"] as? Int else{throw MeetingRecorder.failure("Invalid chunk")};reply(["base64":try recorder.chunk(scope:s,id:i,index:index).base64EncodedString()],nil);return
   case "pause":try recorder.pause(s,i);surface.refresh()
   case "resume":try recorder.resume(s,i);surface.refresh()
   case "stop":try recorder.stop(s,i);surface.end()
   case "purge":guard a["confirmed"] as? Bool==true else{throw MeetingRecorder.failure("Confirm deletion")};try recorder.purge(scope:s,id:i)
   default:throw MeetingRecorder.failure("Invalid recording command")
   };reply([:],nil)
  }catch{reply(nil,error.localizedDescription)}
 }
}
