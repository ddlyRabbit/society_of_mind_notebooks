import ActivityKit
import WidgetKit
import SwiftUI
import UIKit
import AppIntents

@main
struct MeetingStatusBundle:WidgetBundle{
 var body:some Widget{MeetingStatusWidget()}
}
struct MeetingStatusWidget:Widget {
 private let openURL=URL(string:"co.societyofmind.notebooks://recording")!
 private let red=Color(red:0.86,green:0.2,blue:0.2)
 @ViewBuilder private func timer(_ state:MeetingLiveAttributes.ContentState)->some View{
  if state.recording{Text(state.timerStart,style:.timer).monospacedDigit()}
  else{Text(clock(state.elapsedSeconds)).monospacedDigit()}
 }
 private func clock(_ s:Int)->String{s<3600 ? String(format:"%d:%02d",s/60,s%60) : String(format:"%d:%02d:%02d",s/3600,s%3600/60,s%60)}
 private func mark(_ state:MeetingLiveAttributes.ContentState)->some View{
  Image(systemName:state.recording ? "waveform":"pause.fill").foregroundColor(state.recording ? red:.secondary).accessibilityLabel(state.recording ? "Recording":"Paused")
 }
 private func label(_ context:ActivityViewContext<MeetingLiveAttributes>)->String{
  if #available(iOS 16.2,*),context.isStale{return "Open Notebooks"}
  return context.state.recording ? "Recording":"Paused"
 }
 /// Pause or resume, and stop. Before iOS 17 a tap opens the app, which has the same buttons.
 @ViewBuilder private func controls(_ state:MeetingLiveAttributes.ContentState)->some View{
  if #available(iOS 17.0,*){
   HStack(spacing:10){
    if state.recording{Button(intent:RecordingButtonIntent("pause")){face("pause.fill")}.accessibilityLabel("Pause")}
    else if #available(iOS 18.0,*){Button(intent:ResumeRecordingIntent()){face("mic.fill")}.accessibilityLabel("Resume")}
    Button(intent:RecordingButtonIntent("stop")){face("stop.fill").foregroundStyle(red)}.accessibilityLabel("Stop")
   }.buttonStyle(.plain)
  }
 }
 private func face(_ name:String)->some View{Image(systemName:name).font(.system(size:17,weight:.semibold)).frame(width:44,height:44).background(Circle().fill(.quaternary))}
 var body:some WidgetConfiguration{
  ActivityConfiguration(for:MeetingLiveAttributes.self){context in
   HStack(spacing:12){
    mark(context.state).font(.title2)
    VStack(alignment:.leading,spacing:2){Text(label(context)).font(.subheadline).foregroundStyle(.secondary);timer(context.state).font(.title2.weight(.semibold))}
    Spacer(minLength:8)
    controls(context.state)
   }.padding(16).activityBackgroundTint(Color(.secondarySystemBackground)).activitySystemActionForegroundColor(.primary).widgetURL(openURL)
  } dynamicIsland:{context in
   DynamicIsland(expanded:{
    DynamicIslandExpandedRegion(.leading){HStack(spacing:8){mark(context.state);Text(label(context)).font(.subheadline)}.padding(.leading,6)}
    DynamicIslandExpandedRegion(.trailing){timer(context.state).font(.headline).multilineTextAlignment(.trailing).padding(.trailing,6)}
    DynamicIslandExpandedRegion(.bottom){controls(context.state)}
   },compactLeading:{mark(context.state)},
     compactTrailing:{timer(context.state).frame(maxWidth:56).multilineTextAlignment(.trailing)},
     minimal:{mark(context.state)})
    .widgetURL(openURL)
  }
 }
}
