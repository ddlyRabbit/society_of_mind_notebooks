package co.societyofmind.notebooks;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** The page says what it is working on, and when it is done: see web/src/keep-going.js and WorkService. */
@CapacitorPlugin(name="WorkNative")
public final class WorkNative extends Plugin {
    @PluginMethod public void keep(PluginCall call){
        String title=call.getString("title");int done=call.getInt("done",0),total=call.getInt("total",0);
        if(title==null||title.isEmpty()||title.length()>60||total<0||done<0||done>total){call.reject("Invalid work");return;}
        JSObject r=new JSObject();r.put("background",WorkService.keep(getContext().getApplicationContext(),title,done,total));call.resolve(r);
    }
    @PluginMethod public void rest(PluginCall call){WorkService.rest(Boolean.TRUE.equals(call.getBoolean("more")));call.resolve();}
    /** The page is gone, and its work with it. What is left is done when the app is opened again. */
    @Override protected void handleOnDestroy(){WorkService.rest(false);}
}
