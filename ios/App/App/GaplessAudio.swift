import Foundation
import AVFoundation

/// Turns whatever the microphone gives into 16 kHz mono AAC files of 15 seconds. One sample is the last
/// of a file and the next is the first of the following one, so nothing is lost between them.
/// Everything here runs on one serial queue.
final class GaplessAudioFiles {
    struct Piece { let url:URL,startFrame:Int64,frames:Int }
    static let rate=16000.0
    enum Failure:Error{case format,conversion}
    private let folder:URL,perFile:Int,limit:Int64
    private let output=AVAudioFormat(commonFormat:.pcmFormatFloat32,sampleRate:rate,channels:1,interleaved:false)!
    private var converter:AVAudioConverter?,file:AVAudioFile?,inFile=0,made=0
    /// Frames since the recording began. Time without a microphone is counted, so files keep their place in the meeting; a pause is not.
    private(set) var position:Int64
    private(set) var recorded:Int64=0
    var onPiece:((Piece)->Void)?
    init(folder:URL,position:Int64,made:Int,seconds:Int=15,limit:Int64 = .max){self.folder=folder;self.position=position;self.made=made;perFile=seconds*Int(Self.rate);self.limit=limit}
    var current:URL{folder.appendingPathComponent("current.tmp.m4a")}

    func append(_ buffer:AVAudioPCMBuffer)throws{
        guard buffer.frameLength>0 else{return}
        if converter==nil||converter!.inputFormat != buffer.format{
            // A headset came or went: finish what the old converter still holds, then follow the new format.
            try drain()
            guard let next=AVAudioConverter(from:buffer.format,to:output) else{throw Failure.format}
            next.sampleRateConverterQuality=AVAudioQuality.high.rawValue
            converter=next
        }
        try convert(buffer)
    }
    private func convert(_ buffer:AVAudioPCMBuffer?)throws{
        guard let converter else{return}
        let room=AVAudioFrameCount(Double(buffer?.frameLength ?? 4096)*Self.rate/converter.inputFormat.sampleRate)+4096
        var given=false
        while true{
            guard let out=AVAudioPCMBuffer(pcmFormat:output,frameCapacity:room) else{throw Failure.format}
            var problem:NSError?
            let status=converter.convert(to:out,error:&problem){_,state in
                if !given,let buffer{given=true;state.pointee = .haveData;return buffer}
                state.pointee=buffer==nil ? .endOfStream : .noDataNow;return nil
            }
            if status == .error{throw problem ?? Failure.conversion}
            if out.frameLength>0{try write(out)}
            if status != .haveData{return}
        }
    }
    private func drain()throws{try convert(nil);converter=nil}
    private func write(_ buffer:AVAudioPCMBuffer)throws{
        var from=0,total=Int(buffer.frameLength)
        if position+Int64(total)>limit{total=max(0,Int(limit-position))}
        while from<total{
            if file==nil{
                try? FileManager.default.removeItem(at:current)
                file=try AVAudioFile(forWriting:current,settings:[AVFormatIDKey:Int(kAudioFormatMPEG4AAC),AVSampleRateKey:Self.rate,AVNumberOfChannelsKey:1,AVEncoderBitRateKey:48000,AVEncoderAudioQualityKey:AVAudioQuality.high.rawValue],commonFormat:.pcmFormatFloat32,interleaved:false)
                inFile=0
            }
            let count=min(total-from,perFile-inFile)
            guard let part=AVAudioPCMBuffer(pcmFormat:output,frameCapacity:AVAudioFrameCount(count)) else{throw Failure.format}
            part.floatChannelData![0].update(from:buffer.floatChannelData![0]+from,count:count);part.frameLength=AVAudioFrameCount(count)
            try file!.write(from:part)
            from+=count;inFile+=count;position+=Int64(count);recorded+=Int64(count)
            if inFile>=perFile{try close()}
        }
    }
    private func close()throws{
        guard file != nil else{return}
        file=nil // AVAudioFile writes the end of the file when it is let go.
        guard inFile>0 else{return}
        let done=folder.appendingPathComponent("closed-\(made).tmp.m4a");try? FileManager.default.removeItem(at:done)
        try FileManager.default.moveItem(at:current,to:done)
        let piece=Piece(url:done,startFrame:position-Int64(inFile),frames:inFile);made+=1;inFile=0
        onPiece?(piece)
    }
    /// The last, shorter file. After this, `append` starts a new one at `moveTo`.
    func finish()throws{try drain();try close()}
    func move(to frame:Int64){position=max(position,frame)}
}
