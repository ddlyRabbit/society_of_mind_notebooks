package co.societyofmind.notebooks;

import android.content.Intent;
import android.net.Uri;
import android.content.pm.PackageInfo;
import android.os.Build;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.UpdateAvailability;

@CapacitorPlugin(name="UpdateNative")
public class UpdateNative extends Plugin {
    private AppUpdateManager manager;
    private ActivityResultLauncher<IntentSenderRequest> launcher;
    @Override public void load() {
        manager = AppUpdateManagerFactory.create(getContext());
        launcher = getActivity().registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(),
            result -> notifyListeners("updateFlowFinished",new JSObject()));
    }
    private JSObject state(String status) {
        JSObject out = new JSObject();
        out.put("channel","play"); out.put("status",status);
        try {
            PackageInfo info = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(),0);
            out.put("installedVersion",info.versionName);
            out.put("installedCode",Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode);
        } catch(Exception ignored) {}
        return out;
    }
    private boolean allowed(AppUpdateInfo info) {
        return (info.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE ||
                info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS) &&
                info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE);
    }
    @PluginMethod public void check(PluginCall call) {
        manager.getAppUpdateInfo().addOnSuccessListener(info -> {
            JSObject out = state(allowed(info) ? "available" :
                info.updateAvailability() == UpdateAvailability.UPDATE_NOT_AVAILABLE ? "current" : "store");
            if (allowed(info)) out.put("versionCode",info.availableVersionCode());
            call.resolve(out);
        }).addOnFailureListener(e -> call.resolve(state("store")));
    }
    @PluginMethod public void install(PluginCall call) {
        manager.getAppUpdateInfo().addOnSuccessListener(info -> {
            if (!allowed(info)) { call.resolve(state("store")); return; }
            getActivity().runOnUiThread(() -> {
                try {
                    if (manager.startUpdateFlowForResult(info,launcher,AppUpdateOptions.newBuilder(AppUpdateType.IMMEDIATE).build()))
                        call.resolve(state("installerOpened"));
                    else call.resolve(state("store"));
                } catch(Exception e) { call.resolve(state("store")); }
            });
        }).addOnFailureListener(e -> call.resolve(state("store")));
    }
    @PluginMethod public void openStore(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            String uri = "market://details?id=" + getContext().getPackageName();
            try { getActivity().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(uri)).setPackage("com.android.vending")); }
            catch(Exception e) {
                try { getActivity().startActivity(new Intent(Intent.ACTION_VIEW,Uri.parse("https://play.google.com/store/apps/details?id="+getContext().getPackageName()))); }
                catch(Exception unavailable) { call.reject("No store or browser available"); return; }
            }
            call.resolve(state("storeOpened"));
        });
    }
}
