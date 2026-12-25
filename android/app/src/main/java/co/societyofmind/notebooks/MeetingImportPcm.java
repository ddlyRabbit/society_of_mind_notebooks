package co.societyofmind.notebooks;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;

/** Bounded format conversion with a continuous integer resampling phase.
 * Each finished piece is an independent mono 16kHz PCM WAV, at most 15 s.
 * No allocation scales with recording length. */
final class MeetingImportPcm {
    static final int RATE=16000, CHUNK_FRAMES=RATE*15;
    static final long MAX_DURATION_MS=90L*60*1000, MAX_FRAMES=RATE*MAX_DURATION_MS/1000;
    interface Sink { void chunk(byte[] bytes,long startMs,long durationMs) throws Exception; }
    private final Sink sink;
    private final short[] chunk=new short[CHUNK_FRAMES];
    private int length,rate,phase;
    private long emitted,segmentFrames,segmentStartUs,weighted;
    private boolean initialized;
    MeetingImportPcm(Sink sink){this.sink=sink;}
    void beginSegment(int inputRate,long startUs)throws Exception{
        if(inputRate<8000||inputRate>192000||startUs<0||startUs>MAX_DURATION_MS*1000)throw new IllegalArgumentException("Invalid imported audio format or timing");
        if(initialized)flush();
        rate=inputRate;segmentStartUs=startUs;segmentFrames=0;phase=0;weighted=0;initialized=true;
    }
    /** Push a signed PCM16 mono sample. Box-filter input frames for downsampling,
     * maintaining sample count and phase across arbitrary MediaCodec buffers. */
    void sample(int value)throws Exception{
        if(!initialized||value<-32768||value>32767)throw new IllegalArgumentException("Invalid PCM sample");
        int remaining=RATE;
        while(remaining>0){
            int take=Math.min(remaining,rate-phase);
            weighted+=(long)value*take;phase+=take;remaining-=take;
            if(phase==rate){emit((int)Math.round((double)weighted/rate));phase=0;weighted=0;}
        }
    }
    long consume(ByteBuffer input,int channels,boolean floating)throws Exception{
        if(channels<1||channels>8)throw new IllegalArgumentException("Unsupported channel count");
        int frameBytes=channels*(floating?4:2);
        if(input.remaining()%frameBytes!=0)throw new IllegalArgumentException("Malformed PCM output");
        input.order(ByteOrder.LITTLE_ENDIAN);long frames=input.remaining()/frameBytes;
        for(long i=0;i<frames;i++){
            long sum=0;
            for(int c=0;c<channels;c++){
                if(floating){float x=input.getFloat();if(!Float.isFinite(x))throw new IllegalArgumentException("Invalid PCM float");x=Math.max(-1,Math.min(1,x));sum+=Math.round(x*(x<0?32768:32767));}
                else sum+=input.getShort();
            }sample((int)Math.round((double)sum/channels));
        }return frames;
    }
    private void emit(int value)throws Exception{
        if(emitted>=MAX_FRAMES || segmentStartUs+(segmentFrames+1)*1000000L/RATE>MAX_DURATION_MS*1000)
            throw new IllegalArgumentException("Recording exceeds 90 minutes");
        chunk[length++]=(short)Math.max(-32768,Math.min(32767,value));segmentFrames++;emitted++;
        if(length==CHUNK_FRAMES)flush();
    }
    void finish()throws Exception{if(initialized)flush();initialized=false;}
    long emittedFrames(){return emitted;}
    private void flush()throws Exception{
        if(length==0)return;
        long from=segmentStartUs+(segmentFrames-length)*1000000L/RATE;
        long start=(from+500)/1000, duration=Math.max(1,(length*1000L+RATE/2)/RATE);
        if(start+duration>MAX_DURATION_MS+1)throw new IllegalArgumentException("Recording exceeds 90 minutes");
        ByteBuffer out=ByteBuffer.allocate(44+2*length).order(ByteOrder.LITTLE_ENDIAN);
        tag(out,"RIFF");out.putInt(36+2*length);tag(out,"WAVE");tag(out,"fmt ");out.putInt(16);out.putShort((short)1);out.putShort((short)1);
        out.putInt(RATE);out.putInt(RATE*2);out.putShort((short)2);out.putShort((short)16);tag(out,"data");out.putInt(length*2);
        for(int i=0;i<length;i++)out.putShort(chunk[i]);
        sink.chunk(out.array(),start,duration);length=0;
    }
    private static void tag(ByteBuffer out,String ascii){for(int i=0;i<ascii.length();i++)out.put((byte)ascii.charAt(i));}
}
