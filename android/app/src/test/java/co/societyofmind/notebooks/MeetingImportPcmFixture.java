package co.societyofmind.notebooks;

import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.concurrent.atomic.AtomicInteger;

/** Real streaming converter with bounded synthetic inputs, no Android stubs. */
public final class MeetingImportPcmFixture {
    private static void eq(long expected,long actual){if(expected!=actual)throw new AssertionError(expected+" != "+actual);}
    private static void yes(boolean ok){if(!ok)throw new AssertionError("Fixture rejected");}
    public static void verifyAll()throws Exception{
        AtomicInteger chunks=new AtomicInteger();long[] expectedStart={0};
        MeetingImportPcm converter=new MeetingImportPcm((bytes,start,duration)->{
            eq(expectedStart[0],start);eq(15000,duration);eq(44+480000,bytes.length);
            ByteBuffer v=ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);eq(16000,v.getInt(24));eq(480000,v.getInt(40));eq(1234,v.getShort(44));expectedStart[0]+=duration;chunks.incrementAndGet();
        });
        converter.beginSegment(16000,0);
        // 90 minute actual converter: 360 independent chunks, discard each
        // after validation, no full-file sample storage.
        for(long i=0;i<MeetingImportPcm.MAX_FRAMES;i++)converter.sample(1234);
        converter.finish();eq(360,chunks.get());eq(5400000,expectedStart[0]);
        converter.beginSegment(16000,0);boolean bounded=false;try{converter.sample(1);}catch(IllegalArgumentException e){bounded=true;}yes(bounded);
        int[] seen={0};MeetingImportPcm stereo=new MeetingImportPcm((bytes,start,duration)->{
            ByteBuffer v=ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
            if(seen[0]++==0){eq(0,start);eq(1,duration);eq(46,bytes.length);eq(300,v.getShort(44));}
            else{eq(1000,start);eq(1,duration);eq(48,bytes.length);eq(80,v.getShort(44));eq(80,v.getShort(46));}
        });
        stereo.beginSegment(48000,0);ByteBuffer split=ByteBuffer.allocate(12).order(ByteOrder.LITTLE_ENDIAN);
        for(int i=0;i<3;i++)split.putShort((short)100).putShort((short)500);
        split.flip();ByteBuffer a=split.slice();a.limit(4);eq(1,stereo.consume(a,2,false));split.position(4);eq(2,stereo.consume(split.slice(),2,false));
        stereo.beginSegment(8000,1000000);stereo.sample(80);stereo.finish();eq(2,seen[0]);
        boolean invalid=false;try{stereo.beginSegment(48000,0);stereo.consume(ByteBuffer.allocate(3),2,false);}catch(IllegalArgumentException e){invalid=true;}yes(invalid);
        System.out.println("MeetingImportPcm fixture PASS: 90min/360 bounded chunks, stereo streaming, source gap, max cap");
    }
    public static void main(String[] args)throws Exception{verifyAll();}
}
