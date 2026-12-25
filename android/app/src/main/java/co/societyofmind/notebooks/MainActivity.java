package co.societyofmind.notebooks;
import android.os.Bundle;
import android.content.Intent;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    final NativeQuickNote quickNote=new NativeQuickNote(this);
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WorkspaceNative.class);
        registerPlugin(MeetingNative.class);
        registerPlugin(AndroidSummaryNative.class);
        registerPlugin(AndroidSpeechNative.class);
        registerPlugin(AndroidSpeakerNative.class);
        registerPlugin(AccountNative.class);
        registerPlugin(HandwritingNative.class);
        registerPlugin(UpdateNative.class);
        registerPlugin(MembershipNative.class);
        super.onCreate(savedInstanceState);
        getBridge().getWebView().getSettings().setAllowFileAccess(false);
        quickNote.install();quickNote.accept(getIntent());
    }
    @Override public void onStart(){super.onStart();MeetingRecorderService.setAppVisible(true);}
    @Override public void onStop(){super.onStop();MeetingRecorderService.setAppVisible(false);}
    @Override protected void onNewIntent(Intent intent){super.onNewIntent(intent);quickNote.accept(intent);}
}
