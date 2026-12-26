package co.societyofmind.notebooks;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;
import android.os.CancellationSignal;
import android.os.StatFs;
import android.os.SystemClock;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

/** Explicit read-only selected content URI; never creates a video decoder,
 * opens a network URL, retains the original URI, or reads whole-file PCM. */
final class MeetingAudioImport {
    static final long MAX_BYTES=1024L*1024*1024, MAX_MS=MeetingImportPcm.MAX_DURATION_MS;
    private static final ExecutorService worker=Executors.newSingleThreadExecutor();
    /** Android 9 can tell a sample's size before it is read; older versions only while reading. */
    private static long sampleSize(MediaExtractor extractor){return android.os.Build.VERSION.SDK_INT>=28?extractor.getSampleSize():0;}
    private static Job active;
    private static final class ImportFailure extends Exception {ImportFailure(String message){super(message);}}
    static boolean available(){return android.os.Build.VERSION.SDK_INT>=28;}
    static boolean anyActive(){synchronized(MeetingRecorderService.GUARD){return active!=null;}}
    static boolean isActive(String scope,String id){synchronized(MeetingRecorderService.GUARD){return active!=null&&active.scope.equals(scope)&&active.id.equals(id);}}
    private static final class Job{
        final Context context;final String scope,id;final File dir;final Uri uri;final JSONObject journal;
        final CancellationSignal signal=new CancellationSignal();volatile boolean cancelled;
        Job(Context c,String s,String i,File d,Uri u,JSONObject m){context=c.getApplicationContext();scope=s;id=i;dir=d;uri=u;journal=m;}
        void check(){if(cancelled)throw new IllegalStateException("Import cancelled; completed chunks retained");}
        void cancel(){cancelled=true;signal.cancel();}
    }
    static void start(Context context,String scope,String id,Uri uri)throws Exception{
        synchronized(MeetingRecorderService.GUARD){
            if(!available()||uri==null||!"content".equals(uri.getScheme()))throw new IllegalArgumentException("Choose a local audio file");
            if(MeetingRecorderService.anyLive())throw new IllegalStateException("Finish the active recording/import first");
            File dir=MeetingRecorderService.folder(context,scope,id);
            if(MeetingRecorderService.manifest(dir).exists()||new File(dir,"journal.json.bak").exists()||dir.exists())throw new IllegalStateException("Import identity already exists");
            if(!dir.mkdirs()&&!dir.isDirectory())throw new IllegalStateException("Cannot create private import storage");
            JSONObject m=new JSONObject().put("schema",1).put("scope",scope).put("id",id).put("state","starting").put("mode","imported").put("startedAt",System.currentTimeMillis()).put("elapsedMs",0).put("chunks",new JSONArray());
            MeetingRecorderService.save(dir,m);
            Job job=new Job(context,scope,id,dir,uri,m);active=job;
            try{worker.execute(()->run(job));}catch(RuntimeException e){active=null;m.put("state","interrupted");m.put("reason","Import worker unavailable");MeetingRecorderService.save(dir,m);throw e;}
        }
    }
    static void cancel(String scope,String id){
        Job job;synchronized(MeetingRecorderService.GUARD){job=active;if(job==null||scope!=null&&(!scope.equals(job.scope)||!id.equals(job.id)))return;job.cancelled=true;}
        // Signal outside journal lock. Provider open can block; no waiting on the UI.
        try{job.signal.cancel();}catch(RuntimeException ignored){}
    }
    private static void run(Job job){
        String state="stopped",reason="";
        try{decode(job);job.check();if(job.journal.getJSONArray("chunks").length()==0)throw new IllegalStateException("No audio decoded");}
        catch(Exception|LinkageError e){state="interrupted";reason=job.cancelled?"Import cancelled; completed audio retained":e instanceof ImportFailure?e.getMessage()+"; completed audio retained":"Could not decode selected audio; completed audio retained";}
        finally{
            synchronized(MeetingRecorderService.GUARD){try{
                if(job.cancelled){state="interrupted";reason="Import cancelled; completed audio retained";}
                job.journal.put("state",state);if(!reason.isEmpty())job.journal.put("reason",reason);MeetingRecorderService.save(job.dir,job.journal);
            }catch(Exception ignored){}finally{if(active==job)active=null;}}
        }
    }
    private static boolean allowedMime(String mime){
        return "audio/mp4a-latm".equals(mime)||"audio/mpeg".equals(mime)||"audio/raw".equals(mime)||"audio/flac".equals(mime)||"audio/opus".equals(mime)||"audio/vorbis".equals(mime);
    }
    private static void decode(Job job)throws Exception{
        job.check();
        try(AssetFileDescriptor afd=job.context.getContentResolver().openAssetFileDescriptor(job.uri,"r",job.signal)){
            if(afd==null)throw new ImportFailure("Cannot open selected recording");
            long length=afd.getLength(),offset=afd.getStartOffset();
            if(length==AssetFileDescriptor.UNKNOWN_LENGTH){long stat=afd.getParcelFileDescriptor().getStatSize();if(stat>offset)length=stat-offset;}
            if(length<1||length>MAX_BYTES||offset<0||offset>Long.MAX_VALUE-length)throw new ImportFailure("Use a local seekable audio file no larger than 1 GiB");
            MediaExtractor extractor=new MediaExtractor();
            try{
                extractor.setDataSource(afd.getFileDescriptor(),offset,length);job.check();
                int count=extractor.getTrackCount(),track=-1;
                if(count<1||count>64)throw new ImportFailure("Invalid recording tracks");
                MediaFormat format=null;
                for(int i=0;i<count;i++){
                    MediaFormat found=extractor.getTrackFormat(i);
                    String mime=found.getString(MediaFormat.KEY_MIME);
                    if(mime!=null&&mime.startsWith("audio/")){if(track>=0)throw new ImportFailure("Select a recording with one audio track");track=i;format=found;}
                }
                if(track<0||format==null||!allowedMime(format.getString(MediaFormat.KEY_MIME))||!format.containsKey(MediaFormat.KEY_DURATION))throw new ImportFailure("Unsupported audio codec or unknown duration");
                long duration=format.getLong(MediaFormat.KEY_DURATION);
                if(duration<=0||duration>MAX_MS*1000)throw new ImportFailure("Recording must be 90 minutes or shorter");
                if(new StatFs(job.dir.getAbsolutePath()).getAvailableBytes()<Math.min(MAX_MS,(duration+999)/1000)*32L+32L*1024*1024)
                    throw new ImportFailure("Insufficient private audio storage");
                synchronized(MeetingRecorderService.GUARD){job.check();job.journal.put("durationMs",(duration+500)/1000);MeetingRecorderService.save(job.dir,job.journal);}
                extractor.selectTrack(track); // Never select or decode the video track.
                String mime=format.getString(MediaFormat.KEY_MIME);
                if("audio/raw".equals(mime)){decodeRaw(job,extractor,format,duration);return;}
                MediaCodec codec=MediaCodec.createDecoderByType(mime);
                boolean started=false;
                try{
                    format.setInteger(MediaFormat.KEY_PCM_ENCODING,AudioFormat.ENCODING_PCM_16BIT);
                    codec.configure(format,null,null,0);codec.start();started=true;
                    decodeCodec(job,extractor,codec,duration);
                }finally{if(started)try{codec.stop();}catch(Exception ignored){}codec.release();}
            }finally{extractor.release();}
        }
    }
    private static void verifyDuration(Job job,long expectedDuration)throws Exception{
        long actual=job.journal.optLong("elapsedMs");
        if(actual<=0||actual>MAX_MS+1||Math.abs(actual-expectedDuration/1000)>Math.max(2000,expectedDuration/1000/100))
            throw new ImportFailure("Decoded duration differs from selected recording");
    }
    private static void decodeRaw(Job job,MediaExtractor extractor,MediaFormat format,long duration)throws Exception{
        int rate=format.getInteger(MediaFormat.KEY_SAMPLE_RATE),channels=format.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
        int encoding=format.containsKey(MediaFormat.KEY_PCM_ENCODING)?format.getInteger(MediaFormat.KEY_PCM_ENCODING):AudioFormat.ENCODING_PCM_16BIT;
        if(rate<8000||rate>192000||channels<1||channels>8||(encoding!=AudioFormat.ENCODING_PCM_16BIT&&encoding!=AudioFormat.ENCODING_PCM_FLOAT))
            throw new ImportFailure("Unsupported decoded PCM layout");
        MeetingImportPcm pcm=new MeetingImportPcm((bytes,start,ms)->commit(job,bytes,start,ms));ByteBuffer data=ByteBuffer.allocate(1024*1024);
        long first=-1,segment=0,frames=0;int frameBytes=channels*(encoding==AudioFormat.ENCODING_PCM_FLOAT?4:2);
        for(;;){job.check();long size=sampleSize(extractor);if(size>data.capacity())throw new ImportFailure("Oversized PCM audio sample");
            data.clear();int got=extractor.readSampleData(data,0);if(got<0)break;long pts=extractor.getSampleTime();
            if(pts<0||(extractor.getSampleFlags()&MediaExtractor.SAMPLE_FLAG_ENCRYPTED)!=0||got%frameBytes!=0)throw new ImportFailure("Protected or invalid PCM recording");
            if(first<0){first=pts;segment=pts;pcm.beginSegment(rate,0);}
            long delta=pts-(segment+frames*1000000L/rate);
            if(delta < -250000L)throw new ImportFailure("Non-monotonic recording timeline");
            if(delta > 250000L){pcm.beginSegment(rate,pts-first);segment=pts;frames=0;}
            data.position(0);data.limit(got);
            while(data.hasRemaining()){job.check();int n=Math.min(data.remaining(),frameBytes*4096);ByteBuffer part=data.slice();part.limit(n);frames+=pcm.consume(part,channels,encoding==AudioFormat.ENCODING_PCM_FLOAT);data.position(data.position()+n);}
            extractor.advance();
        }
        job.check();pcm.finish();verifyDuration(job,duration);
    }
    private static void decodeCodec(Job job,MediaExtractor extractor,MediaCodec codec,long expectedDuration)throws Exception{
        MeetingImportPcm pcm=new MeetingImportPcm((bytes,start,duration)->commit(job,bytes,start,duration));
        MediaCodec.BufferInfo info=new MediaCodec.BufferInfo();
        boolean fed=false,done=false;
        long lastProgress=SystemClock.elapsedRealtime(),firstPts=-1,segmentPts=0,frames=0,inputOrigin=Long.MIN_VALUE;
        int rate=0,channels=0,encoding=0;
        while(!done){
            job.check();boolean progress=false;
            if(!fed){
                int index=codec.dequeueInputBuffer(10000);
                if(index>=0){
                    ByteBuffer in=codec.getInputBuffer(index);if(in==null)throw new IllegalStateException("Audio decoder input unavailable");
                    in.clear();long sampleBytes=sampleSize(extractor);
                    if(sampleBytes>in.remaining()||sampleBytes>MAX_BYTES)throw new ImportFailure("Oversized compressed audio sample");
                    int size=extractor.readSampleData(in,0);
                    if(size<0){codec.queueInputBuffer(index,0,0,0,MediaCodec.BUFFER_FLAG_END_OF_STREAM);fed=true;}
                    else{
                        long pts=extractor.getSampleTime();
                        // Container edit lists may give the codec's first priming
                        // packet a small negative PTS (e.g. AAC -64ms). Normalize
                        // the selected audio track origin, preserving later gaps.
                        if(pts < -5000000L||(extractor.getSampleFlags()&MediaExtractor.SAMPLE_FLAG_ENCRYPTED)!=0)throw new ImportFailure("Protected or invalid recording");
                        if(inputOrigin==Long.MIN_VALUE)inputOrigin=pts;
                        if(pts<inputOrigin||pts-inputOrigin>MAX_MS*1000+5000000L)throw new ImportFailure("Invalid compressed audio timing");
                        codec.queueInputBuffer(index,0,size,pts-inputOrigin,0);extractor.advance();
                    }progress=true;
                }
            }
            int out=codec.dequeueOutputBuffer(info,10000);
            if(out==MediaCodec.INFO_OUTPUT_FORMAT_CHANGED)progress=true;
            else if(out>=0){
                try{
                    if(info.size>0&&(info.flags&MediaCodec.BUFFER_FLAG_CODEC_CONFIG)==0){
                        ByteBuffer data=codec.getOutputBuffer(out);
                        if(data==null||info.offset<0||info.size<0||info.offset>(data.capacity()-info.size))throw new IllegalStateException("Invalid decoded audio output");
                        MediaFormat format=codec.getOutputFormat(out);
                        int r=format.getInteger(MediaFormat.KEY_SAMPLE_RATE),c=format.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                        int e=format.containsKey(MediaFormat.KEY_PCM_ENCODING)?format.getInteger(MediaFormat.KEY_PCM_ENCODING):AudioFormat.ENCODING_PCM_16BIT;
                        if(r<8000||r>192000||c<1||c>8||(e!=AudioFormat.ENCODING_PCM_16BIT&&e!=AudioFormat.ENCODING_PCM_FLOAT))throw new ImportFailure("Unsupported decoded PCM layout");
                        long pts=info.presentationTimeUs;
                        if(pts<0)throw new ImportFailure("Invalid audio timing");
                        if(firstPts<0){firstPts=pts;segmentPts=pts;rate=r;channels=c;encoding=e;pcm.beginSegment(rate,0);}
                        if(r!=rate||c!=channels||e!=encoding)throw new ImportFailure("Changing audio formats unsupported; use one exported track");
                        long expected=segmentPts+frames*1000000L/rate,delta=pts-expected;
                        if(delta < -250000L)throw new ImportFailure("Non-monotonic recording timeline");
                        if(delta>250000L){
                            pcm.beginSegment(rate,pts-firstPts);segmentPts=pts;frames=0;
                        }
                        data.position(info.offset);data.limit(info.offset+info.size);
                        int frameBytes=channels*(encoding==AudioFormat.ENCODING_PCM_FLOAT?4:2);
                        if(info.size%frameBytes!=0)throw new ImportFailure("Malformed PCM buffer");
                        // Limit cancellation latency even with atypically large codec buffers.
                        while(data.hasRemaining()){
                            job.check();int bytes=Math.min(data.remaining(),frameBytes*4096);
                            ByteBuffer part=data.slice();part.limit(bytes);frames+=pcm.consume(part,channels,encoding==AudioFormat.ENCODING_PCM_FLOAT);data.position(data.position()+bytes);
                        }
                    }
                    done=(info.flags&MediaCodec.BUFFER_FLAG_END_OF_STREAM)!=0;
                }finally{codec.releaseOutputBuffer(out,false);}
                progress=true;
            }
            if(progress)lastProgress=SystemClock.elapsedRealtime();
            else if(SystemClock.elapsedRealtime()-lastProgress>30000)throw new IllegalStateException("Audio decoder made no progress");
        }
        job.check();pcm.finish();
        verifyDuration(job,expectedDuration);
    }
    static String chunkHash(byte[] bytes)throws Exception{
        StringBuilder hash=new StringBuilder();for(byte b:MessageDigest.getInstance("SHA-256").digest(bytes))hash.append(String.format(Locale.ROOT,"%02x",b&255));return hash.toString();
    }
    private static void commit(Job job,byte[] bytes,long start,long duration)throws Exception{
        job.check();if(bytes.length>MeetingRecorderService.MAX_CHUNK_BYTES||bytes.length<46)throw new IllegalArgumentException("Invalid decoded audio chunk");
        final int index;
        synchronized(MeetingRecorderService.GUARD){job.check();index=job.journal.getJSONArray("chunks").length();if(index>=4096)throw new IllegalArgumentException("Too many audio chunks");}
        File pending=new File(job.dir,"import-"+index+".tmp"),target=new File(job.dir,"chunk-"+index+".wav");
        try{
            try(FileOutputStream out=new FileOutputStream(pending)){out.write(bytes);out.getFD().sync();}
            String hash=chunkHash(bytes);
            synchronized(MeetingRecorderService.GUARD){
                job.check();if(target.exists())throw new IllegalStateException("Cannot replace imported chunk");
                JSONArray old=job.journal.getJSONArray("chunks"),next=new JSONArray(old.toString());
                JSONObject record=new JSONObject().put("recordingId",job.id).put("index",index).put("startMs",start).put("durationMs",duration).put("size",bytes.length).put("mime","audio/wav").put("source","imported-recording").put("sha256",hash);
                // Journal exact hash before rename; recovery can prove and publish
                // an independently finalized chunk across an interrupted commit.
                job.journal.put("pendingImportFinalize",record);MeetingRecorderService.save(job.dir,job.journal);
                if(!pending.renameTo(target))throw new IllegalStateException("Cannot finalize imported chunk");
                next.put(record);long elapsed=job.journal.optLong("elapsedMs");
                try{job.journal.put("chunks",next);job.journal.put("elapsedMs",Math.max(elapsed,start+duration));job.journal.remove("pendingImportFinalize");MeetingRecorderService.save(job.dir,job.journal);}
                catch(Exception e){job.journal.put("chunks",old);job.journal.put("elapsedMs",elapsed);job.journal.put("pendingImportFinalize",record);throw e;}
            }
        }finally{pending.delete();}
    }
}
