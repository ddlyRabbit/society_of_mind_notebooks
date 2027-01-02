package co.societyofmind.notebooks;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.SystemClock;
import android.util.AtomicFile;
import androidx.core.app.NotificationCompat;
import androidx.core.app.ServiceCompat;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.ByteArrayOutputStream;
import java.nio.charset.StandardCharsets;

/** Explicit foreground-only launch, then background capture with a persistent stop affordance.
 * Each finalized compressed mono AAC file is independently decodable. Rotation gaps are
 * represented in the timeline, not concealed. No file path or owner supplied by audio input.
 */
public final class MeetingRecorderService extends Service {
    static final String OPEN="co.societyofmind.notebooks.OPEN_RECORDING";
    static final String START="meeting.start", PAUSE="meeting.pause", RESUME="meeting.resume", STOP="meeting.stop";
    static final long MAX_MS=8L*60*60*1000, SEGMENT_MS=15_000;
    static final int MAX_CHUNK_BYTES=2*1024*1024, NOTIFICATION_ID=8213;
    private static final String CHANNEL="notebooks_meeting_recording_v1";
    static final Object GUARD=new Object();
    private static String liveScope,liveId,reservedScope,reservedId;
    private static MeetingRecorderService liveService;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private MediaRecorder recorder;
    private String scope,id;
    private File dir,temp;
    private JSONObject state;
    private long baseElapsed,chunkStart;
    private boolean foreground=false,stopping=false;
    private final Runnable rotate=()->{synchronized(GUARD){if(recorder==null||stopping)return;try{finishChunk();if(timeline()>=MAX_MS){finish("stopped","Maximum recording duration reached");return;}beginChunk();}catch(Exception e){finish("interrupted","Recording interrupted; finalized chunks are retained");}}};

    static boolean valid(String scope,String id){return scope!=null&&scope.matches("[a-f0-9]{64}")&&id!=null&&id.matches("[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}");}
    static File folder(Context c,String scope,String id) throws Exception {
        if(!valid(scope,id))throw new IllegalArgumentException("Invalid private recording scope");
        File root=new File(c.getNoBackupFilesDir(),"meeting-audio-v1"), scopeDir=new File(root,scope), dir=new File(scopeDir,id);
        if(!dir.getCanonicalPath().startsWith(root.getCanonicalPath()+File.separator)||!dir.getName().equals(id))throw new IllegalArgumentException("Invalid audio path");
        return dir;
    }
    static File manifest(File dir){return new File(dir,"journal.json");}
    static byte[] read(File file,int max) throws Exception {
        if(!file.isFile()||file.length()<1||file.length()>max)throw new IllegalArgumentException("Missing or oversized audio data");
        try(FileInputStream in=new FileInputStream(file);ByteArrayOutputStream out=new ByteArrayOutputStream()){
            byte[] buf=new byte[8192];int n,total=0;while((n=in.read(buf))!=-1){total+=n;if(total>max)throw new IllegalArgumentException("Audio data exceeded limit");out.write(buf,0,n);}return out.toByteArray();
        }
    }
    private static JSONObject load(File dir)throws Exception{return new JSONObject(new String(new AtomicFile(manifest(dir)).readFully(),StandardCharsets.UTF_8));}
    static void save(File dir,JSONObject state)throws Exception{
        AtomicFile atomic=new AtomicFile(manifest(dir));FileOutputStream out=atomic.startWrite();try{out.write(state.toString().getBytes(StandardCharsets.UTF_8));atomic.finishWrite(out);}catch(Exception e){atomic.failWrite(out);throw e;}
    }
    static boolean isLive(String s,String i){synchronized(GUARD){return s.equals(liveScope)&&i.equals(liveId);}}
    static boolean anyLive(){synchronized(GUARD){return liveId!=null||reservedId!=null||MeetingAudioImport.anyActive();}}
    // Idempotent preflight creates an empty interrupted record before native start.
    static void prepare(Context c,String s,String i)throws Exception{synchronized(GUARD){
        if(anyLive())throw new IllegalStateException("A meeting is already recording");
        File dir=folder(c,s,i);if(manifest(dir).exists())throw new IllegalStateException("Recording already exists");
        if(!dir.mkdirs()&&!dir.isDirectory())throw new IllegalStateException("Cannot create private audio storage");
        JSONObject m=new JSONObject();m.put("schema",1);m.put("scope",s);m.put("id",i);m.put("state","starting");m.put("startedAt",System.currentTimeMillis());m.put("elapsedMs",0);m.put("chunks",new JSONArray());save(dir,m);reservedScope=s;reservedId=i;
    }}
    static void cancelPrepared(Context c,String scope,String id){synchronized(GUARD){if(scope!=null&&scope.equals(reservedScope)&&id!=null&&id.equals(reservedId)){try{File d=folder(c,scope,id);JSONObject m=load(d);m.put("state","interrupted");m.put("reason","Microphone service failed to start");save(d,m);}catch(Exception ignored){}reservedScope=null;reservedId=null;}}}
    static void invalidate(Context c){synchronized(GUARD){
        if(liveService!=null){final MeetingRecorderService service=liveService;service.handler.post(()->{synchronized(GUARD){service.finish("interrupted","Private notebook access changed");}});}
        if(reservedId!=null){try{File dir=folder(c,reservedScope,reservedId);JSONObject m=load(dir);m.put("state","interrupted");m.put("reason","Private notebook access changed before microphone start");save(dir,m);}catch(Exception ignored){}reservedScope=null;reservedId=null;}
    }}
    static JSONObject status(Context c,String s,String i)throws Exception{synchronized(GUARD){
        File dir=folder(c,s,i);if(!manifest(dir).exists()&&!new File(dir,"journal.json.bak").exists())return new JSONObject().put("state","missing").put("chunks",new JSONArray());
        JSONObject m=load(dir);if(!s.equals(m.optString("scope"))||!i.equals(m.optString("id")))throw new IllegalStateException("Recording identity mismatch");
        if("imported".equals(m.optString("mode"))){
            boolean active=MeetingAudioImport.isActive(s,i);
            if(!active&&m.has("pendingImportFinalize")){
                JSONObject pending=m.getJSONObject("pendingImportFinalize");JSONArray chunks=m.getJSONArray("chunks");int index=pending.getInt("index");
                if(index==chunks.length()&&index>=0&&index<4096&&i.equals(pending.optString("recordingId"))&&"imported-recording".equals(pending.optString("source"))&&"audio/wav".equals(pending.optString("mime"))){
                    File target=new File(dir,"chunk-"+index+".wav"),temp=new File(dir,"import-"+index+".tmp");
                    File verify=target.exists()?target:temp;
                    boolean exact=false;try{byte[] bytes=read(verify,MAX_CHUNK_BYTES);exact=bytes.length==pending.getInt("size")&&MeetingAudioImport.chunkHash(bytes).equals(pending.optString("sha256"));}catch(Exception ignored){}
                    if(exact&&(target.exists()||temp.renameTo(target))){chunks.put(pending);m.put("elapsedMs",Math.max(m.optLong("elapsedMs"),pending.getLong("startMs")+pending.getLong("durationMs")));}
                }
                m.remove("pendingImportFinalize");save(dir,m);
            }
            if("starting".equals(m.optString("state"))&&!active){
                m.put("state","interrupted");m.put("reason","Import ended before finalization; completed audio retained");save(dir,m);
                File[] partials=dir.listFiles((parent,name)->name.matches("import-[0-9]+\\.tmp"));if(partials!=null)for(File part:partials)part.delete();
            }return m;
        }
        if(!isLive(s,i)&&m.has("pendingFinalize")){
            JSONObject pending=m.getJSONObject("pendingFinalize");JSONArray chunks=m.getJSONArray("chunks");int index=pending.getInt("index");if(index==chunks.length()&&i.equals(pending.optString("recordingId"))){
                File target=new File(dir,"chunk-"+index+".m4a"),temp=new File(dir,"current.tmp.m4a");if(!target.exists()&&temp.isFile()&&temp.length()==pending.getInt("size"))temp.renameTo(target);
                if(target.isFile()&&target.length()==pending.getInt("size")){chunks.put(pending);m.put("elapsedMs",pending.getLong("startMs")+pending.getLong("durationMs"));}
            }m.remove("pendingFinalize");save(dir,m);
        }
        String status=m.optString("state");
        if((status.equals("recording")||status.equals("starting")||status.equals("paused"))&&!isLive(s,i)){
            // A process restart must not silently resume microphone capture or invent missing seconds.
            // Starting is given a short grace window while the foreground service initializes.
            if(!status.equals("starting")||(!s.equals(reservedScope)&&System.currentTimeMillis()-m.optLong("startedAt")>4000)){
                m.put("state","interrupted");m.put("reason","Recording stopped before finalization; only completed chunks are available");
                File pending=new File(dir,"current.tmp.m4a");if(pending.exists())pending.delete();save(dir,m);
            }
        }
        // The manifest records finalized chunks. Live progress need not write to flash.
        if(isLive(s,i)&&liveService!=null&&"recording".equals(status))
            m.put("elapsedMs",liveService.timeline());
        return m;
    }}
    static byte[] chunk(Context c,String s,String i,int index)throws Exception{synchronized(GUARD){
        JSONObject m=status(c,s,i);if(m.optString("state").equals("deleted"))throw new IllegalStateException("Audio was removed");
        JSONArray chunks=m.optJSONArray("chunks");if(chunks==null||index<0||index>=chunks.length())throw new IllegalArgumentException("Audio chunk missing");
        JSONObject item=chunks.getJSONObject(index);if(item.getInt("index")!=index)throw new IllegalStateException("Audio journal mismatch");
        boolean imported="imported".equals(m.optString("mode"));
        byte[] bytes=read(new File(folder(c,s,i),"chunk-"+index+(imported?".wav":".m4a")),MAX_CHUNK_BYTES);
        if(imported){if(!MeetingAudioImport.chunkHash(bytes).equals(item.optString("sha256")))throw new IllegalStateException("Imported audio chunk integrity changed");}
        if(bytes.length!=item.getInt("size"))throw new IllegalStateException("Audio chunk size changed");return bytes;
    }}
    static void purge(Context c,String s,String i)throws Exception{synchronized(GUARD){
        if(isLive(s,i)||MeetingAudioImport.isActive(s,i))throw new IllegalStateException("Stop recording or import before deleting audio");
        File dir=folder(c,s,i);if(!dir.exists())return;JSONObject m=status(c,s,i);m.put("state","deleted");m.put("chunks",new JSONArray());save(dir,m);
        File[] files=dir.listFiles();if(files==null)throw new IllegalStateException("Unable to check local audio storage");
        for(File f:files)if(f.getName().matches("chunk-[0-9]+\\.(m4a|wav)")||f.getName().matches("import-[0-9]+\\.tmp")||f.getName().equals("current.tmp.m4a")){if(!f.delete()&&f.exists())throw new IllegalStateException("Audio deletion incomplete; retry");}
    }}
    static Intent command(Context c,String action,String s,String i){return new Intent(c,MeetingRecorderService.class).setAction(action).putExtra("scope",s).putExtra("id",i);}
    @Override public IBinder onBind(Intent intent){return null;}
    @Override public int onStartCommand(Intent intent,int flags,int startId){
        synchronized(GUARD){
            if(intent==null){stopSelf();return START_NOT_STICKY;}
            String s=intent.getStringExtra("scope"),i=intent.getStringExtra("id"),action=intent.getAction();
            if(!valid(s,i))return START_NOT_STICKY;
            try{
                if(START.equals(action)){
                    if(liveId!=null){return START_NOT_STICKY;}
                    scope=s;id=i;dir=folder(this,s,i);state=load(dir);reservedScope=null;reservedId=null;
                    if(!"starting".equals(state.optString("state")))throw new IllegalStateException("Recording start expired");
                    // Start microphone-typed foreground service during the visible user action.
                    baseElapsed=SystemClock.elapsedRealtime();
                    ServiceCompat.startForeground(this,NOTIFICATION_ID,notification(false),Build.VERSION.SDK_INT>=30?ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE:0);
                    foreground=true;liveScope=s;liveId=i;liveService=this;beginChunk();
                }else if(s.equals(scope)&&i.equals(id)&&state!=null&&!stopping){
                    if(STOP.equals(action)){finish("stopped","");}
                    else if(PAUSE.equals(action)&&recorder!=null){finishChunk();state.put("state","paused");state.put("elapsedMs",timeline());save(dir,state);updateNotification(true);}
                    else if(RESUME.equals(action)&&"paused".equals(state.optString("state"))){if(timeline()>=MAX_MS)finish("stopped","Maximum duration reached");else{beginChunk();updateNotification(false);}}
                }
            }catch(Exception e){finish("interrupted","Microphone unavailable or interrupted; finalized chunks retained");}
        }return START_NOT_STICKY;
    }
    private long timeline(){
        if(state!=null&&"paused".equals(state.optString("state")))return state.optLong("elapsedMs");
        return Math.max(0,Math.min(MAX_MS,SystemClock.elapsedRealtime()-baseElapsed));
    }
    private void beginChunk()throws Exception{
        if(stopping||timeline()>=MAX_MS)throw new IllegalStateException("Recording time limit");
        temp=new File(dir,"current.tmp.m4a");if(temp.exists()&&!temp.delete())throw new IllegalStateException("Audio temporary storage unavailable");
        recorder=Build.VERSION.SDK_INT>=31?new MediaRecorder(this):new MediaRecorder();
        recorder.setAudioSource(MediaRecorder.AudioSource.MIC);recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
        recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);recorder.setAudioChannels(1);recorder.setAudioSamplingRate(16000);recorder.setAudioEncodingBitRate(48000);
        recorder.setOutputFile(temp.getAbsolutePath());
        recorder.setOnErrorListener((mr,what,extra)->{synchronized(GUARD){finish("interrupted","Microphone interrupted; finalized chunks retained");}});
        recorder.prepare();recorder.start();
        if("paused".equals(state.optString("state")))baseElapsed=SystemClock.elapsedRealtime()-state.optLong("elapsedMs");
        state.put("state","recording");chunkStart=timeline();state.put("elapsedMs",chunkStart);save(dir,state);
        handler.removeCallbacks(rotate);handler.postDelayed(rotate,Math.min(SEGMENT_MS,MAX_MS-chunkStart));
    }
    private void finishChunk()throws Exception{
        handler.removeCallbacks(rotate);if(recorder==null)return;long elapsed=timeline();MediaRecorder r=recorder;recorder=null;boolean complete=false;
        try{r.stop();complete=true;}catch(RuntimeException e){/* Android rejects clips with no valid audio frame. */}finally{try{r.release();}catch(Exception ignored){}}
        if(!complete||temp==null||!temp.isFile()||temp.length()<16||temp.length()>MAX_CHUNK_BYTES){if(temp!=null&&temp.exists())temp.delete();state.put("elapsedMs",elapsed);save(dir,state);return;}
        JSONArray chunks=state.getJSONArray("chunks");int index=chunks.length();File finalized=new File(dir,"chunk-"+index+".m4a");
        JSONObject chunk=new JSONObject();chunk.put("recordingId",id);chunk.put("index",index);chunk.put("startMs",chunkStart);chunk.put("durationMs",Math.max(1,elapsed-chunkStart));chunk.put("size",temp.length());chunk.put("mime","audio/mp4");state.put("pendingFinalize",chunk);save(dir,state);
        if(!temp.renameTo(finalized))throw new IllegalStateException("Failed to finalize audio file");
        chunks.put(chunk);state.remove("pendingFinalize");state.put("elapsedMs",elapsed);save(dir,state);
    }
    static boolean notificationEnabled(Context context){
        NotificationManager manager=context.getSystemService(NotificationManager.class);
        // Made first: a service in the foreground needs its channel even when nothing of it may be shown.
        if(Build.VERSION.SDK_INT>=26)manager.createNotificationChannel(new NotificationChannel(CHANNEL,"Meeting recording",NotificationManager.IMPORTANCE_LOW));
        if(!manager.areNotificationsEnabled())return false;
        if(Build.VERSION.SDK_INT<26)return true;
        NotificationChannel channel=manager.getNotificationChannel(CHANNEL);
        return channel!=null&&channel.getImportance()!=NotificationManager.IMPORTANCE_NONE;
    }
    private Notification notification(boolean paused){
        // A stale action from another recording must never target the new one.
        int request=id.hashCode(),flags=PendingIntent.FLAG_IMMUTABLE;
        PendingIntent stop=PendingIntent.getService(this,request,command(this,STOP,scope,id),flags);
        Intent home=new Intent(this,MainActivity.class).setAction(OPEN).putExtra("id",id)
                .setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent open=PendingIntent.getActivity(this,request,home,flags);
        PendingIntent toggle=PendingIntent.getService(this,request,command(this,paused?RESUME:PAUSE,scope,id),flags);
        long elapsed=timeline();
        NotificationCompat.Builder builder=new NotificationCompat.Builder(this,CHANNEL)
                .setSmallIcon(R.drawable.ic_recording)
                .setContentTitle(paused?"Recording paused":"Recording meeting")
                .setContentText(paused?android.text.format.DateUtils.formatElapsedTime(elapsed/1000)+" recorded · Tap to open meeting":"Tap to open meeting")
                .setOngoing(true).setOnlyAlertOnce(true).setContentIntent(open)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
                .setShowWhen(!paused).setUsesChronometer(!paused).setWhen(System.currentTimeMillis()-elapsed)
                .addAction(paused?android.R.drawable.ic_media_play:android.R.drawable.ic_media_pause,paused?"Resume":"Pause",toggle)
                .addAction(android.R.drawable.ic_menu_close_clear_cancel,"Stop",stop);
        // Android owns the timer and the choice of status chip or ordinary notification.
        // Always asked for: Android drops the request until the person allows it, then shows it at once.
        if(Build.VERSION.SDK_INT>=36){
            builder.setRequestPromotedOngoing(true);
            if(paused)builder.setShortCriticalText("Paused");
        }
        return builder.build();
    }
    static boolean liveUpdatesAllowed(Context context){
        return Build.VERSION.SDK_INT>=36&&context.getSystemService(NotificationManager.class).canPostPromotedNotifications();
    }
    /** Back from the settings: post the running recording again so a new permission counts straight away. */
    static void refresh(){synchronized(GUARD){
        final MeetingRecorderService service=liveService;if(service==null)return;
        service.handler.post(()->{synchronized(GUARD){if(liveService==service&&!service.stopping&&service.foreground)service.updateNotification("paused".equals(service.state.optString("state")));}});
    }}
    private void updateNotification(boolean paused){((NotificationManager)getSystemService(NOTIFICATION_SERVICE)).notify(NOTIFICATION_ID,notification(paused));}
    private void finish(String result,String reason){
        if(stopping)return;stopping=true;handler.removeCallbacks(rotate);
        try{if(state!=null){finishChunk();state.put("elapsedMs",timeline());state.put("state",result);if(!reason.isEmpty())state.put("reason",reason);save(dir,state);}}catch(Exception e){try{if(state!=null){state.put("state","interrupted");state.put("reason","Audio finalization interrupted; completed chunks retained");save(dir,state);}}catch(Exception ignored){}}
        finally{if(recorder!=null){try{recorder.release();}catch(Exception ignored){}recorder=null;}if(scope!=null&&scope.equals(liveScope)&&id!=null&&id.equals(liveId)){liveScope=null;liveId=null;liveService=null;}if(foreground){if("stopped".equals(result))WorkService.afterRecording(getApplicationContext());ServiceCompat.stopForeground(this,ServiceCompat.STOP_FOREGROUND_REMOVE);foreground=false;}stopSelf();}
    }
    @Override public void onDestroy(){synchronized(GUARD){if(!stopping)finish("interrupted","Recording service stopped");}super.onDestroy();}
}
