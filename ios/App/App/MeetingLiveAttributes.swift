import Foundation
import ActivityKit
import AppIntents

@available(iOS 16.1, *)
struct MeetingLiveAttributes:ActivityAttributes {
 struct ContentState:Codable,Hashable {
  var recording:Bool
  var elapsedSeconds:Int
  var timerStart:Date
 }
 // Random non-identifying token, never notebook title/account/id.
 let activityID:UUID
}

/// What the buttons on the lock screen do. Only the app sets it; the system runs the buttons inside the app.
@MainActor enum RecordingControls{static var act:((String)throws->Void)?}

@available(iOS 17.0, *)
struct RecordingButtonIntent:LiveActivityIntent {
 static var title:LocalizedStringResource="Recording"
 static var isDiscoverable=false
 @Parameter(title:"Action") var action:String
 init(){}
 init(_ action:String){self.action=action}
 func perform() async throws -> some IntentResult{
  let action=action
  try await MainActor.run{try RecordingControls.act?(action)}
  return .result()
 }
}
/// Going on needs the microphone while the app is not on screen. iOS 18 allows that to this kind of button only.
@available(iOS 18.0, *)
struct ResumeRecordingIntent:AudioRecordingIntent,LiveActivityIntent {
 static var title:LocalizedStringResource="Resume recording"
 static var isDiscoverable=false
 init(){}
 func perform() async throws -> some IntentResult{
  try await MainActor.run{try RecordingControls.act?("resume")}
  return .result()
 }
}
