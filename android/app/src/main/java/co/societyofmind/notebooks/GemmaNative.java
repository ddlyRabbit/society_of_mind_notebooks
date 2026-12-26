package co.societyofmind.notebooks;

import android.app.ActivityManager;
import android.content.ComponentCallbacks2;
import android.content.Context;
import android.content.res.Configuration;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.os.Build;
import android.os.StatFs;
import android.util.AtomicFile;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import okhttp3.Call;
import okhttp3.CookieJar;
import okhttp3.HttpUrl;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.ResponseBody;
import org.json.JSONObject;

/** Gemma 4 E4B on this phone: meeting notes and handwriting. The model is a public
 *  file, downloaded only after the person agrees, and checked byte for byte.
 *  Transcripts, notes and handwriting never leave the phone. */
@CapacitorPlugin(name="GemmaNative")
public final class GemmaNative extends Plugin {
    static final String RUNTIME="litert-lm-0.21.0";
    /** One public file, named exactly. */
    static final class Model{
        final String id,file,sha,url;final long size,free;
        Model(String id,String name,String revision,String sha,long size,long free){this.id=id;this.file=name+".litertlm";this.sha=sha;this.size=size;this.free=free;
            this.url="https://huggingface.co/litert-community/"+name+"-litert-lm/resolve/"+revision+"/"+file;}
    }
    static final Model LARGE=new Model("gemma-4-e4b","gemma-4-E4B-it","28299f30ee4d43294517a4ac93abd6163412f07f","0b2a8980ce155fd97673d8e820b4d29d9c7d99b8fa6806f425d969b145bd52e0",3659530240L,2_800_000_000L);
    static final Model SMALL=new Model("gemma-4-e2b","gemma-4-E2B-it","c6a1202a829ddd234650c1adaebfa7215c935c8b","3bbd6af6e175fec302cf1a0ebbbf13a0dd15a446215e20abec980042d9f27415",2481831936L,1_800_000_000L);
    /** Google lists 12 GB phones for the large model and 8 GB for the small one. A phone
     *  reports somewhat less than it was sold with. */
    static final long MEMORY=10_000_000_000L,SMALL_MEMORY=6_800_000_000L,TEST_MEMORY=5_500_000_000L,SPARE=700L*1024*1024;
    private static final long IDLE_SECONDS=20,GPU_SECONDS=120;
    private final ScheduledExecutorService watch=Executors.newSingleThreadScheduledExecutor();
    private final Object lock=new Object();
    private final ScheduledExecutorService worker=Executors.newSingleThreadScheduledExecutor();
    private final OkHttpClient downloader=new OkHttpClient.Builder().cookieJar(CookieJar.NO_COOKIES)
        .followRedirects(false).followSslRedirects(false).connectTimeout(30,TimeUnit.SECONDS).readTimeout(60,TimeUnit.SECONDS).build();
    private final Map<String,Session> sessions=new HashMap<>();
    private Model model=LARGE;
    private Session active;
    private GemmaEngine engine;
    private boolean destroyed;
    private int work;
    private ComponentCallbacks2 memoryWatch;
    private static final class Session{
        final String id;volatile boolean cancelled;volatile Call download;String stage="operation";
        Session(String id){this.id=id;}
        void check(){if(cancelled)throw new IllegalStateException("Cancelled");}
    }
    private interface Work{JSObject run(Session s)throws Exception;}

    @Override public void load(){
        model=choose(totalMemory());
        engine=new GemmaEngine(model(),dir());
        memoryWatch=new ComponentCallbacks2(){
            @Override public void onTrimMemory(int level){if(level==TRIM_MEMORY_RUNNING_CRITICAL||level>=TRIM_MEMORY_BACKGROUND)onLowMemory();}
            @Override public void onLowMemory(){later(()->engine.close(),0);}
            @Override public void onConfigurationChanged(Configuration c){}
        };
        getContext().registerComponentCallbacks(memoryWatch);
        later(this::removeOldModels,5);
    }
    /** Earlier test builds kept another notes model here; its 1.4 GB are not needed now. */
    private void removeOldModels(){
        File old=new File(getContext().getNoBackupFilesDir(),"native-summary-model-v1");
        File[] files=old.listFiles();if(files!=null)for(File f:files)if(f.isFile())f.delete();
        old.delete();
    }
    private void later(Runnable r,long seconds){try{worker.schedule(r,seconds,TimeUnit.SECONDS);}catch(RejectedExecutionException ignored){}}
    private File dir(){return new File(getContext().getNoBackupFilesDir(),"gemma-v1");}
    private File model(){return new File(dir(),model.file);}
    private File partial(){return new File(dir(),model.file+".partial");}
    private AtomicFile receipt(){return new AtomicFile(new File(dir(),"verified.json"));}

    /** The large model wherever it fits; a phone keeps the same one from then on. */
    static Model choose(long memory){return memory>=MEMORY?LARGE:SMALL;}
    /** Null when this phone can run its model, otherwise why it cannot. */
    static String unsupported(int sdk,String[] abis,boolean lowRam,long memory,boolean testBuild){
        if(sdk<26)return "version";
        if(!Arrays.asList(abis).contains("arm64-v8a")&&!Arrays.asList(abis).contains("x86_64"))return "processor";
        return lowRam||memory<(testBuild?TEST_MEMORY:SMALL_MEMORY)?"memory":null;
    }
    private long totalMemory(){
        ActivityManager am=(ActivityManager)getContext().getSystemService(Context.ACTIVITY_SERVICE);if(am==null)return 0;
        ActivityManager.MemoryInfo m=new ActivityManager.MemoryInfo();am.getMemoryInfo(m);return m.totalMem;
    }
    private String unsupported(){
        ActivityManager am=(ActivityManager)getContext().getSystemService(Context.ACTIVITY_SERVICE);if(am==null)return "memory";
        ActivityManager.MemoryInfo m=new ActivityManager.MemoryInfo();am.getMemoryInfo(m);
        return unsupported(Build.VERSION.SDK_INT,Build.SUPPORTED_64_BIT_ABIS,am.isLowRamDevice(),m.totalMem,BuildConfig.DEBUG);
    }
    private void memoryCheck(){
        ActivityManager am=(ActivityManager)getContext().getSystemService(Context.ACTIVITY_SERVICE);
        ActivityManager.MemoryInfo m=new ActivityManager.MemoryInfo();am.getMemoryInfo(m);
        if(m.lowMemory||m.availMem<model.free)throw NativeModelPolicy.failure("memory");
    }
    private JSObject row(boolean ready,String backend){
        JSObject r=new JSObject();r.put("modelId",model.id);r.put("bytes",model.size);r.put("runtime",RUNTIME);
        r.put("installed",ready);r.put("verified",ready);r.put("backend",backend);return r;
    }
    @PluginMethod public void probe(PluginCall call){
        String reason=unsupported();JSObject r=new JSObject();r.put("modelId",model.id);r.put("bytes",model.size);
        r.put("available",reason==null);r.put("reason",reason);call.resolve(r);
    }
    /** The receipt names the exact file, so the 3.7 GB are not read again each time. */
    private String verifiedBackend(){
        try{
            AtomicFile f=receipt();if(f.getBaseFile().length()>4096)return null;
            JSONObject row=new JSONObject(new String(f.readFully(),StandardCharsets.UTF_8));String backend=row.optString("backend");
            return stamp().equals(row.optString("stamp"))&&("gpu".equals(backend)||"cpu".equals(backend))?backend:null;
        }catch(Exception e){return null;}
    }
    private String stamp(){
        File f=model();if(!f.isFile()||NativeFiles.isSymbolicLink(f)||f.length()!=model.size)throw NativeModelPolicy.failure("digest");
        return RUNTIME+":"+model.sha+":"+f.lastModified();
    }
    private void submit(PluginCall call,Work task){
        String id=call.getString("session");String reason=unsupported();
        if(reason!=null){call.reject("Gemma 4 is not available on this phone ("+reason+")");return;}
        if(id==null||!id.matches("[A-Za-z0-9_-]{16,80}")||!model.id.equals(call.getString("modelId"))){call.reject("Invalid request");return;}
        final Session s;
        synchronized(lock){
            if(destroyed){call.reject("Gemma 4 is closed");return;}
            Session known=sessions.get(id);if(known==null){known=new Session(id);sessions.put(id,known);}s=known;work++;
        }
        try{worker.execute(()->{
            JSObject result=null;String failure=null;
            synchronized(lock){active=s;}
            try{s.stage="operation";s.check();result=task.run(s);s.check();}
            catch(Exception|LinkageError e){failure=NativeModelPolicy.diagnostic(s.stage,e);}
            synchronized(lock){active=null;work--;}
            if(s.cancelled)call.reject("Cancelled");else if(failure!=null)call.reject(message(failure));else call.resolve(result);
            idle();
        });}catch(RejectedExecutionException e){synchronized(lock){work--;}call.reject("Gemma 4 is closed");}
    }
    static String message(String failure){
        if(failure.endsWith(":memory"))return "There is not enough free memory right now. Close a few apps and try again.";
        if(failure.endsWith(":missing"))return "Download Gemma 4 first.";
        if(failure.endsWith(":storage"))return "There is not enough free space on this phone. Gemma 4 needs about 4.5 GB.";
        if(failure.matches(".*:(dns|tls|timeout|connect|route|interrupted|io)"))return "The download stopped. Check the connection and try again; it continues where it stopped.";
        return "Gemma 4 could not finish ("+failure+").";
    }
    /** Gives the memory back soon after the last user of the model has closed. */
    private void idle(){
        later(()->{boolean free;synchronized(lock){free=work==0&&sessions.isEmpty();}if(free)engine.close();},IDLE_SECONDS);
    }
    @PluginMethod public void close(PluginCall call){
        String id=call.getString("session");
        synchronized(lock){Session s=sessions.remove(id);if(s!=null){s.cancelled=true;Call c=s.download;if(c!=null)c.cancel();if(active==s)engine.cancel();}}
        idle();call.resolve();
    }
    @PluginMethod public void status(PluginCall call){submit(call,s->{String b=verifiedBackend();return row(b!=null,b);});}
    @PluginMethod public void install(PluginCall call){
        if(!Boolean.TRUE.equals(call.getBoolean("confirmed"))){call.reject("Confirm the download first");return;}
        submit(call,s->{
            String known=verifiedBackend();if(known!=null)return row(true,known);
            s.stage="install-integrity";if(!exact(model(),s)){model().delete();download(s);}
            engine.close();engine.forgetGpuFailure();return row(true,selfTest(s));
        });
    }
    @PluginMethod public void generate(PluginCall call){
        final String system=call.getString("system"),user=call.getString("user"),regex=call.getString("regex"),picture=call.getString("png");final byte[] png;
        try{
            bounded(system,8000);bounded(user,16000);bounded(regex,24000);
            png=picture==null?null:picture(picture);
        }catch(IllegalArgumentException e){call.reject("Invalid request");return;}
        submit(call,s->{
            String known=verifiedBackend();if(known==null)throw NativeModelPolicy.failure("missing");
            open(s,"gpu".equals(known));long start=System.nanoTime();
            String text=engine.answer(system,user,regex,png);
            JSObject r=row(true,engine.backend());r.put("text",text);r.put("ms",(System.nanoTime()-start)/1_000_000L);return r;
        });
    }
    private void open(Session s,boolean gpu)throws Exception{
        if(engine.isOpen())return;
        memoryCheck();s.check();engine.open(gpu);s.check();
    }
    private static void bounded(String v,int max){
        if(v==null||v.isEmpty()||v.indexOf('\0')>=0||v.getBytes(StandardCharsets.UTF_8).length>max)throw new IllegalArgumentException("Invalid text");
    }
    static byte[] picture(String base64){
        if(base64.isEmpty()||base64.length()>4*1024*1024)throw new IllegalArgumentException("Invalid picture");
        byte[] b=Base64.decode(base64,Base64.DEFAULT);
        if(b.length<33||(b[0]&255)!=137||b[1]!='P'||b[2]!='N'||b[3]!='G')throw new IllegalArgumentException("Invalid picture");
        return b;
    }

    private boolean exact(File file,Session s)throws Exception{
        if(!file.isFile()||NativeFiles.isSymbolicLink(file)||file.length()!=model.size)return false;
        MessageDigest digest=MessageDigest.getInstance("SHA-256");byte[] block=new byte[1024*1024];
        try(InputStream in=new FileInputStream(file)){for(int got;(got=in.read(block))!=-1;){s.check();digest.update(block,0,got);}}
        StringBuilder hex=new StringBuilder();for(byte b:digest.digest())hex.append(String.format(Locale.ROOT,"%02x",b&255));
        return model.sha.contentEquals(hex);
    }
    private void progress(Session s,long loaded){
        JSObject e=new JSObject();e.put("session",s.id);e.put("loaded",loaded);e.put("total",model.size);notifyListeners("modelProgress",e);
    }
    private static boolean allowed(HttpUrl u){
        return u!=null&&"https".equals(u.scheme())&&u.port()==443&&u.username().isEmpty()&&u.password().isEmpty()&&NativeModelPolicy.allowedHost(u.host());
    }
    /** Continues a download that was cut off, because 3.7 GB rarely come in one go. */
    private void download(Session s)throws Exception{
        s.stage="gemma-download-storage";File d=dir(),temp=partial();
        if(!d.mkdirs()&&!d.isDirectory())throw NativeModelPolicy.failure("storage");
        if(temp.length()>model.size)temp.delete();
        long have=temp.length();
        if(new StatFs(d.getAbsolutePath()).getAvailableBytes()<model.size-have+SPARE)throw NativeModelPolicy.failure("storage");
        HttpUrl url=HttpUrl.get(model.url);
        for(int redirects=0;have<model.size;redirects++){
            s.stage="gemma-download-redirect";s.check();if(redirects>5||!allowed(url))throw NativeModelPolicy.failure("redirect-denied");
            s.stage="gemma-download-connect";
            Request.Builder request=new Request.Builder().url(url).header("Accept-Encoding","identity");
            if(have>0)request.header("Range","bytes="+have+"-");
            Call c=downloader.newCall(request.build());s.download=c;s.check();
            try(Response response=c.execute()){
                if(response.isRedirect()){String to=response.header("Location");url=to==null?null:url.resolve(to);continue;}
                s.stage="gemma-download-response";ResponseBody body=response.body();
                if(!response.isSuccessful())throw NativeModelPolicy.failure("http-"+response.code());
                if(body==null)throw NativeModelPolicy.failure("missing-body");
                boolean more=response.code()==206;if(!more)have=0;
                if(body.contentLength()>=0&&body.contentLength()!=model.size-have)throw NativeModelPolicy.failure("response-length");
                s.stage="gemma-download-body";byte[] block=new byte[262144];long last=have;
                try(InputStream in=body.byteStream();FileOutputStream out=new FileOutputStream(temp,more)){
                    for(int got;(got=in.read(block))!=-1;){
                        s.check();if(have+got>model.size)throw NativeModelPolicy.failure("oversize");out.write(block,0,got);have+=got;
                        if(have-last>=8*1024*1024){last=have;progress(s,have);}
                    }
                    out.getFD().sync();
                }
                break;
            }finally{s.download=null;}
        }
        s.stage="gemma-download-integrity";
        if(have!=model.size)throw new java.io.IOException("Incomplete download");
        if(!exact(temp,s)){temp.delete();throw NativeModelPolicy.failure("digest");}
        s.stage="gemma-download-commit";s.check();receipt().delete();NativeFiles.replace(temp,model());progress(s,model.size);
    }

    /** The model counts as ready only after it has done both jobs correctly here. */
    /** An emulated phone draws its graphics on the computer's processor. */
    private static boolean emulated(){return Build.HARDWARE.matches("ranchu|goldfish");}
    private String selfTest(Session s)throws Exception{
        s.stage="fixture-grounded-selection";
        for(int attempt=0;;attempt++){
            final AtomicBoolean slow=new AtomicBoolean();ScheduledFuture<?> limit=null;
            try{
                open(s,attempt==0&&!emulated());
                // A graphics chip too weak for this would keep the person waiting for minutes each time.
                if("gpu".equals(engine.backend()))limit=watch.schedule(()->{slow.set(true);engine.cancel();},GPU_SECONDS,TimeUnit.SECONDS);
                String task=engine.answer("Answer with one word.","\"Aman will test the tablet by Friday.\"\n\nIn meeting notes, is this a FACT, a TASK still to be done, or an OPEN question?","FACT|TASK|OPEN",null);
                s.check();
                String read=engine.answer("You copy handwriting into text. Write exactly the words in the picture, on one line.","Copy the handwriting.","[^\\x00-\\x1f<>{}\\[\\]\\\\]{1,160}",sample());
                s.check();if(slow.get())throw NativeModelPolicy.failure("slow");
                if(!"TASK".equals(task.trim())||!read.toLowerCase(Locale.ROOT).contains("green"))throw NativeModelPolicy.failure("fixture");
                break;
            }catch(Exception|LinkageError e){
                // A graphics driver that gives wrong or no answers gets one more try on the CPU.
                boolean gpu="gpu".equals(engine.backend());engine.close();if(s.cancelled||!gpu||attempt>0)throw e;
            }finally{if(limit!=null)limit.cancel(false);}
        }
        s.stage="fixture-receipt";String backend=engine.backend();
        byte[] bytes=new JSONObject().put("stamp",stamp()).put("backend",backend).toString().getBytes(StandardCharsets.UTF_8);
        AtomicFile f=receipt();FileOutputStream out=f.startWrite();
        try{out.write(bytes);f.finishWrite(out);}catch(Exception e){f.failWrite(out);throw e;}
        return backend;
    }
    private static byte[] sample(){
        Bitmap b=Bitmap.createBitmap(900,200,Bitmap.Config.ARGB_8888);Canvas c=new Canvas(b);c.drawColor(Color.WHITE);
        Paint p=new Paint(Paint.ANTI_ALIAS_FLAG);p.setColor(Color.rgb(17,17,17));p.setTextSize(96);p.setTypeface(Typeface.create("cursive",Typeface.NORMAL));
        c.drawText("three green boats",60,125,p);
        ByteArrayOutputStream out=new ByteArrayOutputStream();b.compress(Bitmap.CompressFormat.PNG,100,out);b.recycle();return out.toByteArray();
    }
    @Override protected void handleOnDestroy(){
        synchronized(lock){destroyed=true;for(Session s:sessions.values()){s.cancelled=true;Call c=s.download;if(c!=null)c.cancel();}sessions.clear();engine.cancel();}
        if(memoryWatch!=null)getContext().unregisterComponentCallbacks(memoryWatch);
        try{worker.execute(()->engine.close());}catch(RejectedExecutionException ignored){}
        worker.shutdown();watch.shutdownNow();
    }
}
