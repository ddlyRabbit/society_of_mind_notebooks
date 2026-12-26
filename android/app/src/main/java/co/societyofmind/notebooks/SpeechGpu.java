package co.societyofmind.notebooks;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.Build;
import android.os.IBinder;
import android.os.Parcel;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** The app's side of SpeechGpuService. Every call may fail, and the caller then uses the processor. */
final class SpeechGpu implements ServiceConnection {
    /** The other process ended by itself, which a broken driver does. */
    static final class Died extends Exception {Died(){super("The graphics process ended");}}
    private final Context context;private final CountDownLatch bound=new CountDownLatch(1);
    private volatile IBinder service;private volatile boolean closed;
    String name="";
    private SpeechGpu(Context context){this.context=context.getApplicationContext();}
    static boolean possible(){return Build.VERSION.SDK_INT>=29;}
    /** Loads the model on the graphics chip. Never call it on the main thread. */
    static SpeechGpu open(Context context,String model,String vad,int threads)throws Exception{
        if(!possible())throw new IllegalStateException("Too old");
        SpeechGpu gpu=new SpeechGpu(context);
        try{
            if(!gpu.context.bindService(new Intent(gpu.context,SpeechGpuService.class),gpu,Context.BIND_AUTO_CREATE|Context.BIND_IMPORTANT))throw new IllegalStateException("No graphics engine");
            if(!gpu.bound.await(20,TimeUnit.SECONDS)||gpu.service==null)throw new IllegalStateException("No graphics engine");
            Parcel in=Parcel.obtain(),out=Parcel.obtain();
            try{in.writeString(model);in.writeString(vad);in.writeInt(threads);gpu.call(SpeechGpuService.OPEN,in,out);String name=out.readString();gpu.name=name==null?"":name;}finally{in.recycle();out.recycle();}
            return gpu;
        }catch(Exception e){gpu.close();throw e;}
    }
    private void call(int code,Parcel in,Parcel out)throws Exception{
        IBinder to=service;if(closed||to==null)throw new Died();
        try{if(!to.transact(code,in,out,0))throw new IllegalStateException("No answer");}catch(android.os.RemoteException e){throw new Died();}
        out.readException();
    }
    byte[] transcribe(byte[] pcm)throws Exception{return run(SpeechGpuService.TRANSCRIBE,pcm);}
    byte[] probe(byte[] pcm)throws Exception{return run(SpeechGpuService.PROBE,pcm);}
    private byte[] run(int code,byte[] pcm)throws Exception{
        for(int at=0;at<pcm.length;at+=SpeechGpuService.PIECE){Parcel in=Parcel.obtain(),out=Parcel.obtain();
            try{in.writeByteArray(pcm,at,Math.min(SpeechGpuService.PIECE,pcm.length-at));call(SpeechGpuService.FEED,in,out);}finally{in.recycle();out.recycle();}}
        Parcel in=Parcel.obtain(),out=Parcel.obtain();
        try{call(code,in,out);return out.createByteArray();}finally{in.recycle();out.recycle();}
    }
    /** From any thread: ends the work that is running. */
    void cancel(){
        IBinder to=service;if(to==null)return;Parcel in=Parcel.obtain();
        try{to.transact(SpeechGpuService.CANCEL,in,null,IBinder.FLAG_ONEWAY);}catch(android.os.RemoteException ignored){}finally{in.recycle();}
    }
    void close(){synchronized(this){if(closed)return;closed=true;}cancel();service=null;try{context.unbindService(this);}catch(IllegalArgumentException ignored){}}
    @Override public void onServiceConnected(ComponentName n,IBinder s){service=s;bound.countDown();}
    @Override public void onNullBinding(ComponentName n){bound.countDown();}
    @Override public void onServiceDisconnected(ComponentName n){service=null;bound.countDown();}
    @Override public void onBindingDied(ComponentName n){service=null;bound.countDown();}
}
