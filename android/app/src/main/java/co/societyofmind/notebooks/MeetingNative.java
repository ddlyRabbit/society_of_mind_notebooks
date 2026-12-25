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
    private String pendingStart=null;
    private String scope(PluginCall c){String s=c.getString("scope"),id=c.getString("id");if(!MeetingRecorderService.valid(s,id))throw new IllegalArgumentException("Invalid private audio scope");return s;}
    @PluginMethod public void probe(PluginCall call){JSObject r=new JSObject();r.put("available",true);r.put("background",true);call.resolve(r);}
    @PluginMethod public void start(PluginCall call){
        try{scope(call);if(!Boolean.TRUE.equals(call.getBoolean("consent")))throw new IllegalArgumentException("Explicit recording consent required");
            if(MeetingRecorderService.anyLive()||pendingStart!=null)throw new IllegalStateException("Another recording is active");
            pendingStart=call.getCallbackId();
            if(getPermissionState("microphone")!=PermissionState.GRANTED){requestPermissionForAlias("microphone",call,"micResult");return;}
            checkNotification(call);
        }catch(Exception e){call.reject(e.getMessage());}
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
    @PluginMethod public void invalidate(PluginCall c){pendingStart=null;MeetingRecorderService.invalidate(getContext());c.resolve();}
    @PluginMethod public void pause(PluginCall c){command(c,MeetingRecorderService.PAUSE);}
    @PluginMethod public void resume(PluginCall c){command(c,MeetingRecorderService.RESUME);}
    @PluginMethod public void stop(PluginCall c){command(c,MeetingRecorderService.STOP);}
    @PluginMethod public void status(PluginCall c){try{JSONObject m=MeetingRecorderService.status(getContext(),scope(c),c.getString("id"));c.resolve(new JSObject(m.toString()));}catch(Exception e){c.reject("Private recording journal unavailable");}}
    @PluginMethod public void readChunk(PluginCall c){try{Integer n=c.getInt("index");if(n==null)throw new IllegalArgumentException();byte[] bytes=MeetingRecorderService.chunk(getContext(),scope(c),c.getString("id"),n);JSObject r=new JSObject();r.put("base64",Base64.encodeToString(bytes,Base64.NO_WRAP));c.resolve(r);}catch(Exception e){c.reject("Private audio chunk unavailable");}}
    @PluginMethod public void purge(PluginCall c){try{if(!Boolean.TRUE.equals(c.getBoolean("confirmed")))throw new IllegalArgumentException("Confirm deletion");MeetingRecorderService.purge(getContext(),scope(c),c.getString("id"));c.resolve();}catch(Exception e){c.reject("Local audio deletion incomplete; retry");}}
}
