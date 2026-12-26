import Foundation
import AVFoundation
import CryptoKit
// Ordinary native synthetic codec fixture; does not record the microphone or
// access another app, account, or real user recording.
enum MeetingAudioImportSmoke {
 static func run()throws->[String:Bool]{
  let fm=FileManager.default,dir=fm.temporaryDirectory.appendingPathComponent("som-audio-import-"+UUID().uuidString,isDirectory:true)
  try fm.createDirectory(at:dir,withIntermediateDirectories:false);defer{try? fm.removeItem(at:dir)}
  let url=dir.appendingPathComponent("synthetic-61-minutes.m4a"),rate=16000.0,seconds=61*60
  guard let format=AVAudioFormat(commonFormat:.pcmFormatFloat32,sampleRate:rate,channels:1,interleaved:false),let pcm=AVAudioPCMBuffer(pcmFormat:format,frameCapacity:16000),let samples=pcm.floatChannelData else{throw NSError(domain:"Audio fixture",code:1)}
  pcm.frameLength=16000
  for i in 0..<16000{samples[0][i]=Float(sin(Double(i)*2*Double.pi*440/rate)*0.04)}
  // Writer goes out of scope before use: the AAC container must be finalized.
  do{let writer=try AVAudioFile(forWriting:url,settings:[AVFormatIDKey:kAudioFormatMPEG4AAC,AVSampleRateKey:rate,AVNumberOfChannelsKey:1,AVEncoderBitRateKey:32000],commonFormat:.pcmFormatFloat32,interleaved:false);for _ in 0..<seconds{try writer.write(from:pcm)}}
  func digest()throws->String{let handle=try FileHandle(forReadingFrom:url);defer{try? handle.close()};var hash=SHA256();while let d=try handle.read(upToCount:65536),!d.isEmpty{hash.update(data:d)};return hash.finalize().map{String(format:"%02x",$0)}.joined()}
  let hash=try digest(),source=AppleMeetingAudioImport(),scope=String(repeating:"a",count:64),meta=try source.open(url:url,scope:scope,requireSecurityScope:false)
  guard let token=meta["token"] as? String,let frames=meta["outputFrames"] as? Int64 else{throw NSError(domain:"Audio fixture",code:2)}
  let count=Int((frames+239999)/240000);var actualFrames:Int64=0,sequence=true,nonzero=false,wrongScope=false
  do{_ = try source.next(token:token,scope:String(repeating:"b",count:64),index:0)}catch{wrongScope=true}
  for i in 0..<count{
   let r=try source.next(token:token,scope:scope,index:i)
   guard let n=r["frames"] as? Int,let b=r["base64"] as? String,let d=Data(base64Encoded:b),d.count==44+2*n,d.starts(with:Data("RIFF".utf8)) else{throw NSError(domain:"Audio fixture",code:3)}
   sequence = sequence && r["index"] as? Int==i && r["startMs"] as? Int==Int((Double(actualFrames)/16).rounded()) && r["done"] as? Bool==(i==count-1)
   nonzero = nonzero || d.dropFirst(44).contains(where:{$0 != 0});actualFrames+=Int64(n)
  }
  source.close(token:token,scope:scope);var closed=false
  do{_ = try source.next(token:token,scope:scope,index:0)}catch{closed=true}
  return ["oneHour":frames>=Int64(3600*16000),"wholeTimeline":actualFrames==frames && count>=240,"chunkSequence":sequence,"nonSilent":nonzero,"wrongScopeRejected":wrongScope,"closedRejected":closed,"originalUnchanged":try digest()==hash]
 }
}
