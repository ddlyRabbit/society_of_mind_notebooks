package co.societyofmind.notebooks;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import java.util.Collections;
import java.util.UUID;

/** Per-install proof prevents arbitrary exported Activity intents from creating a note. */
final class NativeQuickNote {
    private static final String ACTION="co.societyofmind.notebooks.action.QUICK_NOTE";
    private final Activity activity;
    private String pending;
    private Runnable listener;
    NativeQuickNote(Activity activity){this.activity=activity;}
    private String proof(){
        android.content.SharedPreferences p=activity.getSharedPreferences("quick-note-shortcut",Context.MODE_PRIVATE);
        String token=p.getString("proof",null);
        if(token==null){token=UUID.randomUUID().toString();p.edit().putString("proof",token).apply();}
        return token;
    }
    void install(){
        if(android.os.Build.VERSION.SDK_INT<25)return;
        try{
            Intent intent=new Intent(ACTION).setClass(activity,activity.getClass()).putExtra("shortcutProof",proof());
            ShortcutInfo shortcut=new ShortcutInfo.Builder(activity,"quick-note").setShortLabel("Quick Note")
                .setLongLabel("Open a quick note").setIntent(intent).build();
            ShortcutManager manager=activity.getSystemService(ShortcutManager.class);
            if(manager!=null)manager.addDynamicShortcuts(Collections.singletonList(shortcut));
        }catch(Exception ignored){}
    }
    boolean accept(Intent intent){
        if(intent==null||!ACTION.equals(intent.getAction())||!proof().equals(intent.getStringExtra("shortcutProof")))return false;
        intent.removeExtra("shortcutProof");intent.setAction(Intent.ACTION_MAIN);pending=UUID.randomUUID().toString();
        if(listener!=null)listener.run();return true;
    }
    String take(){String result=pending;pending=null;return result;}
    void listen(Runnable listener){this.listener=listener;}
}
