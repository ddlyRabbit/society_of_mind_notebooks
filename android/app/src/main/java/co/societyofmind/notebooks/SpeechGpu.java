package co.societyofmind.notebooks;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.os.IBinder;
import android.os.Parcel;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** The app's side of SpeechGpuService. Every call may fail, and the caller then uses the processor. */
final class SpeechGpu implements ServiceConnection {
    /** The other process ended by itself, which a broken driver does. */
    static final class Died extends Exception {Died(){super("The graphics process ended");}}
    private final Context context;private final String kind;private final CountDownLatch bound=new CountDownLatch(1);
    private volatile IBinder service;private volatile boolean closed;private boolean asked;
    String name="";
    /** kind: opencl or vulkan. It can be closed from another thread at any time, also while it opens. */
    SpeechGpu(Context context,String kind){this.context=context.getApplicationContext();this.kind=kind;}
    /** Loads the model on the graphics chip. Never call it on the main thread. */
    void open(String model,String vad,int threads)throws Exception{
        synchronized(this){if(closed)throw new Died();asked=true;
            if(!context.bindService(new Intent(context,SpeechGpuService.class),this,Context.BIND_AUTO_CREATE|Context.BIND_IMPORTANT))throw new IllegalStateException("No graphics engine");}
        if(!bound.await(20,TimeUnit.SECONDS)||service==null)throw new IllegalStateException("No graphics engine");
        Parcel in=Parcel.obtain(),out=Parcel.obtain();
        try{in.writeString(kind);in.writeString(model);in.writeString(vad);in.writeInt(threads);call(SpeechGpuService.OPEN,in,out);String name=out.readString();this.name=name==null?"":name;}finally{in.recycle();out.recycle();}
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
    /** The other process goes with the last connection, whatever it is doing. */
    void close(){synchronized(this){if(closed)return;closed=true;}cancel();service=null;bound.countDown();if(asked)try{context.unbindService(this);}catch(IllegalArgumentException ignored){}}
    @Override public void onServiceConnected(ComponentName n,IBinder s){service=s;bound.countDown();}
    @Override public void onNullBinding(ComponentName n){bound.countDown();}
    @Override public void onServiceDisconnected(ComponentName n){service=null;bound.countDown();}
    @Override public void onBindingDied(ComponentName n){service=null;bound.countDown();}
}
