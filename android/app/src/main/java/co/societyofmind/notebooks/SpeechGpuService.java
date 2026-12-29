package co.societyofmind.notebooks;

import android.app.Service;
import android.content.Intent;
import android.os.Binder;
import android.os.Build;
import android.os.IBinder;
import android.os.Parcel;
import android.os.Process;
import java.io.ByteArrayOutputStream;

/** Transcription on the graphics chip, in a process of its own. A driver that fails there
 * ends this process and not the app, which then carries on with the processor. The sound
 * arrives from the app and the text goes back to it; nothing else is read or kept. */
public final class SpeechGpuService extends Service {
    static final int OPEN=IBinder.FIRST_CALL_TRANSACTION,FEED=OPEN+1,TRANSCRIBE=OPEN+2,PROBE=OPEN+3,CANCEL=OPEN+4,CLOSE=OPEN+5;
    /** What one call may carry; the system allows a little under 1 MB for all of them together. */
    static final int PIECE=256*1024,LONGEST=960_000;
    /** One engine for the life of this process: which one, the app says with its first call. */
    private static String loaded="";
    private void load(String kind){
        if(kind!=null&&kind.equals(loaded))return;if(!loaded.isEmpty()||!("opencl".equals(kind)||"vulkan".equals(kind)))throw new IllegalStateException("Another graphics engine");
        try{
            if("opencl".equals(kind)){
                // The chip's own code is made once and kept: without that it takes the better part of a minute each time.
                java.io.File kept=new java.io.File(getCacheDir(),"speech-opencl");if(!kept.isDirectory()&&!kept.mkdirs())throw new IllegalStateException("No room for the graphics engine");
                android.system.Os.setenv("GGML_OPENCL_KERNEL_CACHE_DIR",kept.getAbsolutePath(),true);
            // The simulated phone of our tests has a graphics chip made of software, which the engine leaves out unless asked.
            }else if(BuildConfig.DEBUG&&"ranchu".equals(Build.HARDWARE))android.system.Os.setenv("GGML_VK_VISIBLE_DEVICES","0",true);
            System.loadLibrary("opencl".equals(kind)?"som_native_speech_opencl":"som_native_speech_gpu");loaded=kind;
        }catch(LinkageError e){throw new IllegalStateException("No "+kind+" on this device");}catch(android.system.ErrnoException e){throw new IllegalStateException("No graphics engine");}
    }
    private static native long openEngine(String path,String vad,int threads,boolean gpu);
    private static native String gpuName(long engine);
    private static native byte[] runEngine(long engine,byte[] pcm,String language);
    private static native byte[] probeEngine(long engine,byte[] pcm);
    private static native void cancelEngine(long engine);
    private static native void closeEngine(long engine);

    private final Object lock=new Object();
    private final ByteArrayOutputStream sound=new ByteArrayOutputStream();
    private long engine;private boolean working;
    private final Binder binder=new Binder(){
        @Override protected boolean onTransact(int code,Parcel in,Parcel out,int flags)throws android.os.RemoteException{
            if(code<OPEN||code>CLOSE)return super.onTransact(code,in,out,flags);
            if(Binder.getCallingUid()!=Process.myUid())throw new SecurityException("Not this app");
            try{answer(code,in,out);}catch(Exception|LinkageError e){if(out!=null){out.setDataPosition(0);out.setDataSize(0);out.writeException(new IllegalStateException(e.getMessage()==null?"graphics engine":e.getMessage()));}}
            return true;
        }
    };
    private void answer(int code,Parcel in,Parcel out){
        if(code==CANCEL){synchronized(lock){if(engine!=0)cancelEngine(engine);}return;}
        if(code==FEED){
            byte[] piece=in.createByteArray();
            synchronized(lock){if(working||piece==null||piece.length>PIECE||sound.size()+piece.length>LONGEST)throw new IllegalStateException();sound.write(piece,0,piece.length);}
            out.writeNoException();return;
        }
        byte[] pcm;synchronized(lock){if(working)throw new IllegalStateException();working=true;pcm=sound.toByteArray();sound.reset();}
        // Behind whoever writes or scrolls, like the app's own engine.
        try{Process.setThreadPriority(AndroidSpeechNative.BEHIND);}catch(RuntimeException ignored){}
        try{
            if(code==OPEN){close();load(in.readString());long made=openEngine(in.readString(),in.readString(),in.readInt(),true);synchronized(lock){engine=made;}out.writeNoException();out.writeString(gpuName(made));}
            else if(code==CLOSE){close();out.writeNoException();}
            else{if(engine==0)throw new IllegalStateException();byte[] text=code==PROBE?probeEngine(engine,pcm):runEngine(engine,pcm,"auto");if(text==null||text.length>PIECE)throw new IllegalStateException();out.writeNoException();out.writeByteArray(text);}
        }finally{synchronized(lock){working=false;}}
    }
    private void close(){long old;synchronized(lock){old=engine;engine=0;}if(old!=0)closeEngine(old);}
    @Override public IBinder onBind(Intent intent){return binder;}
    /** Nobody needs it any more: end the process, so that the chip's memory is free at once. */
    @Override public boolean onUnbind(Intent intent){stopSelf();Process.killProcess(Process.myPid());return false;}
}
