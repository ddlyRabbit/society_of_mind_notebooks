import Foundation
import ActivityKit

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
