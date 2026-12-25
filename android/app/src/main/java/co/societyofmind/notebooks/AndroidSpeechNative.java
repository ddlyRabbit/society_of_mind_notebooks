package co.societyofmind.notebooks;

import android.app.ActivityManager;
import android.content.Context;
import android.os.Build;
import android.os.StatFs;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import okhttp3.Call;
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
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;

// Public weights only; no audio file path, endpoint, arbitrary model, or URL is accepted.
// PCM arrives from the already-authorized web session, then stays in process memory.
@CapacitorPlugin(name="AndroidSpeechNative")
public final class AndroidSpeechNative extends Plugin {
    private static final class Pack {
        final String id,file,sha,url;
        final long size;
        final int minRamGiB;
        Pack(String id,String file,long size,String sha,String revision,int minRamGiB){
            this.id=id;this.file=file;this.size=size;this.sha=sha;this.minRamGiB=minRamGiB;
            this.url="https://huggingface.co/ggerganov/whisper.cpp/resolve/"+revision+"/"+file;
        }
    }
    private static final Pack SMALL=new Pack("native-whisper-small-q5_1","ggml-small-q5_1.bin",190085487L,
        "ae85e4a935d7a567bd102fe55afc16bb595bdb618e11b2fc7591bc08120411bb","c521a4b02f422512d734391fdf08bb08c0862f68",3);
    private static final Pack TURBO=new Pack("native-whisper-turbo-q5_0","ggml-large-v3-turbo-q5_0.bin",574041195L,
        "394221709cd5ad1f40c46e6031ca61bce88931e6e088c188294c6d5a55ffa7e2","fb5ed9369c26eaf08392504d8446da431e0fffb9",6);
    private static Pack pack(String id){return SMALL.id.equals(id)?SMALL:TURBO.id.equals(id)?TURBO:null;}
    private static final boolean AVAILABLE;
    static { boolean loaded=false; try {System.loadLibrary("som_native_speech"); loaded=true;} catch(LinkageError ignored){} AVAILABLE=loaded; }
    private static native boolean gpuCompiled();
    private static native String nnapiProbe(boolean smoke);
    private static native long openEngine(String path,int threads,boolean gpu);
    private static native byte[] runEngine(long engine,byte[] pcm,String language);
    private static native void cancelEngine(long engine);
    private static native void closeEngine(long engine);

    private final Object lock=new Object();
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private final OkHttpClient downloader=new OkHttpClient.Builder()
        .followRedirects(false).followSslRedirects(false).connectTimeout(30,TimeUnit.SECONDS)
        .readTimeout(45,TimeUnit.SECONDS).callTimeout(15,TimeUnit.MINUTES).build();
    private Session current;
    private boolean busy, destroyed, nnapiBusy;
    private static final class Session {
        final String id;
        final Pack pack;
        volatile boolean cancelled;
        long engine;
        Call request;
        boolean gpu, gpuAttemptFailed;
        Session(String id,Pack pack){this.id=id;this.pack=pack;}
    }
    private boolean available(){return available(SMALL);}
    private boolean available(Pack pack){
        if(pack==null||!AVAILABLE||Build.VERSION.SDK_INT<26)return false;
        ActivityManager am=(ActivityManager)getContext().getSystemService(Context.ACTIVITY_SERVICE);
        if(am==null||am.isLowRamDevice())return false;
        ActivityManager.MemoryInfo info=new ActivityManager.MemoryInfo();am.getMemoryInfo(info);
        return info.totalMem>=pack.minRamGiB*1024L*1024*1024;
    }
    private void memoryCheck(Pack pack){
        ActivityManager am=(ActivityManager)getContext().getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo info=new ActivityManager.MemoryInfo();am.getMemoryInfo(info);
        if(info.lowMemory||info.availMem<(pack==TURBO?1536L:768L)*1024*1024)throw new IllegalStateException("Insufficient available device memory");
    }
    private File dir(){return new File(getContext().getNoBackupFilesDir(),"native-speech-models-v1");}
    private File model(Session s){return new File(dir(),s.pack.file);}
    private static boolean validSession(String id){return id!=null&&id.matches("[A-Za-z0-9_-]{16,100}");}

    private static boolean approvedHost(HttpUrl u){
        if(u==null||!"https".equals(u.scheme())||!u.username().isEmpty()||!u.password().isEmpty()||u.port()!=443)return false;
        // Narrow HTTPS destinations used by Hugging Face Xet/LFS public model redirects.
        String h=u.host();
        return h.equals("huggingface.co")||h.equals("cdn-lfs.huggingface.co")||
            h.equals("cdn-lfs-us-1.hf.co")||h.equals("cdn-lfs-eu-1.hf.co")||
            h.equals("cas-bridge.xethub.hf.co");
    }
    private static void check(Session s){if(s.cancelled)throw new IllegalStateException("Native speech cancelled");}
    private static String hex(byte[] bytes){StringBuilder b=new StringBuilder(bytes.length*2);for(byte v:bytes)b.append(String.format(java.util.Locale.ROOT,"%02x",v&255));return b.toString();}
    private boolean verified(File f,Session s) throws Exception {
        if(!f.isFile()||f.length()!=s.pack.size)return false;
        MessageDigest digest=MessageDigest.getInstance("SHA-256");
        byte[] block=new byte[128*1024];long total=0;
        try(InputStream in=new FileInputStream(f)){int n;while((n=in.read(block))!=-1){check(s);total+=n;if(total>s.pack.size)return false;digest.update(block,0,n);}}
        return total==s.pack.size&&s.pack.sha.equals(hex(digest.digest()));
    }
    private void release(Session s){synchronized(lock){if(s.engine!=0){closeEngine(s.engine);s.engine=0;}}}
    private void cancel(Session s){
        // Called under lock; close is serialized with the active operation.
        s.cancelled=true;
        if(s.request!=null)s.request.cancel();
        if(s.engine!=0)cancelEngine(s.engine);
    }
    private interface Work { JSObject run(Session s) throws Exception; }
    private void submit(PluginCall c,Work work,boolean requirePack){
        final Session s;
        String id=c.getString("session");
        Pack requested=pack(c.getString("pack"));
        if(!available(requested)){c.reject("Native speech unavailable in this build or device memory");return;}
        if(!validSession(id)||(requirePack&&requested==null)){c.reject("Invalid native speech request");return;}
        synchronized(lock){
            if(destroyed||busy||nnapiBusy){c.reject("Native speech is busy or closed");return;}
            if(current!=null&&(!current.id.equals(id)||current.cancelled||current.pack!=requested)){
                release(current);current=null;
            }
            if(current==null)current=new Session(id,requested);
            s=current;busy=true;
        }
        try{worker.execute(()->{
            JSObject result=null;String failure=null;
            try{check(s);result=work.run(s);check(s);}
            catch(Exception|LinkageError e){failure=s.cancelled?"Native speech cancelled":"Native speech failed; retained your recording. Check model and device support.";}
            synchronized(lock){
                busy=false;
                if(s.cancelled||destroyed){release(s);if(current==s)current=null;failure="Native speech cancelled";}
                // Resolve only while this exact session remains authorized by its caller.
                if(failure!=null)c.reject(failure);else c.resolve(result);
            }
        });}catch(java.util.concurrent.RejectedExecutionException rejected){
            synchronized(lock){busy=false;if(current==s){cancel(s);release(s);current=null;}}
            c.reject("Native speech session closed");
        }
    }
    @PluginMethod public void probe(PluginCall call){
        JSObject r=new JSObject();boolean ok=available();
        r.put("available",ok);r.put("backend","native-cpu");
        r.put("vulkanCompiled",ok&&gpuCompiled());
        r.put("npu",false);r.put("pack",SMALL.id);r.put("bytes",SMALL.size);
        JSArray packs=new JSArray();
        for(Pack p:new Pack[]{SMALL,TURBO})if(available(p)){JSObject entry=new JSObject();entry.put("id",p.id);entry.put("bytes",p.size);packs.put(entry);}
        r.put("packs",packs);
        // Hardware execution/speed is deliberately not inferred from a driver name or SoC.
        r.put("gpuVerified",false);call.resolve(r);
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
    @PluginMethod public void status(PluginCall c){submit(c,s->{JSObject r=new JSObject();r.put("installed",verified(model(s),s));return r;},true);}
    @PluginMethod public void install(PluginCall c){
        if(!Boolean.TRUE.equals(c.getBoolean("confirmed"))){c.reject("Confirm public model download");return;}
        submit(c,s->{
            File dest=model(s);
            if(verified(dest,s)){JSObject r=new JSObject();r.put("installed",true);return r;}
            File folder=dir();if(!folder.mkdirs()&&!folder.isDirectory())throw new IllegalStateException("Model folder unavailable");
            if(new StatFs(folder.getAbsolutePath()).getAvailableBytes()<s.pack.size+32L*1024*1024)throw new IllegalStateException("Insufficient private device storage");
            // Only clean our own interrupted public-model installation files.
            File[] stale=folder.listFiles((parent,name)->name.startsWith("whisper-")&&name.endsWith(".partial"));
            if(stale!=null)for(File f:stale)if(f.isFile())f.delete();
            File tmp=File.createTempFile("whisper-", ".partial",folder);
            try{
                MessageDigest digest=MessageDigest.getInstance("SHA-256");
                long loaded=0;HttpUrl target=HttpUrl.get(s.pack.url);
                for(int redirect=0;;redirect++){
                    check(s);if(redirect>5||!approvedHost(target))throw new IllegalStateException("Denied model redirect");
                    Request req=new Request.Builder().url(target).header("Accept-Encoding","identity").get().build();
                    Call request=downloader.newCall(req);
                    synchronized(lock){check(s);s.request=request;}
                    try(Response response=request.execute()){
                        if(response.isRedirect()){
                            String location=response.header("Location");
                            target=location==null?null:target.resolve(location);continue;
                        }
                        ResponseBody body=response.body();
                        if(!response.isSuccessful()||body==null||(body.contentLength()>=0&&body.contentLength()!=s.pack.size))throw new IllegalStateException("Model length mismatch");
                        byte[] block=new byte[128*1024];long last=0;
                        try(InputStream in=body.byteStream();FileOutputStream out=new FileOutputStream(tmp)){
                            int n;while((n=in.read(block))!=-1){check(s);loaded+=n;if(loaded>s.pack.size)throw new IllegalStateException("Model too large");
                                out.write(block,0,n);digest.update(block,0,n);
                                if(loaded-last>=1024*1024){last=loaded;progress(s,loaded);}
                            }out.getFD().sync();
                        }
                        break;
                    }finally{synchronized(lock){if(s.request==request)s.request=null;}}
                }
                if(loaded!=s.pack.size||!s.pack.sha.equals(hex(digest.digest())))throw new IllegalStateException("Model integrity failure");
                synchronized(lock){check(s);release(s);Files.move(tmp.toPath(),dest.toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);}
                progress(s,s.pack.size);JSObject r=new JSObject();r.put("installed",true);return r;
            }finally{tmp.delete();}
        },true);
    }
    private void progress(Session s,long loaded){
        synchronized(lock){if(s.cancelled||destroyed)return;JSObject p=new JSObject();p.put("session",s.id);p.put("loaded",loaded);p.put("total",s.pack.size);notifyListeners("modelProgress",p);}
    }
    @PluginMethod public void transcribe(PluginCall c){
        final String encoded=c.getString("pcm16"),language="auto";
        final boolean requestGpu=Boolean.TRUE.equals(c.getBoolean("experimentalVulkan"));
        if(encoded==null||encoded.length()<4||encoded.length()>1066668){c.reject("Invalid bounded audio clip");return;}
        submit(c,s->{
            byte[] pcm=Base64.decode(encoded,Base64.NO_WRAP);
            if(pcm.length<2||pcm.length>800000||(pcm.length&1)!=0)throw new IllegalArgumentException("Invalid PCM clip");
            boolean gpu=requestGpu&&!s.gpuAttemptFailed&&gpuCompiled()&&Build.SUPPORTED_ABIS.length>0&&"arm64-v8a".equals(Build.SUPPORTED_ABIS[0])&&!Build.FINGERPRINT.contains("generic");
            if(s.engine==0||s.gpu!=gpu){
                release(s);
                if(!verified(model(s),s))throw new IllegalStateException("Install verified model first");
                check(s);memoryCheck(s.pack);
                long pointer=openEngine(model(s).getAbsolutePath(),Math.max(1,Math.min(6,Runtime.getRuntime().availableProcessors()-2)),gpu);
                synchronized(lock){s.engine=pointer;s.gpu=gpu;if(s.cancelled)cancelEngine(pointer);}
            }
            check(s);
            byte[] output;
            try{output=runEngine(s.engine,pcm,language);}
            catch(IllegalStateException failure){
                // A recoverable Vulkan failure can retry once on native CPU.
                // Fatal driver/process crashes still require a CPU-only build.
                if(!gpu||s.cancelled)throw failure;
                s.gpuAttemptFailed=true;
                release(s);check(s);memoryCheck(s.pack);
                long cpu=openEngine(model(s).getAbsolutePath(),Math.max(1,Math.min(6,Runtime.getRuntime().availableProcessors()-2)),false);
                synchronized(lock){s.engine=cpu;s.gpu=false;if(s.cancelled)cancelEngine(cpu);}
                check(s);output=runEngine(cpu,pcm,language);
            }
            check(s);
            if(output==null||output.length>2*1024*1024)throw new IllegalStateException("Invalid speech output");
            return new JSObject(new String(output,StandardCharsets.UTF_8));
        },true);
    }
    @PluginMethod public void close(PluginCall c){
        String id=c.getString("session");
        synchronized(lock){if(current!=null&&current.id.equals(id)){Session s=current;cancel(s);if(!busy){release(s);current=null;}}}
        c.resolve();
    }
    @Override protected void handleOnDestroy(){
        synchronized(lock){destroyed=true;if(current!=null){cancel(current);if(!busy){release(current);current=null;}}}
        worker.shutdown();
    }
}
