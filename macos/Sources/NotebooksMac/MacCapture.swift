import AppKit
import AVFoundation
final class MacCapture{
 static let methods=["probe","start","invalidate","pause","resume","stop","status","readChunk","purge"]
 private let recorder=MeetingRecorder.shared;private var epoch=0
 func invalidate(){epoch+=1;recorder.invalidate()}
 func call(_ method:String,_ a:[String:Any],_ reply:@escaping Reply){
  if method=="probe"{reply(["available":true,"background":true],nil);return}
  if method=="invalidate"{invalidate();reply([:],nil);return}
  do{
   guard let s=a["scope"] as? String,let i=a["id"] as? String,MeetingRecorder.valid(s,i) else{throw MeetingRecorder.failure("Invalid recording identity")}
   switch method{
   case "start":
    guard a["consent"] as? Bool==true,NSApp.isActive,!recorder.busy else{throw MeetingRecorder.failure("Start from visible consent screen")}
    recorder.busy=true;epoch+=1;let request=epoch
    AVCaptureDevice.requestAccess(for:.audio){allowed in DispatchQueue.main.async{do{guard self.epoch==request else{reply(nil,"Recording authorization changed");return};guard allowed,NSApp.isActive else{throw MeetingRecorder.failure("Microphone permission denied")};try self.recorder.start(scope:s,id:i);reply(["state":"recording"],nil)}catch{self.recorder.failedStart();reply(nil,error.localizedDescription)}}};return
   case "status":reply(try recorder.status(scope:s,id:i),nil);return
   case "readChunk":guard let index=a["index"] as? Int else{throw MeetingRecorder.failure("Invalid chunk")};reply(["base64":try recorder.chunk(scope:s,id:i,index:index).base64EncodedString()],nil);return
   case "pause":try recorder.pause(s,i)
   case "resume":try recorder.resume(s,i)
   case "stop":try recorder.stop(s,i)
   case "purge":guard a["confirmed"] as? Bool==true else{throw MeetingRecorder.failure("Confirm deletion")};try recorder.purge(scope:s,id:i)
   default:throw MeetingRecorder.failure("Invalid recording command")
   };reply([:],nil)
  }catch{reply(nil,error.localizedDescription)}
 }
}
