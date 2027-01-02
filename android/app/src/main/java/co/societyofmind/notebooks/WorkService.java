package co.societyofmind.notebooks;

import android.app.ActivityManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.util.Log;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import androidx.core.content.ContextCompat;

/** Lets a transcript, a summary or a model's download go on while the app is minimised or the phone is locked.
 * The work itself stays where it is, in the page and its engines; without this Android would freeze them. It is there
 * only while the page says that it works, with a quiet notification, and goes when the work ends.
 * Android allows this kind (data sync, which covers work on local files) six hours a day, counted anew each time the
 * app is opened. After that, as before, the rest is done when the app is open. */
public final class WorkService extends Service {
    static final int NOTIFICATION_ID=8214;
    private static final String CHANNEL="notebooks_meeting_work_v1";
    /** The page tells every minute that it still works. One that no longer does, such as after a crash, holds nothing. */
    private static final long SILENT_MS=5*60_000,LOOK_MS=60_000;
    /** After Stop on the recording's own notification the page needs a moment to fetch the last piece of sound: its timers
     * may run only once a minute when nobody looks. */
    private static final long AFTER_RECORDING_MS=150_000;
    /** After a download, for the meeting that waited for it: nothing may be started anew while the app is hidden. */
    private static final long BETWEEN_MS=90_000;
    private static final Object GUARD=new Object();
    private static final Handler main=new Handler(Looper.getMainLooper());
    private static boolean wanted,asked;
    private static long until;
    private static String title="Making notes";
    private static int done,total;
    private static WorkService live;
    private PowerManager.WakeLock awake;
    private static final Runnable look=WorkService::look;

    /** Work begins, or still goes on. False: Android does not allow it now, and the work goes on while the app is open. */
    static boolean keep(Context context,String name,int ready,int all){return keep(context,name,ready,all,SILENT_MS);}
    private static boolean keep(Context context,String name,int ready,int all,long ms){synchronized(GUARD){
        boolean changed=!name.equals(title)||ready!=done||all!=total;title=name;done=ready;total=all;until=SystemClock.elapsedRealtime()+ms;wanted=true;
        later(Math.min(ms,LOOK_MS));
        if(live!=null){if(changed)live.show();live.stayAwake();return true;}
        if(asked)return true;
        try{channel(context);asked=true;ContextCompat.startForegroundService(context,new Intent(context,WorkService.class));return true;}
        // Android 12 and later: only from an app that is open, or was a moment ago.
        catch(IllegalStateException|SecurityException e){asked=false;wanted=false;Log.i("NotebooksWork","not in the background: "+e.getClass().getSimpleName());return false;}
    }}
    /** The recording was stopped from its notification, with the app minimised. That press is what allows the start. */
    static void afterRecording(Context context){
        ActivityManager.RunningAppProcessInfo now=new ActivityManager.RunningAppProcessInfo();ActivityManager.getMyMemoryState(now);
        if(now.importance==ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND)return;
        synchronized(GUARD){if(!wanted)keep(context,"Making notes",0,0,AFTER_RECORDING_MS);}
    }
    /** Nothing is left to do. With more a moment there is time for what comes next. */
    static void rest(boolean more){synchronized(GUARD){if(!wanted)return;if(more){until=SystemClock.elapsedRealtime()+BETWEEN_MS;later(BETWEEN_MS);}else end();}}
    private static void later(long ms){main.removeCallbacks(look);main.postDelayed(look,ms+50);}
    private static void look(){synchronized(GUARD){if(!wanted)return;long left=until-SystemClock.elapsedRealtime();if(left<=0){end();return;}if(live!=null)live.stayAwake();later(Math.min(left,LOOK_MS));}}
    private static void end(){wanted=false;main.removeCallbacks(look);WorkService service=live;if(service!=null)main.post(service::close);}

    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int startId){synchronized(GUARD){
        asked=false;
        try{ServiceCompat.startForeground(this,NOTIFICATION_ID,notification(),Build.VERSION.SDK_INT>=29?ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC:0);live=this;}
        // The six hours are used up, or the app went away meanwhile.
        catch(IllegalStateException|SecurityException e){Log.i("NotebooksWork","not in the background: "+e.getClass().getSimpleName());wanted=false;}
        if(wanted)stayAwake();else close();
        return START_NOT_STICKY;
    }}
    /** A locked phone puts its processor to sleep between two pieces otherwise. Lapses by itself. */
    private void stayAwake(){
        if(awake==null){PowerManager power=(PowerManager)getSystemService(POWER_SERVICE);awake=power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"notebooks:meeting-work");awake.setReferenceCounted(false);}
        awake.acquire(3*LOOK_MS);
    }
    private void close(){synchronized(GUARD){
        // Work that began again in this very moment keeps it.
        if(wanted&&live==this)return;
        if(live==this)live=null;if(awake!=null&&awake.isHeld())awake.release();
        ServiceCompat.stopForeground(this,ServiceCompat.STOP_FOREGROUND_REMOVE);stopSelf();
    }}
    @Override public void onTimeout(int startId,int type){synchronized(GUARD){wanted=false;close();}}
    @Override public void onDestroy(){synchronized(GUARD){if(live==this){live=null;wanted=false;}if(awake!=null&&awake.isHeld())awake.release();}super.onDestroy();}
    private static void channel(Context context){
        if(Build.VERSION.SDK_INT<26)return;NotificationChannel quiet=new NotificationChannel(CHANNEL,"Transcripts and summaries",NotificationManager.IMPORTANCE_LOW);
        quiet.setShowBadge(false);context.getSystemService(NotificationManager.class).createNotificationChannel(quiet);
    }
    private void show(){getSystemService(NotificationManager.class).notify(NOTIFICATION_ID,notification());}
    private Notification notification(){
        PendingIntent open=PendingIntent.getActivity(this,NOTIFICATION_ID,new Intent(this,MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP),PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Builder(this,CHANNEL).setSmallIcon(R.drawable.ic_notebook).setContentTitle(title)
                .setProgress(total>0?total:100,total>0?done:0,total<=0).setOngoing(true).setOnlyAlertOnce(true).setSilent(true).setShowWhen(false)
                .setCategory(NotificationCompat.CATEGORY_PROGRESS).setContentIntent(open).build();
    }
}
