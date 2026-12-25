package co.societyofmind.notebooks;

import android.Manifest;
import android.os.Build;
import android.util.Base64;
import android.app.NotificationManager;
import android.content.Context;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.PermissionState;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import org.json.JSONObject;

@CapacitorPlugin(name="MeetingNative",permissions={
    @Permission(alias="microphone",strings={Manifest.permission.RECORD_AUDIO}),
    @Permission(alias="notifications",strings={Manifest.permission.POST_NOTIFICATIONS})
})
public final class MeetingNative extends Plugin {
    private volatile String pendingStart=null;
    private final Object importGuard=new Object();
    private volatile ImportSelection importSelection,pendingImport;
    private static final class ImportSelection {
        final String scope,id,callback,token;final android.net.Uri uri;final long selectedAt;
        ImportSelection(String s,String i,String cb,String token,android.net.Uri uri){scope=s;id=i;callback=cb;this.token=token;this.uri=uri;selectedAt=android.os.SystemClock.elapsedRealtime();}
    }
    @PluginMethod public void importAudioCapability(PluginCall call){
        JSObject r=new JSObject();r.put("available",MeetingAudioImport.available());r.put("maxDurationMs",MeetingAudioImport.MAX_MS);r.put("maxBytes",MeetingAudioImport.MAX_BYTES);
        r.put("formats","M4A/AAC, MP3, MP4 with a single supported audio track, WAV, FLAC, Opus/Vorbis where the Android decoder supports them");call.resolve(r);
    }
    @PluginMethod public void pickImportAudio(PluginCall call){
        try {
            String s=scope(call),id=call.getString("id");
            if(!MeetingAudioImport.available()||!Boolean.TRUE.equals(call.getBoolean("confirmed")))throw new IllegalArgumentException("Confirm an authorized local recording");
            synchronized(importGuard){if(pendingImport!=null||pendingStart!=null||MeetingRecorderService.anyLive())throw new IllegalStateException("Finish the active recording or import");
                pendingImport=new ImportSelection(s,id,call.getCallbackId(),null,null);importSelection=null;}
            android.content.Intent intent=new android.content.Intent(android.content.Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(android.content.Intent.CATEGORY_OPENABLE).setType("*/*")
                .putExtra(android.content.Intent.EXTRA_MIME_TYPES,new String[]{"audio/*","video/mp4","application/ogg"})
                .putExtra(android.content.Intent.EXTRA_LOCAL_ONLY,true).addFlags(android.content.Intent.FLAG_GRANT_READ_URI_PERMISSION);
            startActivityForResult(call,intent,"meetingImportSelected");
        }catch(Exception e){synchronized(importGuard){if(pendingImport!=null&&call.getCallbackId().equals(pendingImport.callback))pendingImport=null;}call.reject("Unable to select an authorized local recording");}
    }
    @com.getcapacitor.annotation.ActivityCallback private void meetingImportSelected(PluginCall call,androidx.activity.result.ActivityResult result){
        synchronized(importGuard){
            if(call==null||pendingImport==null||!call.getCallbackId().equals(pendingImport.callback)){if(call!=null)call.reject("Recording selection no longer authorized");return;}
            ImportSelection pending=pendingImport;pendingImport=null;
            android.content.Intent data=result.getData();
            if(result.getResultCode()!=android.app.Activity.RESULT_OK||data==null){JSObject r=new JSObject();r.put("selected",false);call.resolve(r);return;}
            android.net.Uri uri=data.getData();
            if(uri==null||!"content".equals(uri.getScheme())){call.reject("Select a local recording document");return;}
            String token=java.util.UUID.randomUUID().toString();importSelection=new ImportSelection(pending.scope,pending.id,pending.callback,token,uri);
            JSObject r=new JSObject();r.put("selected",true);r.put("token",token);call.resolve(r);
        }
    }
    @PluginMethod public void startImportAudio(PluginCall call){
        try{
            String s=scope(call),id=call.getString("id"),token=call.getString("token");
            if(!Boolean.TRUE.equals(call.getBoolean("confirmed")))throw new IllegalArgumentException("Confirm selected recording import");
            synchronized(importGuard){
                ImportSelection picked=importSelection;
                if(picked==null||!s.equals(picked.scope)||!id.equals(picked.id)||token==null||!token.equals(picked.token)||android.os.SystemClock.elapsedRealtime()-picked.selectedAt>120000)throw new IllegalStateException("Select the recording again");
                importSelection=null;MeetingAudioImport.start(getContext(),s,id,picked.uri);
            }JSObject r=new JSObject();r.put("state","starting");call.resolve(r);
        }catch(Exception e){call.reject("Unable to start the selected private recording import");}
    }
    @PluginMethod public void cancelImportAudio(PluginCall call){
        try{String s=scope(call),id=call.getString("id");
            synchronized(importGuard){if(pendingImport!=null&&s.equals(pendingImport.scope)&&id.equals(pendingImport.id))pendingImport=null;if(importSelection!=null&&s.equals(importSelection.scope)&&id.equals(importSelection.id))importSelection=null;}
            MeetingAudioImport.cancel(s,id);call.resolve();
        }catch(Exception e){call.reject("No matching recording import");}
    }
    private void invalidateImport(){synchronized(importGuard){pendingImport=null;importSelection=null;}MeetingAudioImport.cancel(null,null);}
    @Override protected void handleOnDestroy(){invalidateImport();}

    private String scope(PluginCall c){String s=c.getString("scope"),id=c.getString("id");if(!MeetingRecorderService.valid(s,id))throw new IllegalArgumentException("Invalid private audio scope");return s;}
    @PluginMethod public void probe(PluginCall call){JSObject r=new JSObject();r.put("available",true);r.put("background",true);call.resolve(r);}
    private JSObject overlayState(){JSObject r=new JSObject();r.put("available",MeetingRecordingOverlay.available());r.put("permissionGranted",MeetingRecordingOverlay.granted(getContext()));r.put("enabled",MeetingRecordingOverlay.enabled(getContext()));return r;}
    @PluginMethod public void overlayStatus(PluginCall call){call.resolve(overlayState());}
    @PluginMethod public void openOverlaySettings(PluginCall call){
        if(!Boolean.TRUE.equals(call.getBoolean("confirmed"))){call.reject("Choose optional recording overlay first");return;}
        getActivity().runOnUiThread(()->{try{
            if(!getActivity().hasWindowFocus()||!MeetingRecordingOverlay.available())throw new IllegalStateException("Open Notebooks to manage optional recording controls");
            if(!MeetingRecordingOverlay.granted(getContext())){
                android.content.Intent settings=new android.content.Intent(android.provider.Settings.ACTION_MANAGE_OVERLAY_PERMISSION,android.net.Uri.parse("package:"+getContext().getPackageName()));
                getActivity().startActivity(settings);
            }call.resolve(overlayState());
        }catch(Exception e){call.reject("Android overlay settings unavailable; use the recording notification");}});
    }
    @PluginMethod public void setOverlayEnabled(PluginCall call){
        Boolean enable=call.getBoolean("enabled");if(enable==null||(enable&&!Boolean.TRUE.equals(call.getBoolean("confirmed")))){call.reject("Explicit optional recording overlay choice required");return;}
        getActivity().runOnUiThread(()->{try{
            if(enable&&!getActivity().hasWindowFocus())throw new IllegalStateException("Open Notebooks to enable floating recording controls");
            MeetingRecordingOverlay.setEnabled(getContext(),enable);MeetingRecorderService.overlayChanged();call.resolve(overlayState());
        }catch(Exception e){call.reject("Floating control unavailable; recording notification still works");}});
    }
    @PluginMethod public void start(PluginCall call){
        try{scope(call);if(!Boolean.TRUE.equals(call.getBoolean("consent")))throw new IllegalArgumentException("Explicit recording consent required");
            synchronized(importGuard){if(importSelection!=null&&android.os.SystemClock.elapsedRealtime()-importSelection.selectedAt>120000)importSelection=null;if(MeetingRecorderService.anyLive()||pendingStart!=null||pendingImport!=null||importSelection!=null)throw new IllegalStateException("Another recording or import is active");pendingStart=call.getCallbackId();}
            if(getPermissionState("microphone")!=PermissionState.GRANTED){requestPermissionForAlias("microphone",call,"micResult");return;}
            checkNotification(call);
        }catch(Exception e){if(call.getCallbackId().equals(pendingStart))pendingStart=null;call.reject(e.getMessage());}
    }
    @PermissionCallback private void micResult(PluginCall call){if(getPermissionState("microphone")!=PermissionState.GRANTED){pendingStart=null;call.reject("Microphone permission denied");return;}checkNotification(call);}
    private void checkNotification(PluginCall call){
        if(Build.VERSION.SDK_INT>=33&&getPermissionState("notifications")!=PermissionState.GRANTED){requestPermissionForAlias("notifications",call,"notificationResult");return;}
        begin(call);
    }
    @PermissionCallback private void notificationResult(PluginCall call){if(getPermissionState("notifications")!=PermissionState.GRANTED){pendingStart=null;call.reject("Recording requires a visible background recording notification");return;}begin(call);}
    private void begin(PluginCall call){try{
        if(!call.getCallbackId().equals(pendingStart)){call.reject("Private recording authorization changed");return;}pendingStart=null;
        String s=scope(call),id=call.getString("id");
        NotificationManager nm=(NotificationManager)getContext().getSystemService(Context.NOTIFICATION_SERVICE);
        if(!nm.areNotificationsEnabled())throw new IllegalStateException("Enable notifications to show the persistent recording control");
        MeetingRecorderService.prepare(getContext(),s,id);
        ContextCompat.startForegroundService(getContext(),MeetingRecorderService.command(getContext(),MeetingRecorderService.START,s,id));
        JSObject r=new JSObject();r.put("state","starting");call.resolve(r);
    }catch(Exception e){pendingStart=null;MeetingRecorderService.cancelPrepared(getContext(),call.getString("scope"),call.getString("id"));call.reject("Unable to start visible microphone recording");}}
    private void command(PluginCall c,String action){try{String s=scope(c),id=c.getString("id");if(!MeetingRecorderService.isLive(s,id))throw new IllegalStateException("Recording is not active");getContext().startService(MeetingRecorderService.command(getContext(),action,s,id));c.resolve();}catch(Exception e){c.reject(e.getMessage());}}
    @PluginMethod public void invalidate(PluginCall c){pendingStart=null;invalidateImport();MeetingRecorderService.invalidate(getContext());c.resolve();}
    @PluginMethod public void pause(PluginCall c){command(c,MeetingRecorderService.PAUSE);}
    @PluginMethod public void resume(PluginCall c){command(c,MeetingRecorderService.RESUME);}
    @PluginMethod public void stop(PluginCall c){command(c,MeetingRecorderService.STOP);}
    @PluginMethod public void status(PluginCall c){try{JSONObject m=MeetingRecorderService.status(getContext(),scope(c),c.getString("id"));c.resolve(new JSObject(m.toString()));}catch(Exception e){c.reject("Private recording journal unavailable");}}
    @PluginMethod public void readChunk(PluginCall c){try{Integer n=c.getInt("index");if(n==null)throw new IllegalArgumentException();byte[] bytes=MeetingRecorderService.chunk(getContext(),scope(c),c.getString("id"),n);JSObject r=new JSObject();r.put("base64",Base64.encodeToString(bytes,Base64.NO_WRAP));c.resolve(r);}catch(Exception e){c.reject("Private audio chunk unavailable");}}
    @PluginMethod public void purge(PluginCall c){try{if(!Boolean.TRUE.equals(c.getBoolean("confirmed")))throw new IllegalArgumentException("Confirm deletion");MeetingRecorderService.purge(getContext(),scope(c),c.getString("id"));c.resolve();}catch(Exception e){c.reject("Local audio deletion incomplete; retry");}}
}
