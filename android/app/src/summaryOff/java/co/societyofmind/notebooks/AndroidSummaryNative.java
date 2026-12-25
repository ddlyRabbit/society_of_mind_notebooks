package co.societyofmind.notebooks;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
@CapacitorPlugin(name="AndroidSummaryNative")
public final class AndroidSummaryNative extends Plugin {
    @PluginMethod public void probe(PluginCall call){JSObject r=new JSObject();r.put("available",false);call.resolve(r);}
}
