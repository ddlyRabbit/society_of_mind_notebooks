package co.societyofmind.notebooks;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
@CapacitorPlugin(name="AndroidSpeakerNative")
public final class AndroidSpeakerNative extends Plugin {
    @PluginMethod public void probe(PluginCall c){JSObject r=new JSObject();r.put("available",false);r.put("runtimeBuildVerified",false);r.put("runtimeVerified",false);c.resolve(r);}
}
