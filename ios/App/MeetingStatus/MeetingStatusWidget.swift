import ActivityKit
import WidgetKit
import SwiftUI
import UIKit

@main
struct MeetingStatusBundle:WidgetBundle{
 var body:some Widget{MeetingStatusWidget()}
}
struct MeetingStatusWidget:Widget {
 private let openURL=URL(string:"co.societyofmind.notebooks://recording")!
 @ViewBuilder private func timer(_ state:MeetingLiveAttributes.ContentState)->some View{
  if state.recording{Text(state.timerStart,style:.timer).monospacedDigit()}
  else{Text(String(format:"%02d:%02d",state.elapsedSeconds/60,state.elapsedSeconds%60)).monospacedDigit()}
 }
 @ViewBuilder private func status(_ context:ActivityViewContext<MeetingLiveAttributes>)->some View{
  if #available(iOS 16.2,*),context.isStale{Text("Check recording in Notebooks").font(.caption)}
  else{Text(context.state.recording ? "Recording":"Paused").font(.headline)}
 }
 var body:some WidgetConfiguration{
  ActivityConfiguration(for:MeetingLiveAttributes.self){context in
   HStack(spacing:12){Image(systemName:"mic.fill").foregroundColor(.red);VStack(alignment:.leading){status(context);Text("Open Notebooks to pause or stop").font(.caption)};Spacer();timer(context.state)}
    .padding().activityBackgroundTint(Color(.secondarySystemBackground)).activitySystemActionForegroundColor(.primary).widgetURL(openURL)
  } dynamicIsland:{context in
   DynamicIsland(expanded:{
    DynamicIslandExpandedRegion(.leading){Image(systemName:"mic.fill").foregroundColor(.red)}
    DynamicIslandExpandedRegion(.trailing){timer(context.state)}
    DynamicIslandExpandedRegion(.bottom){status(context);Text("Tap to open Notebooks").font(.caption)}
   },compactLeading:{Image(systemName:"mic.fill").foregroundColor(.red)},
     compactTrailing:{timer(context.state)},
     minimal:{Image(systemName:"mic.fill").foregroundColor(.red)})
    .widgetURL(openURL)
  }
 }
}
