package co.societyofmind.notebooks;

import android.app.ActivityManager;
import android.content.Context;
import android.os.StatFs;
import android.util.AtomicFile;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.JSArray;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.nio.*;
import java.nio.file.*;
import java.security.MessageDigest;
import java.util.Locale;
import java.util.concurrent.*;
import org.json.JSONObject;
import okhttp3.*;

/** Anonymous local speaker activity only. No raw PCM leaves the webview, and
 * model tensor inputs, outputs and per-meeting state are never persisted/logged. */
@CapacitorPlugin(name="AndroidSpeakerNative")
public final class AndroidSpeakerNative extends Plugin {
    static final String MODEL="nemotron3-diarization-fp32";
    static final long TOTAL=398487914L;
    static final String BACKEND="native-cpu";
    static final String ROOT="https://huggingface.co/onnx-community/Nemotron-3-Diarization-ONNX/resolve/353b6f8ad2cac3580e982d7fbdf0a010786b0406/onnx/";
    static final String[] NAMES={"model.onnx","model.onnx_data"};
    static final long[] SIZES={303466L,398184448L};
    static final String[] HASHES={"12a7c98fc1ee6ec98ea728c7ffd9fcf6b245f3c9c1ea9f7c2a7cc47c023e3f9d","c293d9b5930eb9f6172f095ced052c0d1bbdbeb2594a115497583ca209b1dbd6"};
    static final String FIXTURE="exclusive-synthetic-quiet-v1";
    final Object lock=new Object();
    final ExecutorService worker=Executors.newSingleThreadExecutor();
    final OkHttpClient downloader=new OkHttpClient.Builder().cookieJar(CookieJar.NO_COOKIES).followRedirects(false).followSslRedirects(false).connectTimeout(30,TimeUnit.SECONDS).readTimeout(60,TimeUnit.SECONDS).callTimeout(30,TimeUnit.MINUTES).build();
    private Session current;private boolean busy,destroyed;
    static final class Session {
        final String id;volatile boolean cancelled;volatile Call download;volatile SpeakerOrtEngine engine;String fingerprint;
        Session(String id){this.id=id;}
    }
    boolean capable(){if(android.os.Build.VERSION.SDK_INT<26)return false;ActivityManager a=(ActivityManager)getContext().getSystemService(Context.ACTIVITY_SERVICE);if(a==null||a.isLowRamDevice())return false;ActivityManager.MemoryInfo m=new ActivityManager.MemoryInfo();a.getMemoryInfo(m);return m.totalMem>=5000000000L;}
    void memory(){ActivityManager a=(ActivityManager)getContext().getSystemService(Context.ACTIVITY_SERVICE);ActivityManager.MemoryInfo m=new ActivityManager.MemoryInfo();a.getMemoryInfo(m);if(m.lowMemory||m.availMem<1500000000L)throw new IllegalStateException("Speaker local memory unavailable");}
    File dir(){return new File(getContext().getNoBackupFilesDir(),"native-speaker-model-v1");}
    AtomicFile receipt(){return new AtomicFile(new File(dir(),"verified-runtime-v1.json"));}
    static void check(Session s){if(s.cancelled)throw new IllegalStateException("Speaker session cancelled");}
    static String hex(byte[] b){StringBuilder s=new StringBuilder();for(byte x:b)s.append(String.format(Locale.ROOT,"%02x",x&255));return s.toString();}
    static String digest(byte[] b)throws Exception{return hex(MessageDigest.getInstance("SHA-256").digest(b));}
    File asset(int i){return new File(dir(),NAMES[i]);}
    boolean exact(int i,Session s)throws Exception{File f=asset(i);if(!f.isFile()||Files.isSymbolicLink(f.toPath())||f.length()!=SIZES[i])return false;MessageDigest d=MessageDigest.getInstance("SHA-256");long n=0;try(InputStream in=new FileInputStream(f)){byte[] b=new byte[262144];for(int k;(k=in.read(b))!=-1;){check(s);n+=k;if(n>SIZES[i])return false;d.update(b,0,k);}}return n==SIZES[i]&&HASHES[i].equals(hex(d.digest()));}
    String stamp()throws Exception{String v=SpeakerOrtEngine.VERSION;for(int i=0;i<2;i++){File f=asset(i);if(!f.isFile()||Files.isSymbolicLink(f.toPath())||f.length()!=SIZES[i])throw new IOException("Speaker model unavailable");v+=":"+HASHES[i]+":"+f.lastModified();}return v;}
    boolean installed(Session s)throws Exception{try{String stamp=stamp();AtomicFile r=receipt();if(r.getBaseFile().length()>4096||new File(r.getBaseFile()+".bak").length()>4096)return false;byte[] b=r.readFully();if(b.length>4096)return false;JSONObject row=new JSONObject(new String(b,java.nio.charset.StandardCharsets.UTF_8));if(!MODEL.equals(row.optString("modelId"))||!FIXTURE.equals(row.optString("fixture"))||!BACKEND.equals(row.optString("backend"))||!stamp.equals(row.optString("fingerprint")))return false;if(stamp.equals(s.fingerprint))return true;if(!exact(0,s)||!exact(1,s))return false;s.fingerprint=stamp;return true;}catch(Exception e){check(s);return false;}}
    void cancel(Session s){s.cancelled=true;Call c=s.download;if(c!=null)c.cancel();SpeakerOrtEngine e=s.engine;if(e!=null)e.cancel();}
    void release(Session s){cancel(s);SpeakerOrtEngine e=s.engine;s.engine=null;if(e!=null)try{e.close();}catch(Exception ignored){}s.fingerprint=null;}
    interface Work{JSObject run(Session s)throws Exception;}
    void submit(PluginCall c,Work w){String id=c.getString("session");if(!capable()||id==null||!id.matches("[A-Za-z0-9_-]{16,80}")||!MODEL.equals(c.getString("modelId"))){c.reject("Local speaker runtime unavailable");return;}
      final Session s,old;synchronized(lock){if(destroyed||busy){c.reject("Local speaker runtime busy or closed");return;}old=current!=null&&(!current.id.equals(id)||current.cancelled)?current:null;if(current==null||old!=null)current=new Session(id);s=current;busy=true;}
      try{worker.execute(()->{JSObject result=null;boolean failed=false;try{if(old!=null)release(old);check(s);result=w.run(s);check(s);}catch(Exception|LinkageError e){failed=true;}
        synchronized(lock){busy=false;if(failed||s.cancelled||destroyed){release(s);if(current==s)current=null;c.reject("Local speaker integrity, runtime or request unavailable");}else c.resolve(result);}
      });}catch(RejectedExecutionException e){synchronized(lock){busy=false;if(current==s)current=null;}c.reject("Local speaker runtime closed");}}
    JSObject row(boolean ready){JSObject r=new JSObject();r.put("available",capable());r.put("modelId",MODEL);r.put("bytes",TOTAL);r.put("runtimeCandidate",true);r.put("runtimeBuildVerified",BuildConfig.SOM_SPEAKER_BUILD_VERIFIED);r.put("runtimeVerified",ready);r.put("installed",ready);r.put("verified",ready);r.put("backend",BACKEND);return r;}
    @PluginMethod public void probe(PluginCall c){c.resolve(row(false));}
    @PluginMethod public void status(PluginCall c){submit(c,s->row(installed(s)));}
    @PluginMethod public void install(PluginCall c){if(!Boolean.TRUE.equals(c.getBoolean("confirmed"))){c.reject("Confirm the public local speaker model download");return;}submit(c,s->{if(installed(s))return row(true);if(!dir().mkdirs()&&!dir().isDirectory())throw new IOException("Storage unavailable");if(new StatFs(dir().getAbsolutePath()).getAvailableBytes()<TOTAL+64*1024*1024L)throw new IOException("Storage unavailable");File[] partial=dir().listFiles((parent,name)->name.startsWith("speaker-")&&name.endsWith(".partial"));if(partial!=null)for(File f:partial)if(f.isFile())f.delete();long base=0;for(int i=0;i<2;i++){if(!exact(i,s))download(i,base,s);base+=SIZES[i];progress(s,base);}fixture(s);return row(true);});}
    void progress(Session s,long n){synchronized(lock){if(s.cancelled||destroyed)return;JSObject r=new JSObject();r.put("session",s.id);r.put("loaded",n);r.put("total",TOTAL);notifyListeners("modelProgress",r);}}
    static boolean allowed(HttpUrl u){return u!=null&&"https".equals(u.scheme())&&u.port()==443&&u.username().isEmpty()&&u.password().isEmpty()&&NativeModelPolicy.allowedHost(u.host());}
    void download(int i,long base,Session s)throws Exception{
        File tmp=File.createTempFile("speaker-",".partial",dir());try{MessageDigest d=MessageDigest.getInstance("SHA-256");long n=0,last=0;HttpUrl u=HttpUrl.get(ROOT+NAMES[i]);
         for(int redirects=0;;redirects++){check(s);if(redirects>5||!allowed(u))throw new IOException("Redirect denied");Call request=downloader.newCall(new Request.Builder().url(u).header("Accept-Encoding","identity").get().build());synchronized(lock){check(s);s.download=request;}
            try(Response r=request.execute()){if(r.isRedirect()){String l=r.header("Location");u=l==null?null:u.resolve(l);continue;}ResponseBody body=r.body();if(!r.isSuccessful()||body==null||body.contentLength()>=0&&body.contentLength()!=SIZES[i])throw new IOException("Speaker download unavailable");byte[] b=new byte[262144];try(InputStream in=body.byteStream();FileOutputStream out=new FileOutputStream(tmp)){for(int k;(k=in.read(b))!=-1;){check(s);n+=k;if(n>SIZES[i])throw new IOException("Speaker oversize");d.update(b,0,k);out.write(b,0,k);if(n-last>=4*1024*1024){last=n;progress(s,base+n);}}out.getFD().sync();}break;}finally{s.download=null;}}
         if(n!=SIZES[i]||!HASHES[i].equals(hex(d.digest())))throw new IOException("Speaker integrity");
         synchronized(lock){check(s);receipt().delete();Files.move(tmp.toPath(),asset(i).toPath(),StandardCopyOption.ATOMIC_MOVE,StandardCopyOption.REPLACE_EXISTING);}
        }finally{tmp.delete();}
    }
    float[] fixtureAsset(String name,int count,String sha)throws Exception{byte[] b=new byte[count*4];try(DataInputStream in=new DataInputStream(getContext().getAssets().open(name+".f32le"))){in.readFully(b);if(in.read()!=-1||!sha.equals(digest(b)))throw new IOException("Speaker fixture integrity");}return floats(b,count);}
    void fixture(Session s)throws Exception{if(!exact(0,s)||!exact(1,s))throw new IOException("Speaker model integrity");memory();try(SpeakerOrtEngine e=new SpeakerOrtEngine(asset(0).getAbsolutePath())){
        synchronized(lock){check(s);s.engine=e;}try{e.fixture(fixtureAsset("quiet",101*128,"0d862eeab187d458a4ec43c3964c0a30780b948f465aed05d4b7fa2131652d97"),101,false);check(s);e.fixture(fixtureAsset("speech",275*128,"616cf22f14e9c55813bcfb4a70656716d62b84cd7dee0990de328b1e49224d0b"),275,true);check(s);}finally{s.engine=null;}
      }String stamp=stamp();byte[] b=new JSONObject().put("modelId",MODEL).put("fixture",FIXTURE).put("backend",BACKEND).put("fingerprint",stamp).toString().getBytes(java.nio.charset.StandardCharsets.UTF_8);
      synchronized(lock){check(s);AtomicFile r=receipt();FileOutputStream out=r.startWrite();try{out.write(b);r.finishWrite(out);}catch(Exception e){r.failWrite(out);throw e;}s.fingerprint=stamp;}}
    static float[] floats(byte[] b,int n){if(b.length!=n*4)throw new IllegalArgumentException("Speaker tensor length");float[] f=new float[n];ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN).asFloatBuffer().get(f);SpeakerOrtEngine.valid(f,n);return f;}
    static float[] decode(String x,int n){if(x==null||x.length()!=4*((n*4+2)/3))throw new IllegalArgumentException("Speaker encoded tensor size");return floats(Base64.decode(x,Base64.NO_WRAP),n);}
    static String encode(float[] f){ByteBuffer b=ByteBuffer.allocate(f.length*4).order(ByteOrder.LITTLE_ENDIAN);b.asFloatBuffer().put(f);return Base64.encodeToString(b.array(),Base64.NO_WRAP);}
    @PluginMethod public void infer(PluginCall c){submit(c,s->{Integer frames=c.getInt("frames"),cache=c.getInt("cacheFrames");if(frames==null||frames<1||frames>3040||cache==null||cache<0||cache>304)throw new IllegalArgumentException("Speaker dimensions");JSArray ar=c.getArray("attention");if(ar==null||ar.length()!=cache+(frames+7)/8)throw new IllegalArgumentException("Speaker mask");long[] mask=new long[ar.length()];for(int i=0;i<mask.length;i++){Object o=ar.get(i);if(!(o instanceof Number)||((Number)o).doubleValue()!=0&&((Number)o).doubleValue()!=1)throw new IllegalArgumentException("Speaker mask");mask[i]=((Number)o).longValue();}
      if(!installed(s))throw new IOException("Speaker model not verified");if(s.engine==null){memory();SpeakerOrtEngine e=new SpeakerOrtEngine(asset(0).getAbsolutePath());synchronized(lock){if(s.cancelled){e.close();check(s);}s.engine=e;}}SpeakerOrtEngine.Result r=s.engine.infer(decode(c.getString("features"),frames*128),frames,decode(c.getString("cached"),cache*512),mask);check(s);JSObject o=new JSObject();o.put("logits",encode(r.logits));o.put("emb",encode(r.emb));o.put("sil",encode(r.sil));o.put("verified",true);return o;});}
    @PluginMethod public void close(PluginCall c){synchronized(lock){Session s=current;if(s!=null&&s.id.equals(c.getString("session"))){cancel(s);if(!busy){current=null;worker.execute(()->release(s));}}}c.resolve();}
    @Override protected void handleOnDestroy(){synchronized(lock){destroyed=true;Session s=current;if(s!=null){cancel(s);if(!busy){current=null;worker.execute(()->release(s));}}worker.shutdown();}super.handleOnDestroy();}
}
