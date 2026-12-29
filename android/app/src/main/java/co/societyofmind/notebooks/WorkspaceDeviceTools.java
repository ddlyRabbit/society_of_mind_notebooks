package co.societyofmind.notebooks;

import android.app.Activity;
import android.app.KeyguardManager;
import android.content.Context;
import android.os.Build;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.biometric.BiometricManager;
import androidx.biometric.BiometricPrompt;
import androidx.core.content.ContextCompat;
import androidx.fragment.app.FragmentActivity;
import com.google.mlkit.vision.documentscanner.GmsDocumentScannerOptions;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanning;
import com.google.mlkit.vision.documentscanner.GmsDocumentScanningResult;
import org.json.JSONObject;
import java.io.File;
import java.io.IOException;
import java.util.function.Consumer;

/** Native device-only consent: no cloud upload, no raw biometric data. */
final class WorkspaceDeviceTools {
    interface ScanSink { void accept(Uri uri,int pages,Consumer<JSONObject> reply); }
    private final FragmentActivity activity;
    private final ActivityResultLauncher<IntentSenderRequest> scannerLauncher;
    private final ActivityResultLauncher<Intent> credentialLauncher;
    private String authChallenge,authDoc,authOwner;
    private final ScanSink sink;
    private Consumer<JSONObject> scanReply,authReply;
    private BiometricPrompt prompt;
    WorkspaceDeviceTools(FragmentActivity activity,ScanSink sink){
        this.activity=activity;this.sink=sink;
        credentialLauncher=activity.registerForActivityResult(new ActivityResultContracts.StartActivityForResult(),result->{
            Consumer<JSONObject> reply=authReply;if(reply==null)return;
            authReply=null;
            if(result.getResultCode()==Activity.RESULT_OK)reply.accept(verified(authChallenge,authDoc,authOwner));
            else reply.accept(result("cancelled",true));
            authChallenge=authDoc=authOwner=null;
        });
        scannerLauncher=activity.registerForActivityResult(new ActivityResultContracts.StartIntentSenderForResult(),result->{
            Consumer<JSONObject> reply=scanReply;scanReply=null;if(reply==null)return;
            if(result.getResultCode()!=Activity.RESULT_OK||result.getData()==null){reply.accept(result("cancelled",true));return;}
            try{
                GmsDocumentScanningResult scan=GmsDocumentScanningResult.fromActivityResultIntent(result.getData());
                GmsDocumentScanningResult.Pdf pdf=scan==null?null:scan.getPdf();
                if(pdf==null||pdf.getPageCount()<1||pdf.getPageCount()>30||pdf.getUri()==null)throw new IllegalArgumentException();
                sink.accept(pdf.getUri(),pdf.getPageCount(),reply);
            }catch(Exception e){reply.accept(result("error","Scanner did not return a valid PDF"));}
        });
    }
    /** The file at this path when it lies in one of the app's own folders, otherwise null. */
    static File ownFile(String path,File... folders){
        if(path==null)return null;
        try{
            File file=new File(path).getCanonicalFile();if(!file.isFile())return null;
            for(File folder:folders)if(folder!=null&&file.getPath().startsWith(folder.getCanonicalPath()+File.separator))return file;
        }catch(IOException ignored){}
        return null;
    }
    static JSONObject result(String key,Object value){
        JSONObject r=new JSONObject();try{r.put(key,value);}catch(Exception ignored){}return r;
    }
    void scan(Consumer<JSONObject> reply){
        activity.runOnUiThread(()->{
            if(scanReply!=null||authReply!=null){reply.accept(result("error","Another device prompt is open"));return;}
            scanReply=reply;
            try{
                GmsDocumentScannerOptions options=new GmsDocumentScannerOptions.Builder()
                    .setGalleryImportAllowed(true).setPageLimit(30)
                    .setResultFormats(GmsDocumentScannerOptions.RESULT_FORMAT_PDF)
                    .setScannerMode(GmsDocumentScannerOptions.SCANNER_MODE_FULL).build();
                GmsDocumentScanning.getClient(options).getStartScanIntent(activity)
                    .addOnSuccessListener(sender->{
                        if(scanReply!=reply)return;
                        try{scannerLauncher.launch(new IntentSenderRequest.Builder(sender).build());}
                        catch(Exception e){scanReply=null;reply.accept(result("unavailable",true));}
                    }).addOnFailureListener(error->{if(scanReply==reply){scanReply=null;reply.accept(result("unavailable",true));}});
            }catch(Exception e){scanReply=null;reply.accept(result("unavailable",true));}
        });
    }
    static boolean validScope(String challenge,String doc,String owner){
        return challenge!=null&&challenge.matches("[A-Za-z0-9_-]{16,128}")&&doc!=null&&doc.length()>0&&doc.length()<=180&&owner!=null&&owner.length()>0&&owner.length()<=240
            &&doc.chars().noneMatch(Character::isISOControl)&&owner.chars().noneMatch(Character::isISOControl);
    }
    private static JSONObject verified(String challenge,String doc,String owner){
        JSONObject result=result("verified",true);
        try{result.put("challenge",challenge).put("docId",doc).put("owner",owner).put("expiresAt",System.currentTimeMillis()+60_000L);}catch(Exception ignored){}
        return result;
    }
    void authenticate(String challenge,String doc,String owner,Consumer<JSONObject> reply){
        if(!validScope(challenge,doc,owner)){reply.accept(result("error","Invalid notebook unlock request"));return;}
        activity.runOnUiThread(()->{
            if(authReply!=null||scanReply!=null){reply.accept(result("error","Another device prompt is open"));return;}
            // Strong biometric + device-credential combination is only
            // supported from API30. Older supported Android uses the actual
            // OS credential confirmation, never a simulated verification.
            if(Build.VERSION.SDK_INT<30){
                KeyguardManager keyguard=(KeyguardManager)activity.getSystemService(Context.KEYGUARD_SERVICE);
                if(keyguard==null||!keyguard.isDeviceSecure()){reply.accept(result("unavailable",true));return;}
                Intent intent=keyguard.createConfirmDeviceCredentialIntent("Unlock notebook","Verify on this device to continue");
                if(intent==null){reply.accept(result("unavailable",true));return;}
                authReply=reply;authChallenge=challenge;authDoc=doc;authOwner=owner;
                try{credentialLauncher.launch(intent);}catch(Exception error){authReply=null;authChallenge=authDoc=authOwner=null;reply.accept(result("unavailable",true));}
                return;
            }
            int authenticators=BiometricManager.Authenticators.BIOMETRIC_STRONG|BiometricManager.Authenticators.DEVICE_CREDENTIAL;
            if(BiometricManager.from(activity).canAuthenticate(authenticators)!=BiometricManager.BIOMETRIC_SUCCESS){reply.accept(result("unavailable",true));return;}
            authReply=reply;
            try{
                prompt=new BiometricPrompt(activity,ContextCompat.getMainExecutor(activity),new BiometricPrompt.AuthenticationCallback(){
                    @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult success){
                        if(authReply!=reply)return;authReply=null;prompt=null;
                        reply.accept(verified(challenge,doc,owner));
                    }
                    @Override public void onAuthenticationError(int code,CharSequence message){
                        if(authReply!=reply)return;authReply=null;prompt=null;
                        JSONObject denied=result("verified",false);
                        try{denied.put("cancelled",code==BiometricPrompt.ERROR_CANCELED||code==BiometricPrompt.ERROR_USER_CANCELED||code==BiometricPrompt.ERROR_NEGATIVE_BUTTON);}catch(Exception ignored){}
                        reply.accept(denied);
                    }
                });
                prompt.authenticate(new BiometricPrompt.PromptInfo.Builder().setTitle("Unlock notebook")
                    .setSubtitle("Verify on this device to continue").setAllowedAuthenticators(authenticators).build());
            }catch(Exception e){authReply=null;prompt=null;reply.accept(result("unavailable",true));}
        });
    }
    void invalidateAuth(){Consumer<JSONObject> reply=authReply;authReply=null;authChallenge=authDoc=authOwner=null;if(prompt!=null)prompt.cancelAuthentication();prompt=null;if(reply!=null)reply.accept(result("cancelled",true));}
    void destroy(){invalidateAuth();scanReply=null;}
}
