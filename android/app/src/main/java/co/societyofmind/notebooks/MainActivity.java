package co.societyofmind.notebooks;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle savedInstanceState) {
        registerPlugin(WorkspaceNative.class);
        registerPlugin(AccountNative.class);
        registerPlugin(HandwritingNative.class);
        registerPlugin(UpdateNative.class);
        registerPlugin(MembershipNative.class);
        super.onCreate(savedInstanceState);
        getBridge().getWebView().getSettings().setAllowFileAccess(false);
    }
}
