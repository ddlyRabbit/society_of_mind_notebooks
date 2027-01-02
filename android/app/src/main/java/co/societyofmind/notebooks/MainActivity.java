package co.societyofmind.notebooks;
import android.os.Bundle;
import android.content.Intent;
import android.os.Environment;
import com.getcapacitor.BridgeActivity;
import java.io.File;

public class MainActivity extends BridgeActivity {
    final NativeQuickNote quickNote=new NativeQuickNote(this);
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WorkspaceNative.class);
        registerPlugin(MeetingNative.class);
        registerPlugin(WorkNative.class);
        registerPlugin(GemmaNative.class);
        registerPlugin(AndroidSpeechNative.class);
        registerPlugin(AccountNative.class);
        registerPlugin(UpdateNative.class);
        registerPlugin(MembershipNative.class);
        super.onCreate(savedInstanceState);
        getBridge().getWebView().getSettings().setAllowFileAccess(false);
        // The camera writes a photo here for the page to read. Once it is in a notebook the copy is not needed.
        File[] photos=getExternalFilesDir(Environment.DIRECTORY_PICTURES)==null?null:getExternalFilesDir(Environment.DIRECTORY_PICTURES).listFiles((dir,name)->name.startsWith("JPEG_"));
        if(photos!=null)for(File photo:photos)if(photo.lastModified()<System.currentTimeMillis()-3_600_000L)photo.delete();
        quickNote.install();quickNote.accept(getIntent());
    }
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);quickNote.accept(intent);}
}
