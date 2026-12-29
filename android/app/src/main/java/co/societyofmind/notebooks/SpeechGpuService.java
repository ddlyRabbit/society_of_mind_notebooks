package co.societyofmind.notebooks;

import android.app.Service;
import android.content.Intent;
import android.os.Binder;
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
    private static boolean loaded;
    private static synchronized void load(){
        if(loaded)return;
        try{
            System.loadLibrary("som_native_speech_gpu");loaded=true;
        }catch(LinkageError e){throw new IllegalStateException("No graphics engine");}
    }
    /** The speech model's largest part as the chip takes it. It is made here once, from the model that the phone has. */
    private String encoder(String model)throws java.io.IOException{
        java.io.File folder=new java.io.File(model).getParentFile(),file=new java.io.File(folder,"speech-encoder-"+BuildConfig.SOM_SPEECH_ENCODER+".tflite"),part=new java.io.File(folder,"speech-encoder.partial");
        byte[] map=asset("speech-encoder.map");long size=Long.parseLong(new String(map,0,20,java.nio.charset.StandardCharsets.US_ASCII).split(" ")[0]);
        if(file.length()==size)return file.getAbsolutePath();
        java.io.File[] old=folder.listFiles((d,n)->n.startsWith("speech-encoder"));if(old!=null)for(java.io.File f:old)f.delete();
        if(new android.os.StatFs(folder.getAbsolutePath()).getAvailableBytes()<size+256L*1024*1024)throw new IllegalStateException(NO_ROOM);
        makeEncoder(model,asset("speech-encoder.head"),map,part.getAbsolutePath());
        try(java.io.RandomAccessFile written=new java.io.RandomAccessFile(part,"rw")){written.getFD().sync();if(written.length()!=size)throw new IllegalStateException("The chip's program is incomplete");}
        if(!part.renameTo(file))throw new IllegalStateException(NO_ROOM);return file.getAbsolutePath();
    }
    static final String NO_ROOM="No room for the graphics chip's program";
    private byte[] asset(String name)throws java.io.IOException{
        try(java.io.InputStream in=getAssets().open(name)){ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] b=new byte[64*1024];for(int n;(n=in.read(b))>0;)out.write(b,0,n);return out.toByteArray();}
    }
    private static native void makeEncoder(String model,byte[] head,byte[] map,String out);
    private static native void useEncoder(String program);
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
    private void answer(int code,Parcel in,Parcel out)throws java.io.IOException{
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
            if(code==OPEN){close();load();String model=in.readString(),vad=in.readString();useEncoder(encoder(model));long made=openEngine(model,vad,in.readInt(),true);synchronized(lock){engine=made;}out.writeNoException();out.writeString(gpuName(made));}
            else if(code==CLOSE){close();out.writeNoException();}
            else{if(engine==0)throw new IllegalStateException();byte[] text=code==PROBE?probeEngine(engine,pcm):runEngine(engine,pcm,"auto");if(text==null||text.length>PIECE)throw new IllegalStateException();out.writeNoException();out.writeByteArray(text);}
        }finally{synchronized(lock){working=false;}}
    }
    private void close(){long old;synchronized(lock){old=engine;engine=0;}if(old!=0)closeEngine(old);}
    @Override public IBinder onBind(Intent intent){return binder;}
    /** Nobody needs it any more: end the process, so that the chip's memory is free at once. */
    @Override public boolean onUnbind(Intent intent){stopSelf();Process.killProcess(Process.myPid());return false;}
}
