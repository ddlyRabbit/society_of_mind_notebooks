// swiftc -parse-as-library ios/App/App/GaplessAudio.swift tests/ios-gapless.swift -o /tmp/gapless && /tmp/gapless
// Forty seconds of one steady tone in uneven pieces, with the microphone changing halfway. Nothing may be missing between files.
import Foundation
import AVFoundation

@main struct GaplessTest {
    static func main()throws{
        let folder=FileManager.default.temporaryDirectory.appendingPathComponent("gapless-"+UUID().uuidString);try FileManager.default.createDirectory(at:folder,withIntermediateDirectories:true)
        defer{try? FileManager.default.removeItem(at:folder)}
        var pieces:[GaplessAudioFiles.Piece]=[];let files=GaplessAudioFiles(folder:folder,position:0,made:0);files.onPiece={pieces.append($0)}
        var time=0.0
        for (rate,channels,until) in [(48000.0,1,20.0),(24000.0,2,40.0)]{
            let format=AVAudioFormat(standardFormatWithSampleRate:rate,channels:AVAudioChannelCount(channels))!
            while time<until-1e-9{
                let n=min([4800,4410,1023,2048].randomElement()!,Int(((until-time)*rate).rounded())),b=AVAudioPCMBuffer(pcmFormat:format,frameCapacity:AVAudioFrameCount(n))!;b.frameLength=AVAudioFrameCount(n)
                for c in 0..<channels{for i in 0..<n{b.floatChannelData![c][i]=Float(0.5*sin(2 * .pi*440*(time+Double(i)/rate)))}}
                try files.append(b);time+=Double(n)/rate
            }
        }
        try files.finish()
        precondition(pieces.count==3,"files: \(pieces.count)")
        var next:Int64=0,all:[Float]=[],joins:[Int]=[]
        for p in pieces{
            precondition(p.startFrame==next,"file starts at \(p.startFrame), the last ended at \(next)");next+=Int64(p.frames)
            let f=try AVAudioFile(forReading:p.url);precondition(f.fileFormat.sampleRate==16000&&f.fileFormat.channelCount==1)
            precondition(abs(Int(f.length)-p.frames)<=1024,"written \(p.frames), read \(f.length)")
            let b=AVAudioPCMBuffer(pcmFormat:f.processingFormat,frameCapacity:AVAudioFrameCount(f.length))!;try f.read(into:b)
            let samples=Array(UnsafeBufferPointer(start:b.floatChannelData![0],count:min(p.frames,Int(b.frameLength))));all+=samples;joins.append(all.count)
        }
        precondition(abs(Int(next)-640000)<200,"frames \(next)")
        for j in joins.dropLast(){
            let part=all[(j-80)..<(j+80)],level=sqrt(part.reduce(0){$0+$1*$1}/160)
            print("join at",Double(j)/16000,"level",level);precondition(level>0.28&&level<0.42,"a gap at the join")
        }
        // Ten seconds without a microphone: the next file takes its place ten seconds later.
        files.move(to:next+160000);let b=AVAudioPCMBuffer(pcmFormat:AVAudioFormat(standardFormatWithSampleRate:48000,channels:1)!,frameCapacity:48000)!;b.frameLength=48000
        try files.append(b);try files.finish();precondition(pieces[3].startFrame==next+160000,"after ten seconds without a microphone")
        print("PASS no sample is lost between files, across a change of microphone or without one for a while")
    }
}
