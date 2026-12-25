package co.societyofmind.notebooks;

import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;

/** Fixed first-party home navigation. No caller-controlled intent, extras, path or package. */
final class LearnHomeLink {
    static final String PACKAGE = "co.societyofmind.learn.preview";
    static final String ACTIVITY = "co.societyofmind.learn.MainActivity";
    static final String WEB_HOME = "https://learn.societyofmind.co/";
    interface Launcher { void start(Intent intent); }
    static boolean open(Launcher launcher) {
        Intent learn = new Intent(Intent.ACTION_MAIN)
            .setComponent(new ComponentName(PACKAGE, ACTIVITY))
            .addCategory(Intent.CATEGORY_LAUNCHER)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED);
        try { launcher.start(learn); return true; }
        catch (ActivityNotFoundException | SecurityException absentOrUnavailable) {
            launcher.start(new Intent(Intent.ACTION_VIEW, Uri.parse(WEB_HOME)).addCategory(Intent.CATEGORY_BROWSABLE));
            return false;
        }
    }
    private LearnHomeLink() {}
}
