package co.societyofmind.notebooks;

import android.app.ActivityManager;
import android.content.Context;
import android.os.Build;
import android.os.StatFs;
import android.util.AtomicFile;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import okhttp3.Call;
import okhttp3.CookieJar;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import org.json.JSONArray;
import org.json.JSONObject;

/** One selected TheWhisper Turbo derivative + one exact Silero helper.
 * Private audio remains device-only. No historical/smaller fallback or URL argument. */
@CapacitorPlugin(name="AndroidSpeechNative")
public final class AndroidSpeechNative extends Plugin {
    static final String PACK="native-thewhisper-turbo-q5_0",ENGINE="thewhisper.cpp turbo q5_0";
    static final String MODEL_FILE="thewhisper-turbo-q5_0.ggml",MODEL_SHA="fee6d43e3197c50f5561dd01fac580cf4636f22da77139cdfdc3abffa27d89d3";
    static final long MODEL_BYTES=574040862L;
    static final String VAD_FILE="ggml-silero-v6.2.0.bin",VAD_VERSION="6.2.0",VAD_SHA="2aa269b785eeb53a82983a20501ddf7c1d9c48e33ab63a41391ac6c9f7fb6987";
    static final long VAD_BYTES=885098L,TOTAL_BYTES=MODEL_BYTES+VAD_BYTES;
    private static final String VAD_URL="https://huggingface.co/ggml-org/whisper-vad/resolve/c5c26827b67dfd053856f92e824e14fdcc123daf/"+VAD_FILE;
    private static final String RUNTIME="whisper.cpp-v1.9.6-96ec4d9-thewhisper-silero-6.2.0-sustained-v2";
    private static final String FIXTURE_SHA="9e3ba78f28ec20314c34147a7c44b42355e5d4062f6e1289961d7524edcffaa5";
    private static final String PROBE_FIXTURE_SHA="6d5a840a89e77ee59a4a01e26e0808c8090e8db3d228d4e1bd297d5d5fe67dea";
    private static final boolean AVAILABLE;
    static {
        boolean loaded=false;
        try(java.util.Scanner cpu=new java.util.Scanner(new java.io.File("/proc/cpuinfo"),"US-ASCII").useDelimiter("\\A")){
            if(cpu.hasNext()&&fastProcessor(cpu.next())){System.loadLibrary("som_native_speech_fast");loaded=true;}
        }catch(java.io.IOException|RuntimeException|LinkageError ignored){}
        if(!loaded)try{System.loadLibrary("som_native_speech");loaded=true;}catch(LinkageError ignored){}
        AVAILABLE=loaded;
    }
    /** Whether every core has what the faster build of the same engine uses. */
    static boolean fastProcessor(String cpuinfo){
        int cores=0;
        for(String line:cpuinfo.split("\n")){
            int colon=line.indexOf(':');if(colon<0)continue;String name=line.substring(0,colon).trim();
            if(!name.equals("Features")&&!name.equals("flags"))continue;
            java.util.List<String> has=java.util.Arrays.asList(line.substring(colon+1).trim().split("\\s+"));cores++;
            if(!has.containsAll(name.equals("flags")?java.util.Arrays.asList("avx","avx2","fma","f16c","bmi2"):java.util.Arrays.asList("asimddp","asimdhp","fphp")))return false;
        }
        return cores>0;
    }
    /** Plain words for a lost connection; anything else keeps its code for a report. */
    static String problem(String stage,String code){
        if(stage!=null&&stage.contains("-download-")&&!stage.endsWith("-storage")&&code.matches(".*:(dns|connect|timeout|route|interrupted|io|tls)"))
            return "The download stopped. Check the connection and try again.";
        return "Local speech model or runtime verification failed ("+code+"). Your recording is retained.";
    }
    private static native boolean gpuCompiled();
    private static native String nnapiProbe(boolean smoke);
    private static native long openEngine(String path,String vad,int threads,boolean gpu);
    private static native byte[] runEngine(long engine,byte[] pcm,String language);
    private static native byte[] probeEngine(long engine,byte[] pcm);
    private static native void cancelEngine(long engine);
    private static native void closeEngine(long engine);
    private final Object lock=new Object();
    // The engine's own threads take over this one's priority: whoever writes or scrolls comes first.
    private final ExecutorService worker=Executors.newSingleThreadExecutor(work->new Thread(()->{try{android.os.Process.setThreadPriority(BEHIND);}catch(RuntimeException ignored){}work.run();},"speech"));
    static final int BEHIND=8;
    private final OkHttpClient downloader=new OkHttpClient.Builder().cookieJar(CookieJar.NO_COOKIES)
        .followRedirects(false).followSslRedirects(false).connectTimeout(30,TimeUnit.SECONDS)
        .readTimeout(45,TimeUnit.SECONDS).callTimeout(60,TimeUnit.MINUTES).build();
    private Session current;
    private boolean busy,destroyed,nnapiBusy;
    private static final class Session {
        final String id;volatile boolean cancelled,trial;long engine;volatile SpeechGpu gpu;Call request;String verifiedFingerprint;String stage="operation";
        Session(String id){this.id=id;}
    }
    private static boolean configured(){
        return BuildConfig.SOM_THEWHISPER_NATIVE_URL.matches("https://huggingface\\.co/[A-Za-z0-9._-]+/[A-Za-z0-9._-]+/resolve/[a-f0-9]{40}/thewhisper-turbo-q5_0\\.ggml");
    }
    private boolean available(){
        if(!configured()||!AVAILABLE||Build.VERSION.SDK_INT<26)return false;
        ActivityManager am=(ActivityManager)getContext().getSystemService(Context.ACTIVITY_SERVICE);
        if(am==null||am.isLowRamDevice())return false;ActivityManager.MemoryInfo info=new ActivityManager.MemoryInfo();am.getMemoryInfo(info);
        // A 6 GB phone reports a little over 5.5. The model takes about 1 GB; memoryCheck
        // still asks for free memory each time it is opened.
        return info.totalMem>=5_500_000_000L;
    }
    private void memoryCheck(){
        ActivityManager am=(ActivityManager)getContext().getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo info=new ActivityManager.MemoryInfo();am.getMemoryInfo(info);
        if(info.lowMemory||info.availMem<1536L*1024*1024)throw NativeModelPolicy.failure("memory");
    }
    /** Opening the model for the graphics chip takes 2.5 GB for a moment. With less to spare the processor does it. */
    private boolean roomForChip(){
        ActivityManager.MemoryInfo info=new ActivityManager.MemoryInfo();((ActivityManager)getContext().getSystemService(Context.ACTIVITY_SERVICE)).getMemoryInfo(info);
        return !info.lowMemory&&info.availMem>=3L*1024*1024*1024;
    }
    private File dir(){return new File(getContext().getNoBackupFilesDir(),"native-speech-models-v1");}
    private File model(){return new File(dir(),MODEL_FILE);}
    private File vad(){return new File(dir(),VAD_FILE);}
    private AtomicFile receipt(){return new AtomicFile(new File(dir(),"thewhisper-silero-verified-runtime-v1.json"));}
    private static boolean validSession(String id){return id!=null&&id.matches("[A-Za-z0-9_-]{16,100}");}
    private static void check(Session s){if(s.cancelled)throw new IllegalStateException("Native speech cancelled");}
    private static String hex(byte[] bytes){StringBuilder b=new StringBuilder(bytes.length*2);for(byte v:bytes)b.append(String.format(Locale.ROOT,"%02x",v&255));return b.toString();}
    private static boolean approvedHost(HttpUrl u){
        if(u==null||!"https".equals(u.scheme())||!u.username().isEmpty()||!u.password().isEmpty()||u.port()!=443)return false;
        return NativeModelPolicy.allowedHost(u.host());
    }
    private boolean verified(File file,long size,String sha,Session s)throws Exception{
        if(!file.isFile()||file.length()!=size||NativeFiles.isSymbolicLink(file))return false;
        MessageDigest digest=MessageDigest.getInstance("SHA-256");byte[] block=new byte[128*1024];long total=0;
        try(InputStream in=new FileInputStream(file)){for(int n;(n=in.read(block))!=-1;){check(s);total+=n;if(total>size)return false;digest.update(block,0,n);}}
        return total==size&&sha.equals(hex(digest.digest()));
    }
    private String fingerprint()throws Exception{
        File model=model(),vad=vad();if(!model.isFile()||!vad.isFile()||model.length()!=MODEL_BYTES||vad.length()!=VAD_BYTES||NativeFiles.isSymbolicLink(model)||NativeFiles.isSymbolicLink(vad))
            throw new IllegalStateException("Selected local model missing");
        // Another engine or another Android runs the real fixture again, with the same verified model files.
        // An update of the app that brings the same engine does not: nobody should wait for that.
        String abi=Build.SUPPORTED_ABIS.length==0?"unknown":Build.SUPPORTED_ABIS[0];
        return RUNTIME+":"+BuildConfig.SOM_SPEECH_ENGINE+":"+abi+":"+Build.FINGERPRINT+":"+MODEL_SHA+":"+VAD_SHA+":"+model.lastModified()+":"+vad.lastModified();
    }
    private boolean ready(Session s)throws Exception{
        String stamp;JSONObject row;
        try{stamp=fingerprint();AtomicFile f=receipt();File base=f.getBaseFile();if(base.length()>4096||new File(base.getPath()+".bak").length()>4096)return false;
            byte[] data=f.readFully();if(data.length>4096)return false;row=new JSONObject(new String(data,StandardCharsets.UTF_8));}
        catch(Exception e){return false;}
        if(!stamp.equals(row.optString("fingerprint"))||!PACK.equals(row.optString("pack"))||!"spoken-silence-probe-v2".equals(row.optString("fixture")))return false;
        if(stamp.equals(s.verifiedFingerprint))return true;
        if(!verified(model(),MODEL_BYTES,MODEL_SHA,s)||!verified(vad(),VAD_BYTES,VAD_SHA,s))return false;s.verifiedFingerprint=stamp;return true;
    }
    private void release(Session s){SpeechGpu gpu;synchronized(lock){if(s.engine!=0){closeEngine(s.engine);s.engine=0;}gpu=s.gpu;s.gpu=null;}if(gpu!=null){gpu.close();atWork().delete();}}
    private void cancel(Session s){s.cancelled=true;if(s.request!=null)s.request.cancel();if(s.engine!=0)cancelEngine(s.engine);SpeechGpu gpu=s.gpu;/* a trial ends at once, also while the chip is being prepared */if(gpu!=null){if(s.trial)gpu.close();else gpu.cancel();}}
    private interface Work { JSObject run(Session s)throws Exception; }
    /** In memory only while it works: with no clip for a few seconds the engine goes and the session stays. The next clip loads it. */
    private static final long IDLE_SECONDS=5;
    private final java.util.concurrent.ScheduledExecutorService rest=java.util.concurrent.Executors.newSingleThreadScheduledExecutor();
    private long lastWork;
    private void idle(){
        try{rest.schedule(()->{
            final Session s;
            synchronized(lock){s=current;if(destroyed||busy||s==null||s.engine==0&&s.gpu==null||System.nanoTime()-lastWork<java.util.concurrent.TimeUnit.SECONDS.toNanos(IDLE_SECONDS)-200_000_000L)return;
                // Under the lock: no clip can begin while the engine is taken down.
                release(s);}
        },IDLE_SECONDS,java.util.concurrent.TimeUnit.SECONDS);}catch(java.util.concurrent.RejectedExecutionException ignored){}
    }
    private void submit(PluginCall c,Work work){
        final Session s;String id=c.getString("session");
        if(!available()||!PACK.equals(c.getString("pack"))||!validSession(id)){c.reject("Selected native speech model is not available in this build or device");return;}
        synchronized(lock){
            if(destroyed||busy||nnapiBusy){c.reject("Native speech busy or closed");return;}
            if(current!=null&&(!current.id.equals(id)||current.cancelled)){release(current);current=null;}
            if(current==null)current=new Session(id);s=current;busy=true;
        }
        try{worker.execute(()->{
            JSObject result=null;String failure=null;
            try{s.stage="operation";check(s);result=work.run(s);check(s);}catch(Exception|LinkageError e){failure=s.cancelled?"Native speech cancelled":problem(s.stage,NativeModelPolicy.diagnostic(s.stage,e));}
            synchronized(lock){busy=false;lastWork=System.nanoTime();if(s.cancelled||destroyed||failure!=null){release(s);if(current==s)current=null;if(s.cancelled||destroyed)failure="Native speech cancelled";}
                if(failure!=null)c.reject(failure);else c.resolve(result);}
            idle();
        });}catch(java.util.concurrent.RejectedExecutionException e){synchronized(lock){busy=false;if(current==s){cancel(s);release(s);current=null;}}c.reject("Native speech session closed");}
    }
    private JSObject state(boolean ready){
        JSObject r=new JSObject();r.put("available",available());r.put("runtimeCandidate",available());r.put("pack",PACK);r.put("bytes",TOTAL_BYTES);
        r.put("modelBytes",MODEL_BYTES);r.put("sha256",MODEL_SHA);r.put("vadBytes",VAD_BYTES);r.put("vadVersion",VAD_VERSION);r.put("vadModelSHA256",VAD_SHA);
        JSONObject chip=ready?chip():null;boolean gpu=chip!=null&&chip.optBoolean("use");
        r.put("backend",gpu?"native-gpu":"native-cpu");if(chip!=null){r.put("chip",gpu?"gpu":"cpu");r.put("chipName",gpu?chip.optString("name"):"");r.put("cpuMs",chip.optLong("cpuMs"));r.put("gpuMs",chip.optLong("gpuMs"));r.put("chipWhy",chip.optString("why"));r.put("chipStep",chip.optString("step"));r.put("chipEngine",chip.optString("engine"));}
        r.put("chipOpen",ready&&chip==null&&!chipAsked&&!engineFor().isEmpty()&&fast());
        r.put("installed",ready);r.put("verified",ready);r.put("runtimeVerified",ready);r.put("vadVerified",ready);r.put("sustainedSwitchVerified",ready);
        r.put("gpuVerified",gpu);r.put("npu",false);r.put("vulkanCompiled",available()&&gpuCompiled());return r;
    }
    @PluginMethod public void probe(PluginCall call){
        JSObject r=state(false);JSArray packs=new JSArray();if(available()){JSObject p=new JSObject();p.put("id",PACK);p.put("bytes",TOTAL_BYTES);p.put("modelBytes",MODEL_BYTES);p.put("sha256",MODEL_SHA);packs.put(p);}
        r.put("packs",packs);call.resolve(r);
    }
    // Capability discovery only. This is a public system API, no Qualcomm
    // redistributable runtime or private vendor interface. Synthetic operator
    // smoke is an ordinary debug-build fixture, not a user feature.
    @PluginMethod public void nnapiStatus(PluginCall c){
        boolean smoke=Boolean.TRUE.equals(c.getBoolean("debugOperatorSmoke"));
        if(smoke&&!BuildConfig.DEBUG){c.reject("Debug fixture unavailable");return;}
        if(!AVAILABLE||Build.VERSION.SDK_INT<29){
            JSObject r=new JSObject();r.put("systemApi",false);r.put("acceleratorCount",0);
            r.put("operatorSmokePassed",false);r.put("speechGraphVerified",false);c.resolve(r);return;
        }
        synchronized(lock){if(destroyed||busy||nnapiBusy){c.reject("Native speech is busy");return;}nnapiBusy=true;}
        try{worker.execute(()->{
            JSObject r=null;try{r=new JSObject(nnapiProbe(smoke));}catch(Exception|LinkageError ignored){}
            synchronized(lock){nnapiBusy=false;if(destroyed||r==null)c.reject("NNAPI capability check unavailable");else c.resolve(r);}
        });}catch(java.util.concurrent.RejectedExecutionException ignored){synchronized(lock){nnapiBusy=false;}c.reject("Native speech session closed");}
    }
    @PluginMethod public void status(PluginCall c){submit(c,s->state(ready(s)));}
    @PluginMethod public void install(PluginCall c){
        if(!Boolean.TRUE.equals(c.getBoolean("confirmed"))){c.reject("Confirm the single public speech and VAD pack download");return;}
        submit(c,s->{
            s.stage="install-status";if(ready(s))return state(true);
            s.stage="install-storage";File folder=dir();if(!folder.mkdirs()&&!folder.isDirectory())throw NativeModelPolicy.failure("storage");
            s.stage="install-integrity";boolean modelOK=verified(model(),MODEL_BYTES,MODEL_SHA,s),vadOK=verified(vad(),VAD_BYTES,VAD_SHA,s);s.stage="install-storage";
            long missing=(modelOK?0:MODEL_BYTES)+(vadOK?0:VAD_BYTES);
            if(new StatFs(folder.getAbsolutePath()).getAvailableBytes()<missing+32L*1024*1024)throw NativeModelPolicy.failure("storage");
            if(!modelOK)download(s,model(),BuildConfig.SOM_THEWHISPER_NATIVE_URL,MODEL_BYTES,MODEL_SHA,0);else progress(s,MODEL_BYTES);
            if(!vadOK)download(s,vad(),VAD_URL,VAD_BYTES,VAD_SHA,MODEL_BYTES);else progress(s,TOTAL_BYTES);
            try{fixture(s);}finally{release(s);}return state(true);
        });
    }
    private void download(Session s,File dest,String origin,long expected,String sha,long offset)throws Exception{
        String step=offset==0?"speech-download":"vad-download";s.stage=step+"-storage";
        // Older builds started again each time and could leave a piece behind.
        File[] stale=dir().listFiles((parent,name)->name.startsWith("selected-whisper-")&&name.endsWith(".partial"));
        if(stale!=null)for(File f:stale)if(f.isFile())f.delete();
        // What has arrived is kept, so that a lost connection continues where it stopped.
        File tmp=new File(dir(),"speech-"+sha.substring(0,16)+".partial");if(tmp.length()>expected)tmp.delete();
        long loaded=tmp.length();HttpUrl target=HttpUrl.get(origin);
        for(int redirect=0;loaded<expected;redirect++){
            s.stage=step+"-redirect";check(s);if(redirect>5||!approvedHost(target))throw NativeModelPolicy.failure("redirect-denied");
            s.stage=step+"-connect";
            Request.Builder ask=new Request.Builder().url(target).header("Accept-Encoding","identity").get();
            if(loaded>0)ask.header("Range","bytes="+loaded+"-");
            Call request=downloader.newCall(ask.build());
            synchronized(lock){check(s);s.request=request;}
            try(Response response=request.execute()){
                if(response.isRedirect()){String loc=response.header("Location");target=loc==null?null:target.resolve(loc);continue;}
                s.stage=step+"-response";ResponseBody body=response.body();if(!response.isSuccessful())throw NativeModelPolicy.failure("http-"+response.code());
                boolean more=response.code()==206;if(!more)loaded=0;
                if(body==null)throw NativeModelPolicy.failure("missing-body");if(body.contentLength()>=0&&body.contentLength()!=expected-loaded)throw NativeModelPolicy.failure("response-length");
                s.stage=step+"-body";
                byte[] block=new byte[128*1024];long last=loaded;try(InputStream in=body.byteStream();FileOutputStream out=new FileOutputStream(tmp,more)){
                    for(int n;(n=in.read(block))!=-1;){check(s);if(loaded+n>expected)throw NativeModelPolicy.failure("oversize");out.write(block,0,n);loaded+=n;
                        if(loaded-last>=1024*1024){last=loaded;progress(s,offset+loaded);}}
                    out.getFD().sync();
                }break;
            }finally{synchronized(lock){if(s.request==request)s.request=null;}}
        }
        s.stage=step+"-integrity";if(loaded!=expected)throw NativeModelPolicy.failure("response-length");
        if(!verified(tmp,expected,sha,s)){tmp.delete();throw NativeModelPolicy.failure("digest");}
        s.stage=step+"-commit";
        synchronized(lock){check(s);release(s);receipt().delete();s.verifiedFingerprint=null;
            NativeFiles.replace(tmp,dest);}
        progress(s,offset+expected);
    }
    private void progress(Session s,long loaded){synchronized(lock){
        if(s.cancelled||destroyed)return;JSObject p=new JSObject();p.put("session",s.id);p.put("loaded",loaded);p.put("total",TOTAL_BYTES);notifyListeners("modelProgress",p);
    }}
    // ---- Which chip. The app tries both on the same sound after the download, and uses the
    // graphics chip only where it hears the same words clearly faster. It works in another
    // process, so a driver that fails there costs a moment and not the app.
    private volatile long gpuRestsUntil;private int gpuDeaths;
    private AtomicFile chipFile(){return new AtomicFile(new File(dir(),"speech-chip-v1.json"));}
    private JSONObject chip(){try{byte[] data=chipFile().readFully();if(data.length>4096)return null;JSONObject row=new JSONObject(new String(data,StandardCharsets.UTF_8));return fingerprint().equals(row.optString("fingerprint"))?row:null;}catch(Exception e){return null;}}
    private void saveChip(JSONObject row)throws Exception{AtomicFile file=chipFile();FileOutputStream out=file.startWrite();try{out.write(row.toString().getBytes(StandardCharsets.UTF_8));file.finishWrite(out);}catch(java.io.IOException e){file.failWrite(out);throw e;}}
    private int threads(){
        int cores=Runtime.getRuntime().availableProcessors();long[] speeds=new long[Math.min(cores,32)];
        for(int i=0;i<speeds.length;i++)try(java.util.Scanner in=new java.util.Scanner(new File("/sys/devices/system/cpu/cpu"+i+"/cpufreq/cpuinfo_max_freq"),"US-ASCII")){speeds[i]=in.hasNextLong()?in.nextLong():0;}catch(java.io.IOException|RuntimeException ignored){}
        return threadsFor(cores,speeds);
    }
    /** As many threads as there are quick cores: a slow one only holds the others up. Two cores stay free. */
    static int threadsFor(int cores,long[] speeds){
        long top=0;for(long v:speeds)top=Math.max(top,v);int quick=0;for(long v:speeds)if(v>=top*.7)quick++;
        return Math.max(1,Math.min(6,Math.min(top==0?cores:quick,cores-2)));
    }
    /** Google's LiteRT reaches the graphics chip with OpenCL, from Android 10 on. It is what writes the summaries too. */
    static String engineFor(int sdk){return sdk<29?"":"litert";}
    private static String engineFor(){return engineFor(Build.VERSION.SDK_INT);}
    // A driver that brings the whole device down leaves no answer behind. So a note says that the chip is at work, with the
    // number of this start of the device and the time. If the device was started again within minutes of that, the chip may
    // have brought it down. An app that was only closed leaves a note as well, but then the start comes much later, or not.
    private File atWork(){return new File(dir(),"speech-chip-at-work");}
    private int starts(){return android.provider.Settings.Global.getInt(getContext().getContentResolver(),android.provider.Settings.Global.BOOT_COUNT,0);}
    private void note()throws Exception{try(FileOutputStream out=new FileOutputStream(atWork())){out.write((starts()+" "+System.currentTimeMillis()).getBytes(StandardCharsets.US_ASCII));out.getFD().sync();}}
    /** True once when the device was restarted while the chip worked. */
    private boolean restarted(){
        File f=atWork();if(!f.isFile())return false;int then=-1;long at=0;try(java.util.Scanner in=new java.util.Scanner(f,"US-ASCII")){if(in.hasNextInt())then=in.nextInt();if(in.hasNextLong())at=in.nextLong();}catch(java.io.IOException ignored){}
        f.delete();return restarted(then,starts(),at,System.currentTimeMillis()-android.os.SystemClock.elapsedRealtime());
    }
    static boolean restarted(int then,int now,long at,long started){return then>=0&&then!=now&&started-at<5*60_000;}
    /** A trial is not repeated after that. In daily use it is believed the second time, since people restart a device too. */
    static boolean leave(int before){return before+1>=2;}
    private SpeechGpu openGpu(Session s)throws Exception{
        memoryCheck();note();SpeechGpu gpu=new SpeechGpu(getContext());
        synchronized(lock){if(s.cancelled||destroyed){check(s);throw new IllegalStateException("Native speech cancelled");}s.gpu=gpu;}
        try{gpu.open(model().getAbsolutePath(),vad().getAbsolutePath(),threads());}catch(Exception e){synchronized(lock){if(s.gpu==gpu)s.gpu=null;}gpu.close();atWork().delete();throw e;}
        return gpu;
    }
    /** Null: this piece is for the processor. */
    private byte[] onGpu(Session s,byte[] pcm,boolean probe)throws Exception{
        if(android.os.SystemClock.elapsedRealtime()<gpuRestsUntil)return null;JSONObject chip=chip();
        // The first meeting after a download or an update: twenty seconds to find out, and not an hour on the slower chip.
        if(chip==null&&!probe&&!s.trial&&!chipAsked){chooseChip(s);chip=chip();}
        if(chip==null||!chip.optBoolean("use")||s.gpu==null&&!roomForChip())return null;
        try{if(s.gpu==null){release(s);if(restarted()){int before=chip.optInt("restarts");chip.put("restarts",before+1);if(leave(before))chip.put("use",false).put("why","restarted");saveChip(chip);if(!chip.optBoolean("use"))return null;}openGpu(s);}note();byte[] out=probe?s.gpu.probe(pcm):s.gpu.transcribe(pcm);if(out!=null)return out;throw new IllegalStateException("No text");}
        catch(Exception e){
            check(s);release(s);gpuRestsUntil=android.os.SystemClock.elapsedRealtime()+60_000;
            // A driver that ended the process twice is not asked again until an update.
            if(e instanceof SpeechGpu.Died&&++gpuDeaths>1)try{saveChip(chip.put("use",false).put("why","ended").put("step","work"));}catch(Exception ignored){}
            return null;
        }
    }
    private static String words(JSONObject r)throws Exception{StringBuilder b=new StringBuilder();JSONArray all=r.getJSONArray("segments");for(int i=0;i<all.length();i++)b.append(all.getJSONObject(i).getString("text")).append(' ');return plain(b.toString());}
    static String plain(String text){return text.toLowerCase(Locale.ROOT).replaceAll("[^\\p{L}\\p{N}]+"," ").trim();}
    /** Whether the graphics chip heard what is said in the two recordings of the app. */
    static boolean heard(String spoken,String eight){return spoken.equals("the meeting starts tomorrow")&&eight.startsWith("police superintendent ")&&eight.endsWith(" said the accused appeared in court with covered faces");}
    /** Which chip is worth using, from how long both took for the same words. Below QUICK no processor comes near it. */
    static boolean useGpu(long cpuMs,long gpuMs){return gpuMs>0&&(gpuMs<QUICK||cpuMs>0&&gpuMs<cpuMs*.8);}
    static final long QUICK=8000;
    private volatile boolean chipAsked;
    private void chooseChip(Session s)throws Exception{
        if(!roomForChip()){android.util.Log.i("NotebooksSpeech","chip later: not enough memory");return;}
        byte[] spoken=readFixture(s,"thewhisper-selftest.pcm",60160,FIXTURE_SHA),eight=readFixture(s,"thewhisper-probe-selftest.pcm",256000,PROBE_FIXTURE_SHA);
        chipAsked=false;boolean before=restarted();chipFile().delete();if(engineFor().isEmpty()||!fast()){chipAsked=true;return;}String stage=s.stage;
        s.stage="fixture-chip";s.trial=true;long cpuMs=0,gpuMs=0,openMs=0;boolean right=false;String name="",why=before?"restarted":"",step="";SpeechGpu tried=null;
        // A chip that takes this long is of no use, so it is not waited for.
        java.util.Timer limit=new java.util.Timer(true);final boolean[] late={false};
        try{
            if(!before){
                release(s);long at=android.os.SystemClock.elapsedRealtime();limit.schedule(new java.util.TimerTask(){@Override public void run(){late[0]=true;SpeechGpu g=s.gpu;if(g!=null)g.close();}},120_000);
                SpeechGpu gpu=tried=openGpu(s);name=gpu.name;openMs=android.os.SystemClock.elapsedRealtime()-at;
                String other=words(check(s,gpu.transcribe(eight),eight,"native-gpu"));at=android.os.SystemClock.elapsedRealtime();
                String said=words(check(s,gpu.transcribe(spoken),spoken,"native-gpu"));gpuMs=android.os.SystemClock.elapsedRealtime()-at;right=heard(said,other);
            }
        }catch(Exception e){check(s);if(SpeechGpuService.NO_ROOM.equals(e.getMessage())){chipAsked=true;android.util.Log.i("NotebooksSpeech","chip later: no room");return;}/* asked again when there is */
            why=late[0]?"slower":e instanceof SpeechGpu.Died?"ended":"failed";step=(tried==null?"start":"work")+(e.getMessage()==null?"":": "+e.getMessage().replaceAll("[^ -~]"," ").substring(0,Math.min(90,e.getMessage().length())));}
        finally{limit.cancel();release(s);s.trial=false;s.stage=stage;}
        // Only a chip that is not clearly quick is measured against the processor, which takes its time.
        if(why.isEmpty()&&right&&gpuMs>=QUICK){s.trial=true;try{long at=android.os.SystemClock.elapsedRealtime();open(s);check(s,runEngine(s.engine,spoken,"auto"),spoken,"native-cpu");cpuMs=android.os.SystemClock.elapsedRealtime()-at;}finally{release(s);s.trial=false;}}
        check(s);boolean use=why.isEmpty()&&right&&useGpu(cpuMs,gpuMs);if(why.isEmpty()&&!use)why=right?"slower":"other words";
        chipAsked=true;saveChip(new JSONObject().put("fingerprint",fingerprint()).put("engine",engineFor()).put("step",step).put("use",use).put("name",name).put("cpuMs",cpuMs).put("gpuMs",gpuMs).put("why",why));
        android.util.Log.i("NotebooksSpeech","chip "+(use?"gpu":"cpu")+" "+name+" open "+openMs+" ms, cpu "+cpuMs+" ms, gpu "+gpuMs+" ms "+why+" "+engineFor()+" "+step);
    }
    private static boolean fast(){try(java.util.Scanner cpu=new java.util.Scanner(new File("/proc/cpuinfo"),"US-ASCII").useDelimiter("\\A")){return cpu.hasNext()&&fastProcessor(cpu.next());}catch(java.io.IOException e){return false;}}
    private void open(Session s)throws Exception{
        if(s.engine==0){check(s);SpeechGpu gpu=s.gpu;if(gpu!=null)release(s);memoryCheck();
            long pointer=openEngine(model().getAbsolutePath(),vad().getAbsolutePath(),threads(),false);
            synchronized(lock){s.engine=pointer;if(s.cancelled)cancelEngine(pointer);}
        }
    }
    private JSONObject decode(Session s,byte[] pcm)throws Exception{
        check(s);byte[] output=onGpu(s,pcm,false);if(output!=null)try{return check(s,output,pcm,"native-gpu");}catch(Exception e){check(s);release(s);gpuRestsUntil=android.os.SystemClock.elapsedRealtime()+60_000;}
        open(s);check(s);return check(s,runEngine(s.engine,pcm,"auto"),pcm,"native-cpu");
    }
    /** The engine's answer, or an exception when it cannot be right. */
    private static JSONObject check(Session s,byte[] output,byte[] pcm,String backend)throws Exception{
        check(s);
        if(output==null||output.length>2*1024*1024)throw new IllegalStateException("Invalid speech output");
        JSONObject r=new JSONObject(new String(output,StandardCharsets.UTF_8));double max=r.getDouble("vadMax");int primary=r.getInt("vadSegments");
        if(!ENGINE.equals(r.optString("engine"))||!backend.equals(r.optString("backend"))||!Double.isFinite(max)||max<0||max>1||primary<0||primary>1000||r.getBoolean("silence")!=(primary==0&&max<.2)||r.getJSONArray("segments").length()>250)
            throw new IllegalStateException("Native VAD/transcription result failed validation");
        JSONArray probabilities=r.getJSONArray("vadProbabilities");
        if(probabilities.length()!=(pcm.length/2+511)/512)throw new IllegalStateException("Invalid actual VAD frame coverage");
        double actualMax=0;for(int i=0;i<probabilities.length();i++){double value=probabilities.getDouble(i);if(!Double.isFinite(value)||value<0||value>1)throw new IllegalStateException("Invalid VAD frame posterior");actualMax=Math.max(actualMax,value);}
        if(Math.abs(actualMax-max)>.000001)throw new IllegalStateException("Inconsistent VAD maximum");
        return r;
    }
    private byte[] readFixture(Session s,String name,int length,String sha)throws Exception{
        byte[] audio=new byte[length];try(InputStream in=getContext().getAssets().open(name)){
            int at=0;while(at<audio.length){check(s);int n=in.read(audio,at,audio.length-at);if(n<0)break;at+=n;}
            if(at!=audio.length||in.read()!=-1||!sha.equals(hex(MessageDigest.getInstance("SHA-256").digest(audio))))throw new IllegalStateException("Invalid local runtime fixture");
        }return audio;
    }
    private JSONObject languageProbe(Session s,byte[] pcm)throws Exception{
        if(pcm.length!=8*16000*2)throw new IllegalArgumentException("Actual eight-second audio probe required");
        check(s);byte[] output=onGpu(s,pcm,true);if(output==null){open(s);check(s);output=probeEngine(s.engine,pcm);}check(s);
        if(output==null||output.length>4096)throw new IllegalStateException("Invalid probe output");
        JSONObject result=new JSONObject(new String(output,StandardCharsets.UTF_8));double posterior=result.getDouble("languageConfidence");
        if(!result.getString("languageCode").matches("[a-z]{2,3}")||result.getInt("probeSamples")!=128000||!Double.isFinite(posterior)||posterior<0||posterior>1)throw new IllegalStateException("Invalid actual language posterior");
        result.put("pack",PACK).put("vadVerified",true).put("vadVersion",VAD_VERSION).put("vadModelSHA256",VAD_SHA);
        return result;
    }
    // Debug-only exact public fixture progress. No recognized words, model
    // input, URLs, local paths or user/account data are included. Diagnostic
    // tooling may record independent process CPU/RSS through adb.
    private void fixtureStage(Session s,String stage){
        if(!("fixture-integrity".equals(stage)||"fixture-silence".equals(stage)||"fixture-voice".equals(stage)||
             "fixture-language-probe".equals(stage)||"fixture-receipt".equals(stage)))throw new IllegalArgumentException("Invalid verification stage");
        s.stage=stage;
        if(BuildConfig.DEBUG)synchronized(lock){
            if(s.cancelled||destroyed)return;
            JSObject event=new JSObject();event.put("session",s.id);event.put("stage",stage);
            notifyListeners("modelVerificationProgress",event);
        }
    }
    private void fixture(Session s)throws Exception{
        fixtureStage(s,"fixture-integrity");chipFile().delete();if(!verified(model(),MODEL_BYTES,MODEL_SHA,s)||!verified(vad(),VAD_BYTES,VAD_SHA,s))throw NativeModelPolicy.failure("digest");
        // The chip first: where it works, everything below takes seconds and not minutes.
        chooseChip(s);
        byte[] spoken=readFixture(s,"thewhisper-selftest.pcm",60160,FIXTURE_SHA);
        fixtureStage(s,"fixture-silence");JSONObject quiet=decode(s,new byte[32000]);
        if(!quiet.getBoolean("silence")||quiet.getJSONArray("segments").length()!=0)throw new IllegalStateException("Local VAD silence self-test failed");
        fixtureStage(s,"fixture-voice");JSONObject voice=decode(s,spoken);StringBuilder text=new StringBuilder();JSONArray segments=voice.getJSONArray("segments");
        for(int i=0;i<segments.length();i++)text.append(segments.getJSONObject(i).getString("text")).append(' ');
        String lower=text.toString().toLowerCase(Locale.ROOT);
        if(voice.getBoolean("silence")||voice.getInt("vadSegments")==0||!lower.contains("meeting")||!lower.contains("tomorrow"))
            throw new IllegalStateException("Selected model voiced self-test failed");
        // Confirm the actual language-only probe endpoint on real eight-second
        // licensed public English speech, not a padded short clip or constant score.
        byte[] eight=readFixture(s,"thewhisper-probe-selftest.pcm",256000,PROBE_FIXTURE_SHA);fixtureStage(s,"fixture-language-probe");JSONObject probe=languageProbe(s,eight);
        if(!"en".equals(probe.getString("languageCode"))||probe.getDouble("languageConfidence")<.80||!voice.optBoolean("qualityAvailable",false))
            throw new IllegalStateException("Actual selected-model language/quality self-test failed");
        fixtureStage(s,"fixture-receipt");String stamp=fingerprint();byte[] data=new JSONObject().put("fingerprint",stamp).put("pack",PACK).put("fixture","spoken-silence-probe-v2").toString().getBytes(StandardCharsets.UTF_8);
        synchronized(lock){check(s);AtomicFile file=receipt();FileOutputStream out=file.startWrite();try{out.write(data);file.finishWrite(out);}catch(Exception e){file.failWrite(out);throw e;}s.verifiedFingerprint=stamp;}
    }
    /** The graphics chip on the app's own recordings, once for each engine. Asked for when nothing else needs the engine,
     * and given up at once when a meeting does. */
    @PluginMethod public void tryChip(PluginCall c){
        submit(c,s->{
            if(!ready(s))throw new IllegalStateException("Install and verify selected speech/VAD pack first");
            if(chip()==null&&!chipAsked)chooseChip(s);
            return state(true);
        });
    }
    @PluginMethod public void transcribe(PluginCall c){
        final String encoded=c.getString("pcm16");
        if(encoded==null||encoded.length()<4||encoded.length()>1280000){c.reject("Invalid bounded audio clip");return;}
        submit(c,s->{if(!ready(s))throw new IllegalStateException("Install and verify selected speech/VAD pack first");
            byte[] pcm=Base64.decode(encoded,Base64.NO_WRAP);if(pcm.length<2||pcm.length>960000||(pcm.length&1)!=0)throw new IllegalArgumentException("Invalid bounded PCM clip");
            JSONObject result=decode(s,pcm);result.put("sustainedSwitchVerified",true).put("vadVerified",true).put("vadVersion",VAD_VERSION).put("vadModelSHA256",VAD_SHA).put("pack",PACK);return new JSObject(result.toString());
        });
    }
    @PluginMethod public void probeLanguage(PluginCall c){
        final String encoded=c.getString("pcm16");
        if(encoded==null||encoded.length()!=341336){c.reject("Actual eight-second audio probe required");return;}
        submit(c,s->{if(!ready(s))throw new IllegalStateException("Install and verify selected model first");
            byte[] bytes=Base64.decode(encoded,Base64.NO_WRAP);return new JSObject(languageProbe(s,bytes).toString());});
    }
    @PluginMethod public void close(PluginCall c){String id=c.getString("session");synchronized(lock){if(current!=null&&current.id.equals(id)){Session s=current;cancel(s);if(!busy){release(s);current=null;}}}c.resolve();}
    @Override protected void handleOnDestroy(){synchronized(lock){destroyed=true;if(current!=null){cancel(current);if(!busy){release(current);current=null;}}}worker.shutdown();rest.shutdownNow();}
}
