import Foundation
import UIKit
import ActivityKit

/// Local-only system activity. No push token, no server, no simulated
/// overlay or arbitrary cross-app window. Generic elapsed recording status.
@MainActor final class MeetingLiveSurface {
 static let shared=MeetingLiveSurface()
 private var driver:Any?,currentStatus:(()->[String:Any]?)?,enabled=true
 var active:Bool{if #available(iOS 16.1,*){return (driver as? MeetingActivityDriver)?.active==true};return false}
 var available:Bool{if #available(iOS 16.1,*){return ActivityAuthorizationInfo().areActivitiesEnabled};return false}
 func clearStale(){if #available(iOS 16.1,*),driver==nil{Task{for a in Activity<MeetingLiveAttributes>.activities{await a.end(using:nil,dismissalPolicy:.immediate)}}}}
 func setEnabled(_ value:Bool){enabled=value;if !value{dismiss()}else if let status=currentStatus,UIApplication.shared.applicationState == .active{bind(status)}}
 func bind(_ status:@escaping()->[String:Any]?){currentStatus=status;guard enabled,available,UIApplication.shared.applicationState == .active else{return}
  if #available(iOS 16.1,*){dismiss();let d=MeetingActivityDriver(status:status);driver=d;d.begin()}
 }
 func refresh(){if #available(iOS 16.1,*){(driver as? MeetingActivityDriver)?.refresh()}}
 private func dismiss(){if #available(iOS 16.1,*){(driver as? MeetingActivityDriver)?.finish()};driver=nil}
 func end(){dismiss();currentStatus=nil}
}
@available(iOS 16.1,*)
@MainActor private final class MeetingActivityDriver{
 private var activity:Activity<MeetingLiveAttributes>?,timer:Timer?,status:()->[String:Any]?,ending=false
 var active:Bool{guard let a=activity else{return false};if a.activityState == .active{return true};if #available(iOS 16.2,*){return a.activityState == .stale};return false}
 init(status:@escaping()->[String:Any]?){self.status=status}
 private func state()->MeetingLiveAttributes.ContentState?{
  guard let current=status(),let phase=current["state"] as? String,["recording","paused"].contains(phase) else{return nil}
  let seconds=max(0,min(8*3600,(current["recordedMs"] as? Int ?? current["elapsedMs"] as? Int ?? 0)/1000))
  return .init(recording:phase=="recording",elapsedSeconds:seconds,timerStart:Date().addingTimeInterval(-Double(seconds)))
 }
 func begin(){
  guard let initial=state(),ActivityAuthorizationInfo().areActivitiesEnabled else{return}
  do{
   if #available(iOS 16.2,*){activity=try Activity.request(attributes:MeetingLiveAttributes(activityID:UUID()),content:ActivityContent(state:initial,staleDate:Date().addingTimeInterval(45)),pushType:nil)}
   else{activity=try Activity.request(attributes:MeetingLiveAttributes(activityID:UUID()),contentState:initial,pushType:nil)}
  }catch{return}
  let timer=Timer(timeInterval:15,repeats:true){[weak self] _ in DispatchQueue.main.async{self?.refresh()}};self.timer=timer;RunLoop.main.add(timer,forMode:.common)
 }
 func refresh(){guard !ending,let a=activity else{return};guard let current=state() else{finish();return}
  // While paused the app may sleep, and paused stays true.
  Task{if #available(iOS 16.2,*){await a.update(ActivityContent(state:current,staleDate:current.recording ? Date().addingTimeInterval(45):nil))}else{await a.update(using:current)}}
 }
 func finish(){guard !ending else{return};ending=true;timer?.invalidate();timer=nil;let a=activity;activity=nil
  if let a{Task{if #available(iOS 16.2,*){await a.end(nil,dismissalPolicy:.immediate)}else{await a.end(using:nil,dismissalPolicy:.immediate)}}}
 }
}
