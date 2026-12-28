package co.societyofmind.notebooks;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import androidx.activity.result.ActivityResult;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import androidx.webkit.WebMessageCompat;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.documentfile.provider.DocumentFile;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.ClearTokenRequest;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.*;
import java.net.*;
import java.security.KeyStore;
import java.util.*;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

@CapacitorPlugin(name="WorkspaceNative")
public class WorkspaceNative extends Plugin {
    /** Local immutable installed build metadata only. No policy/network/update action. */
    @PluginMethod public void releasePolicyInfo(PluginCall call){
        try{
            android.content.pm.PackageInfo info=getContext().getPackageManager().getPackageInfo(getContext().getPackageName(),0);
            long version=android.os.Build.VERSION.SDK_INT>=28?info.getLongVersionCode():info.versionCode;
            if(version<1||version>2100000000L)throw new IllegalStateException("Invalid installed version");
            String channel;
            switch(BuildConfig.BUILD_TYPE){
                case "sideload":channel="direct";break;
                case "release":channel="play";break;
                case "debug":channel="development";break;
                default:throw new IllegalStateException("Unknown build channel");
            }
            JSObject r=new JSObject();r.put("app","notebooks");r.put("platform","android");r.put("channel",channel);r.put("versionCode",(int)version);call.resolve(r);
        }catch(Exception e){call.reject("Installed build metadata unavailable");}
    }
    private static final int MAX_BYTES = 30 * 1024 * 1024;
    private static final int MAX_TRANSFER = 200 * 1024 * 1024;
    private static final int MAX_CHUNK = 1024 * 1024;
    private final Map<String,Long> expectedSizes = new java.util.concurrent.ConcurrentHashMap<>();
    private static final String KEY_ALIAS = "som-notebooks-secret-v1";
    private static final Object FOLDER_WORKSPACE_LOCK=new Object();
    private final ExecutorService executor = Executors.newFixedThreadPool(2);
    private final Handler handler = new Handler(Looper.getMainLooper());
    private PluginCall oauthCall, googleCall;
    private String googleAccessToken;
    private Uri oauthRedirect;
    private ActivityResultLauncher<IntentSenderRequest> googleLauncher;
    private WorkspaceDeviceTools deviceTools;
    private String workspaceSession="";
    private final Set<String> seenWorkspaceSessions=new HashSet<>();
    private final ArrayDeque<Intent> incomingShares = new ArrayDeque<>();
    private void enqueueShare(Intent intent) {
        if(intent==null || !Intent.ACTION_SEND.equals(intent.getAction()))return;
        String type=intent.getType();
        if(type==null||!(type.equals("text/plain")||type.equals("application/pdf")||type.startsWith("image/")))return;
        synchronized(incomingShares) {
            if(incomingShares.size()>=4)incomingShares.removeFirst();
            incomingShares.addLast(intent);
        }
        // Wake the editor; its startup drain also sees the bounded native
        // queue, so do not accumulate unbounded retained listener events.
        notifyListeners("incomingShare",new JSObject());
    }
    @PluginMethod public void takeIncomingShare(PluginCall call) {
        final Intent intent;
        synchronized(incomingShares){intent=incomingShares.pollFirst();}
        if(intent==null){call.resolve(new JSObject());return;}
        executor.execute(()->{String token=null;try{
            String type=intent.getType();
            JSObject result=new JSObject();
            if("text/plain".equals(type)) {
                CharSequence text=intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
                if(text==null||text.length()==0)throw new IOException();
                result.put("kind","text");result.put("text",text.subSequence(0,Math.min(text.length(),20000)).toString());
                String subject=intent.getStringExtra(Intent.EXTRA_SUBJECT);
                if(subject!=null)result.put("title",subject.substring(0,Math.min(subject.length(),180)));
                call.resolve(result);return;
            }
            Uri uri=(Uri)intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if(uri==null||!"content".equals(uri.getScheme())||getContext().getPackageName().concat(".fileprovider").equals(uri.getAuthority())||(intent.getFlags()&Intent.FLAG_GRANT_READ_URI_PERMISSION)==0)throw new IOException("Shared content has no read grant");
            final boolean isPDF="application/pdf".equals(type);
            final long limit=isPDF?MAX_TRANSFER:20L*1024*1024;
            String name=isPDF?"Shared document.pdf":"Shared image";
            try(android.database.Cursor cursor=getContext().getContentResolver().query(uri,new String[]{android.provider.OpenableColumns.DISPLAY_NAME},null,null,null)){
                if(cursor!=null&&cursor.moveToFirst()&&!cursor.isNull(0)){String candidate=cursor.getString(0);if(candidate!=null&&!candidate.isEmpty())name=candidate.substring(0,Math.min(candidate.length(),180));}
            }catch(Exception ignored){}
            token=newTransfer();File file=transfer(token);long length;
            try(InputStream in=getContext().getContentResolver().openInputStream(uri);OutputStream out=new FileOutputStream(file)){length=copyBounded(in,out,limit);}
            if(length<=0||isPDF&&!isPdf(file))throw new IOException("Invalid shared file");
            expectedSizes.put(token,length);
            result.put("kind",isPDF?"pdf":"image");result.put("mimeType",type);result.put("name",name);result.put("size",length);result.put("token",token);
            call.resolve(result);
        }catch(Exception e){if(token!=null){expectedSizes.remove(token);try{transfer(token).delete();}catch(Exception ignored){}}call.reject("Could not open shared content. Import a local copy instead.");}});
    }
    @PluginMethod public void openExternalLink(PluginCall call) {
        try {
            Uri url=Uri.parse(call.getString("url",""));
            if(!"https".equalsIgnoreCase(url.getScheme())||url.getHost()==null||url.getUserInfo()!=null||url.toString().length()>4096)throw new IllegalArgumentException();
            getActivity().runOnUiThread(()->{try{
                getActivity().startActivity(new Intent(Intent.ACTION_VIEW,url).addCategory(Intent.CATEGORY_BROWSABLE));call.resolve();
            }catch(Exception e){call.reject("No browser is available");}});
        }catch(Exception e){call.reject("Invalid source link");}
    }

    @Override public void load() {
        MainActivity activity=(MainActivity)getActivity();
        activity.quickNote.listen(()->{if(trustedWorkspace())bridge.getWebView().evaluateJavascript("window.dispatchEvent(new Event('quickNoteRequested'))",null);});
        deviceTools=new WorkspaceDeviceTools(activity,(uri,pages,reply)->executor.execute(()->{
            String token=null;
            try{
                // Google's scanner leaves the PDF as a plain file in this app's own storage, not as shared content.
                File scanned=null;
                if("file".equals(uri.getScheme())){
                    scanned=WorkspaceDeviceTools.ownFile(uri.getPath(),getContext().getCacheDir(),getContext().getFilesDir(),getContext().getExternalCacheDir(),getContext().getExternalFilesDir(null));
                    if(scanned==null)throw new IOException();
                }else if(!"content".equals(uri.getScheme()))throw new IOException();
                token=newTransfer();File file=transfer(token);long size;
                try(InputStream in=scanned==null?getContext().getContentResolver().openInputStream(uri):new FileInputStream(scanned);OutputStream out=new FileOutputStream(file)){size=copyBounded(in,out,MAX_TRANSFER);}
                if(size<=0||!isPdf(file))throw new IOException();
                expectedSizes.put(token,size);JSONObject response=new JSONObject().put("token",token).put("size",size).put("name","Scan.pdf").put("pageCount",pages).put("mimeType","application/pdf");reply.accept(response);
            }catch(Exception e){if(token!=null){expectedSizes.remove(token);try{transfer(token).delete();}catch(Exception ignored){}}reply.accept(WorkspaceDeviceTools.result("error","Could not read scanned PDF"));}
        }));
        if(WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER))try{
            WebViewCompat.addWebMessageListener(bridge.getWebView(),"notebooksDeviceBridge",Collections.singleton("https://localhost"),(view,message,origin,main,reply)->{
                if(!main||!"https".equals(origin.getScheme())||!"localhost".equals(origin.getHost())||(origin.getPort()!=-1&&origin.getPort()!=443)||!trustedWorkspace()||message.getType()!=WebMessageCompat.TYPE_STRING||message.getData()==null||message.getData().length()>4096)return;
                try{
                    JSONObject request=new JSONObject(message.getData());String id=request.optString("id",""),session=request.optString("session","");
                    if(!id.matches("[A-Za-z0-9_-]{1,64}")||!session.matches("[0-9a-fA-F-]{36}"))return;
                    if(!session.equals(workspaceSession)){
                        if(seenWorkspaceSessions.contains(session))return;
                        if(seenWorkspaceSessions.size()>=1024)seenWorkspaceSessions.clear();
                        workspaceSession=session;seenWorkspaceSessions.add(session);deviceTools.invalidateAuth();invalidatePreparedExports();
                    }
                    java.util.function.Consumer<JSONObject> respond=value->sendDevice(reply,id,session,value);
                    switch(request.optString("method")){
                        case "probe":respond.accept(WorkspaceDeviceTools.result("ready",true));break;
                        case "takeQuickNote":String note=activity.quickNote.take();respond.accept(note==null?new JSONObject():WorkspaceDeviceTools.result("requestId",note));break;
                        case "scanDocument":deviceTools.scan(respond);break;
                        case "authenticateNotebook":deviceTools.authenticate(request.optString("challenge",null),request.optString("docId",null),request.optString("owner",null),respond);break;
                    }
                }catch(Exception ignored){}
            });
        }catch(Exception ignored){/* fail closed; no legacy device bridge */}
        Intent initial=getActivity().getIntent();
        enqueueShare(initial);
        // Avoid re-reading the initial share after a rotation/plugin recreation.
        if(initial!=null&&Intent.ACTION_SEND.equals(initial.getAction()))getActivity().setIntent(new Intent(Intent.ACTION_MAIN));
        googleLauncher = getActivity().registerForActivityResult(
            new ActivityResultContracts.StartIntentSenderForResult(), result -> {
                PluginCall call = googleCall;
                googleCall = null;
                if (call == null) return;
                // Play services can return a more specific outcome in the intent.
                if(result.getData()==null){call.reject("Google sign-in closed before access was confirmed. Tap Google Drive to retry.");return;}
                try { resolveGoogle(call, Identity.getAuthorizationClient(getActivity()).getAuthorizationResultFromIntent(result.getData())); }
                catch (com.google.android.gms.common.api.ApiException e) {
                    call.reject(e.getStatusCode()==com.google.android.gms.common.api.CommonStatusCodes.CANCELED
                        ?"Google authorization canceled":"Google sign-in failed ("+e.getStatusCode()+"). Tap Google Drive to retry.");
                }catch (Exception e) { call.reject("Google sign-in could not finish. Tap Google Drive to retry."); }
            });
    }

    private boolean trustedWorkspace(){
        try{Uri url=Uri.parse(bridge.getWebView().getUrl());return "https".equals(url.getScheme())&&"localhost".equals(url.getHost())&&(url.getPort()==-1||url.getPort()==443)&&(url.getPath()==null||url.getPath().equals("/")||url.getPath().equals("/index.html"));}
        catch(Exception e){return false;}
    }
    private void sendDevice(JavaScriptReplyProxy reply,String id,String session,JSONObject value){
        getActivity().runOnUiThread(()->{
            if(!trustedWorkspace()||!session.equals(workspaceSession)){discardScanResult(value);return;}
            try{reply.postMessage(new JSONObject().put("id",id).put("result",value).toString());}
            catch(Exception ignored){discardScanResult(value);}
        });
    }
    private void discardScanResult(JSONObject value){
        String token=value.optString("token","");
        if(!token.isEmpty())executor.execute(()->{expectedSizes.remove(token);try{transfer(token).delete();}catch(Exception ignored){}});
    }

    @PluginMethod public void stylusSupport(PluginCall call) {
        android.content.pm.PackageManager pm=getContext().getPackageManager();
        boolean supported=pm.hasSystemFeature("android.hardware.touchscreen.stylus")
                ||pm.hasSystemFeature("com.sec.feature.spen_usp");
        for(int id:android.view.InputDevice.getDeviceIds()){
            android.view.InputDevice d=android.view.InputDevice.getDevice(id);
            if(d!=null&&!d.isVirtual()&&(d.supportsSource(android.view.InputDevice.SOURCE_STYLUS)
                    ||d.supportsSource(android.view.InputDevice.SOURCE_BLUETOOTH_STYLUS))){
                supported=true;
                break;
            }
        }
        JSObject result=new JSObject();
        result.put("supported",supported);
        call.resolve(result);
    }

    private IntentSenderRequest pendingConsent;
    private void launchConsentWhenResumed(){
        if(pendingConsent==null||googleCall==null||
                !getActivity().getLifecycle().getCurrentState().isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED))return;
        IntentSenderRequest request=pendingConsent;
        pendingConsent=null;
        try{googleLauncher.launch(request);}
        catch(Exception e){PluginCall call=googleCall;googleCall=null;call.reject("Unable to open Google authorization. Try again.");}
    }
    @Override protected void handleOnResume(){launchConsentWhenResumed();}

    @PluginMethod public void googleAuthorize(PluginCall call) {
        try {
            JSArray values=call.getArray("scopes");
            if (values==null || values.length()==0 || values.length()>4) throw new IllegalArgumentException("Invalid scopes");
            List<Scope> scopes=new ArrayList<>();
            for(int i=0;i<values.length();i++){
                String scope=values.getString(i);
                if (!scope.equals("https://www.googleapis.com/auth/drive.file") && !scope.equals("https://www.googleapis.com/auth/drive") && !scope.equals("openid") && !scope.equals("email") && !scope.equals("profile")) throw new IllegalArgumentException("Unexpected scope");
                scopes.add(new Scope(scope));
            }
            boolean interactive=Boolean.TRUE.equals(call.getBoolean("interactive",true));
            boolean force=Boolean.TRUE.equals(call.getBoolean("force",false));
            getActivity().runOnUiThread(()->{
                if (googleCall!=null) { call.reject("Google authorization already open"); return; }
                googleCall=call;
                try {
                String stale=force?cachedGoogleAccessToken():null;
                if(stale!=null){
                    Identity.getAuthorizationClient(getActivity()).clearToken(ClearTokenRequest.builder().setToken(stale).build())
                        .addOnSuccessListener(ignored->{if(stale.equals(googleAccessToken))googleAccessToken=null;requestGoogle(call,scopes,interactive);})
                        .addOnFailureListener(e->{if(googleCall==call){googleCall=null;call.reject("Could not refresh Google authorization. Reconnect.");}});
                }else requestGoogle(call,scopes,interactive);
                }catch(Exception e){if(googleCall==call){googleCall=null;call.reject("Google authorization unavailable");}}
            });
        } catch(Exception e){call.reject("Invalid Google request");}
    }
    private void requestGoogle(PluginCall call,List<Scope> scopes,boolean interactive){
        if(googleCall!=call)return;
        try{
                Identity.getAuthorizationClient(getActivity()).authorize(new AuthorizationRequest.Builder().setRequestedScopes(scopes).setOptOutIncludingGrantedScopes(true).build())
                    .addOnSuccessListener(result->{
                        if (googleCall!=call) return;
                        if(result.hasResolution()){
                            if(!interactive){ googleCall=null; call.reject("Google authorization needed"); return; }
                            try { pendingConsent=new IntentSenderRequest.Builder(result.getPendingIntent()).build();launchConsentWhenResumed(); }
                            catch(Exception e){googleCall=null; call.reject("Unable to open Google authorization");}
                        } else { googleCall=null; resolveGoogle(call,result); }
                    }).addOnFailureListener(e->{if(googleCall==call){googleCall=null;call.reject("Google authorization unavailable");}});
        }catch(Exception e){if(googleCall==call){googleCall=null;call.reject("Google authorization unavailable");}}
    }
    // Clear only this app/device cache. A project-level revoke would also
    // disconnect the user's Learn app, which shares the same OAuth project.
    @PluginMethod public void googleDisconnect(PluginCall call){
        getActivity().runOnUiThread(()->{
            pendingConsent=null;
            if(googleCall!=null){PluginCall previous=googleCall;googleCall=null;previous.reject("Google connection disconnected");}
            String stale=cachedGoogleAccessToken();googleAccessToken=null;
            if(stale==null){call.resolve();return;}
            try{Identity.getAuthorizationClient(getActivity()).clearToken(ClearTokenRequest.builder().setToken(stale).build())
                .addOnSuccessListener(ignored->call.resolve())
                .addOnFailureListener(e->call.reject("Local connection removed; token cache could not be cleared. Reconnect explicitly."));}
            catch(Exception e){call.reject("Local connection removed; token cache could not be cleared. Reconnect explicitly.");}
        });
    }
    // After a process restart the encrypted app-owned connection can still
    // hold the rejected token even though the Java field is empty. Resolve it
    // within native storage; never pass it in a bridge call or write it to logs.
    private String cachedGoogleAccessToken(){
        if(googleAccessToken!=null)return googleAccessToken;
        try{
            String saved=get("secret:workspace.cloud.v1.google");
            if(saved!=null){
                String token=new org.json.JSONObject(saved).optString("accessToken","");
                if(!token.isEmpty()&&token.length()<=16384)return token;
            }
        }catch(Exception ignored){}
        return null;
    }
    private void resolveGoogle(PluginCall call,AuthorizationResult result){
        if(result.getAccessToken()==null){call.reject("Google did not provide access");return;}
        JSObject data=new JSObject();
        googleAccessToken=result.getAccessToken();
        data.put("accessToken", googleAccessToken);
        data.put("grantedScopes",new JSArray(result.getGrantedScopes()));
        call.resolve(data);
    }
    @PluginMethod public void authorize(PluginCall call) {
        String raw=call.getString("url"), redirect=call.getString("redirectUri");
        try {
            Uri u=Uri.parse(raw), r=Uri.parse(redirect);
            if (!"https".equals(u.getScheme()) || !"login.microsoftonline.com".equals(u.getHost()) || u.getUserInfo()!=null || !"co.societyofmind.notebooks".equals(r.getScheme()) || !"oauth".equals(r.getHost())) throw new IllegalArgumentException();
            getActivity().runOnUiThread(()->{
                if(oauthCall!=null){call.reject("Authorization already open");return;}
                oauthCall=call; oauthRedirect=r;
                try{ getActivity().startActivity(new Intent(Intent.ACTION_VIEW,u)); }
                catch(Exception e){oauthCall=null;call.reject("No system browser available");return;}
                handler.postDelayed(()->{ if(oauthCall==call){oauthCall=null; oauthRedirect=null;call.reject("Authorization timed out");}},180000);
            });
        }catch(Exception e){call.reject("Invalid authorization request");}
    }
    @Override protected void handleOnPause(){invalidatePreparedExports();}
    @Override protected void handleOnDestroy(){invalidatePreparedExports();if(pendingExportSave!=null){pendingExportSave.discard();pendingExportSave=null;}if(deviceTools!=null)deviceTools.destroy();}
    @Override protected void handleOnNewIntent(Intent intent){
        if(Intent.ACTION_SEND.equals(intent.getAction())){enqueueShare(intent);return;}
        Uri r=intent.getData();
        PluginCall call=oauthCall;
        if(call==null || r==null || oauthRedirect==null || !Objects.equals(r.getScheme(),oauthRedirect.getScheme()) || !Objects.equals(r.getAuthority(),oauthRedirect.getAuthority()) || !Objects.equals(r.getPath(),oauthRedirect.getPath()))return;
        oauthCall=null; oauthRedirect=null;
        JSObject data=new JSObject(); data.put("url",r.toString()); call.resolve(data);
    }
    private android.content.SharedPreferences prefs(){return getContext().getSharedPreferences("som-notebooks-secure",Context.MODE_PRIVATE);}
    private SecretKey key() throws Exception {
        KeyStore store=KeyStore.getInstance("AndroidKeyStore"); store.load(null);
        if(store.containsAlias(KEY_ALIAS))return (SecretKey)store.getKey(KEY_ALIAS,null);
        synchronized(WorkspaceNative.class){
            store.load(null);if(store.containsAlias(KEY_ALIAS))return (SecretKey)store.getKey(KEY_ALIAS,null);
            KeyGenerator g=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
            g.init(new KeyGenParameterSpec.Builder(KEY_ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setRandomizedEncryptionRequired(true).setKeySize(256).build());
            return g.generateKey();
        }
    }
    private void put(String name,String value)throws Exception{
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,key());c.updateAAD(name.getBytes("UTF-8"));
        byte[] encrypted=c.doFinal(value.getBytes("UTF-8"));byte[] iv=c.getIV();
        byte[] packed=new byte[iv.length+encrypted.length];System.arraycopy(iv,0,packed,0,iv.length);System.arraycopy(encrypted,0,packed,iv.length,encrypted.length);
        if(!prefs().edit().putString(name,Base64.encodeToString(packed,Base64.NO_WRAP)).commit())throw new IOException("Could not store credentials");
    }
    private String get(String name)throws Exception{
        String encoded=prefs().getString(name,null);if(encoded==null)return null;
        byte[] packed=Base64.decode(encoded,Base64.DEFAULT);
        Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,packed,0,12));c.updateAAD(name.getBytes("UTF-8"));
        return new String(c.doFinal(packed,12,packed.length-12),"UTF-8");
    }
    private String secretKey(PluginCall call){String n=call.getString("key");if(n==null||n.isEmpty()||n.length()>200)throw new IllegalArgumentException("Invalid key");return "secret:"+n;}
    @PluginMethod public void setSecret(PluginCall call){executor.execute(()->{try{String v=call.getString("value");if(v==null||v.length()>100000)throw new IllegalArgumentException();put(secretKey(call),v);call.resolve();}catch(Exception e){call.reject("Secure storage unavailable");}});}
    @PluginMethod public void getSecret(PluginCall call){executor.execute(()->{try{JSObject r=new JSObject();String v=get(secretKey(call));r.put("value",v==null?org.json.JSONObject.NULL:v);call.resolve(r);}catch(Exception e){call.reject("Secure storage unavailable");}});}
    @PluginMethod public void deleteSecret(PluginCall call){executor.execute(()->{try{if(!prefs().edit().remove(secretKey(call)).commit())throw new IOException();call.resolve();}catch(Exception e){call.reject("Secure storage unavailable");}});}
    @PluginMethod public void pickFolder(PluginCall call){
        Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION|Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION|Intent.FLAG_GRANT_PREFIX_URI_PERMISSION);
        startActivityForResult(call,intent,"folderSelected");
    }
    @ActivityCallback private void folderSelected(PluginCall call,ActivityResult result){
        if(call==null)return;
        if(result.getResultCode()!=Activity.RESULT_OK||result.getData()==null||result.getData().getData()==null){call.reject("Folder selection canceled");return;}
        try{
            Uri uri=result.getData().getData();int flags=result.getData().getFlags()&(Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            if((flags&Intent.FLAG_GRANT_READ_URI_PERMISSION)==0||(flags&Intent.FLAG_GRANT_WRITE_URI_PERMISSION)==0)throw new IOException("Select writable folder");
            getContext().getContentResolver().takePersistableUriPermission(uri,Intent.FLAG_GRANT_READ_URI_PERMISSION|Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            DocumentFile root=DocumentFile.fromTreeUri(getContext(),uri);if(root==null||!root.isDirectory())throw new IOException();
            final String name=root.getName()==null?"Selected folder":root.getName();
            String token=UUID.randomUUID().toString();executor.execute(()->{try{put("folder:"+token,uri.toString());JSObject out=new JSObject();out.put("token",token);out.put("name",name);call.resolve(out);}catch(Exception e){call.reject("Could not retain folder access");}});
        }catch(Exception e){call.reject("Folder access unavailable");}
    }
    private String[] components(String p){
        if(p==null||p.isEmpty())return new String[0];
        String[] parts=p.split("/",-1);
        for(String part:parts)if(part.isEmpty()||part.equals(".")||part.equals("..")||part.indexOf('\\')>=0||part.indexOf(0)>=0||part.length()>240)throw new IllegalArgumentException("Invalid path");
        return parts;
    }
    private NativeSafTree nativeTree(DocumentFile root)throws IOException{
        return new NativeSafTree(getContext().getContentResolver(),root);
    }
    private void expectedWorkspace(DocumentFile root,String expected)throws IOException{
        if(expected!=null)NativeFolderProtocol.require(nativeTree(root),expected);
    }
    private DocumentFile root(PluginCall call)throws Exception{
        DocumentFile selected=rootToken(call.getString("token"));
        expectedWorkspace(selected,call.getString("workspaceId"));return selected;
    }
    @PluginMethod public void resolveFolderIdentity(PluginCall call){executor.execute(()->{try{
        synchronized(FOLDER_WORKSPACE_LOCK){
            DocumentFile selected=rootToken(call.getString("token"));
            NativeFolderProtocol.Identity identity=NativeFolderProtocol.resolve(nativeTree(selected),Boolean.TRUE.equals(call.getBoolean("create")));
            JSObject result=new JSObject();result.put("status",identity.status);
            if(identity.workspaceId!=null)result.put("workspaceId",identity.workspaceId);
            call.resolve(result);
        }
    }catch(Exception e){call.reject("Selected workspace is unavailable or has conflicting identity");}});}
    @PluginMethod public void deletePrivateAudioSession(PluginCall call){executor.execute(()->{try{
        synchronized(FOLDER_WORKSPACE_LOCK){
            DocumentFile selected=rootToken(call.getString("token"));
            int removed=NativeFolderProtocol.deleteAudio(nativeTree(selected),call.getString("workspaceId"),call.getString("scope"),call.getString("id"));
            JSObject result=new JSObject();result.put("deleted",removed);call.resolve(result);
        }
    }catch(Exception e){call.reject("Private audio cleanup pending; verify the original workspace and retry");}});}

    private DocumentFile path(DocumentFile dir,String[] parts,boolean build,int end)throws Exception{
        for(int i=0;i<end;i++){
            DocumentFile next=dir.findFile(parts[i]);
            if(next==null&&build)next=dir.createDirectory(parts[i]);
            if(next==null)throw new FileNotFoundException();
            if(i<end-1&&!next.isDirectory())throw new IOException("Invalid path");
            dir=next;
        }
        return dir;
    }
    @PluginMethod public void listFolder(PluginCall call){executor.execute(()->{try{synchronized(FOLDER_WORKSPACE_LOCK){
        String rel=call.getString("path","");String[] parts=components(rel);DocumentFile selected=root(call);DocumentFile dir=path(selected,parts,false,parts.length);
        if(!dir.isDirectory())throw new IOException();
        JSArray files=new JSArray();
        if(rel.isEmpty()&&call.getString("workspaceId")!=null){
            for(NativeFolderProtocol.Entry e:nativeTree(selected).list()){
                String n=e.name;if(n.contains("/")||n.contains("\\"))continue;
                JSObject entry=new JSObject();entry.put("id",n);entry.put("name",n);entry.put("path",n);entry.put("isFolder",!e.regular);entry.put("size",e.size);files.put(entry);
            }
        }else for(DocumentFile f:dir.listFiles()){
            String n=f.getName();if(n==null||n.contains("/")||n.contains("\\"))continue;
            String child=rel.isEmpty()?n:rel+"/"+n;
            JSObject entry=new JSObject();entry.put("id",child);entry.put("name",n);entry.put("path",child);entry.put("isFolder",f.isDirectory());entry.put("size",f.length());files.put(entry);
        }
        expectedWorkspace(selected,call.getString("workspaceId"));JSObject out=new JSObject();out.put("files",files);call.resolve(out);
    }}catch(Exception e){call.reject("Could not list selected folder");}});}
    @PluginMethod public void readFolder(PluginCall call){executor.execute(()->{try{synchronized(FOLDER_WORKSPACE_LOCK){
        String[] parts=components(call.getString("path"));if(parts.length==0)throw new IOException();DocumentFile selected=root(call);byte[] bytes;
        if(portablePrivate(call,parts)){try(InputStream stream=nativeTree(selected).openPrivate(parts[0])){bytes=readBounded(stream,MAX_BYTES);}}
        else {DocumentFile f=path(selected,parts,false,parts.length);if(!f.isFile()||f.length()>MAX_BYTES)throw new IOException();
            try(InputStream stream=getContext().getContentResolver().openInputStream(f.getUri())){bytes=readBounded(stream,MAX_BYTES);}}
        expectedWorkspace(selected,call.getString("workspaceId"));JSObject out=new JSObject();out.put("base64",Base64.encodeToString(bytes,Base64.NO_WRAP));call.resolve(out);
    }}catch(Exception e){call.reject("Could not read selected file (30 MB limit)");}});}
    private boolean portablePrivate(PluginCall call,String[] parts){
        return call.getString("workspaceId")!=null&&parts.length==1&&parts[0].startsWith("somws~");
    }
    private void protectWorkspaceMarker(String[] parts)throws IOException{
        if(parts.length>0&&parts[0].toLowerCase(Locale.ROOT).startsWith(".som-notebooks-workspace-v1"))
            throw new IOException("Reserved workspace identity filename");
    }
    @PluginMethod public void writeFolder(PluginCall call){executor.execute(()->{try{synchronized(FOLDER_WORKSPACE_LOCK){
        String relative=call.getString("path"), raw=call.getString("base64");String[] parts=components(relative);
        if(raw==null||raw.length()>MAX_BYTES*1.4||parts.length==0)throw new IOException();
        byte[] bytes=Base64.decode(raw,Base64.DEFAULT);if(bytes.length>MAX_BYTES)throw new IOException();
        protectWorkspaceMarker(parts);DocumentFile selected=root(call);
        if(portablePrivate(call,parts)){
            nativeTree(selected).writeImmutable(parts[0],()->new ByteArrayInputStream(bytes),MAX_BYTES,call.getString("workspaceId"));
            expectedWorkspace(selected,call.getString("workspaceId"));call.resolve(new JSObject().put("path",relative));return;
        }
        DocumentFile dir=path(selected,parts,true,parts.length-1);if(!dir.isDirectory())throw new IOException();
        String name=parts[parts.length-1];DocumentFile f=dir.findFile(name);
        if(f==null){
            String lower=name.toLowerCase(Locale.ROOT);
            String mime=lower.endsWith(".pdf")?"application/pdf":lower.endsWith(".json")?"application/json":lower.endsWith(".gz")?"application/gzip":"application/octet-stream";
            f=dir.createFile(mime,name);
        }
        if(f==null||!name.equals(f.getName())||!f.isFile())throw new IOException("Filename changed");
        try(OutputStream out=getContext().getContentResolver().openOutputStream(f.getUri(),"wt")){if(out==null)throw new IOException();out.write(bytes);out.flush();}
        expectedWorkspace(selected,call.getString("workspaceId"));JSObject response=new JSObject();response.put("path",relative);call.resolve(response);
    }}catch(Exception e){call.reject("Could not write selected file");}});}
    @PluginMethod public void sharePdf(PluginCall call){executor.execute(()->{try{
        String raw=call.getString("base64"), name=call.getString("name","document.pdf").replaceAll("[^a-zA-Z0-9._-]","_");
        if(raw==null||raw.length()>MAX_BYTES*1.4)throw new IOException();
        byte[] bytes=Base64.decode(raw,Base64.DEFAULT);
        if(bytes.length>MAX_BYTES||bytes.length<5||bytes[0]!='%'||bytes[1]!='P'||bytes[2]!='D'||bytes[3]!='F'||bytes[4]!='-')throw new IOException();
        if(name.isEmpty()||name.length()>100)name="document.pdf";
        if(!name.toLowerCase(Locale.ROOT).endsWith(".pdf"))name+=".pdf";
        File shared=new File(getContext().getCacheDir(),"exports");if(!shared.exists()&&!shared.mkdirs())throw new IOException();
        File[] old=shared.listFiles();if(old!=null)for(File dir:old)if(System.currentTimeMillis()-dir.lastModified()>86400000L){File[] children=dir.listFiles();if(children!=null)for(File child:children)child.delete();dir.delete();}
        File folder=new File(shared,UUID.randomUUID().toString());if(!folder.mkdir())throw new IOException();
        File file=new File(folder,name);try(FileOutputStream out=new FileOutputStream(file)){out.write(bytes);}
        Uri uri=androidx.core.content.FileProvider.getUriForFile(getContext(),getContext().getPackageName()+".fileprovider",file);
        getActivity().runOnUiThread(()->{try{
            Intent send=new Intent(Intent.ACTION_SEND).setType("application/pdf").putExtra(Intent.EXTRA_STREAM,uri)
              .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            send.setClipData(android.content.ClipData.newRawUri("PDF",uri));
            getActivity().startActivity(Intent.createChooser(send,"Share PDF"));call.resolve();
        }catch(Exception e){call.reject("Share unavailable");}});
    }catch(Exception e){call.reject("Could not export PDF (30 MB limit)");}});}
    private File transfer(String token)throws IOException{
        if(token==null||!token.matches("[0-9a-f-]{36}"))throw new IOException("Invalid transfer");
        return new File(getContext().getCacheDir(),"transfers/"+token);
    }
    private String newTransfer()throws IOException{
        File dir=new File(getContext().getCacheDir(),"transfers");if(!dir.exists()&&!dir.mkdirs())throw new IOException();
        File[] old=dir.listFiles();if(old!=null)for(File f:old)if(System.currentTimeMillis()-f.lastModified()>86400000L&&!expectedSizes.containsKey(f.getName()))f.delete();
        return UUID.randomUUID().toString();
    }
    private long copyBounded(InputStream in,OutputStream out,long max)throws IOException{
        if(in==null||out==null)throw new IOException();
        long total=0;byte[] buffer=new byte[65536];int n;while((n=in.read(buffer))!=-1){if(total+n>max)throw new IOException("File too large");out.write(buffer,0,n);total+=n;}out.flush();return total;
    }
    private boolean isPdf(File file)throws IOException{
        try(InputStream in=new FileInputStream(file)){byte[] header=new byte[5];return in.read(header)==5&&java.util.Arrays.equals(header,new byte[]{'%', 'P', 'D', 'F', '-'});}
    }
    private JSObject transferResult(String token,String name,long size){
        JSObject out=new JSObject();out.put("token",token);out.put("size",size);out.put("name",name);out.put("mimeType","application/pdf");return out;
    }
    @PluginMethod public void openFolderFile(PluginCall call){executor.execute(()->{String token=null;try{synchronized(FOLDER_WORKSPACE_LOCK){
        String[] parts=components(call.getString("path"));if(parts.length==0)throw new IOException();DocumentFile selected=root(call);token=newTransfer();File file=transfer(token);long size;
        if(portablePrivate(call,parts)){
            try(InputStream in=nativeTree(selected).openPrivate(parts[0]);OutputStream out=new FileOutputStream(file)){size=copyBounded(in,out,MAX_TRANSFER);}
        }else{DocumentFile f=path(selected,parts,false,parts.length);if(!f.isFile()||f.length()>MAX_TRANSFER)throw new IOException();
            try(InputStream in=getContext().getContentResolver().openInputStream(f.getUri());OutputStream out=new FileOutputStream(file)){size=copyBounded(in,out,MAX_TRANSFER);}}
        expectedWorkspace(selected,call.getString("workspaceId"));expectedSizes.put(token,size);call.resolve(transferResult(token,parts[parts.length-1],size));
    }}catch(Exception e){if(token!=null)try{transfer(token).delete();}catch(Exception ignored){}call.reject("Could not open file (200 MiB limit)");}});}
    @PluginMethod public void createTransfer(PluginCall call){executor.execute(()->{try{
        int size=call.getInt("size",-1);if(size<0||size>MAX_TRANSFER)throw new IOException();String token=newTransfer();
        if(!transfer(token).createNewFile())throw new IOException();expectedSizes.put(token,(long)size);
        JSObject response=new JSObject();response.put("token",token);call.resolve(response);
    }catch(Exception e){call.reject("Could not prepare transfer (200 MiB limit)");}});}
    @PluginMethod public void readChunk(PluginCall call){executor.execute(()->{try{
        String token=call.getString("token");int offset=call.getInt("offset",-1), length=call.getInt("length",MAX_CHUNK);
        File file=transfer(token);Long expected=expectedSizes.get(token);
        if(expected==null||offset<0||length<1||length>MAX_CHUNK||offset>file.length())throw new IOException();
        byte[] buf=new byte[(int)Math.min(length,file.length()-offset)];
        try(RandomAccessFile r=new RandomAccessFile(file,"r")){r.seek(offset);r.readFully(buf);}
        JSObject out=new JSObject();out.put("base64",Base64.encodeToString(buf,Base64.NO_WRAP));out.put("end",offset+buf.length==file.length());call.resolve(out);
    }catch(Exception e){call.reject("Could not read transfer chunk");}});}
    @PluginMethod public void writeChunk(PluginCall call){executor.execute(()->{try{
        String token=call.getString("token"),raw=call.getString("base64");int offset=call.getInt("offset",-1);Long expected=expectedSizes.get(token);
        if(raw==null||raw.length()>MAX_CHUNK*1.4||expected==null||offset<0)throw new IOException();
        byte[] bytes=Base64.decode(raw,Base64.DEFAULT);File file=transfer(token);if(bytes.length>MAX_CHUNK||offset!=file.length()||offset+bytes.length>expected)throw new IOException();
        synchronized(expectedSizes){if(offset!=file.length())throw new IOException();try(OutputStream out=new FileOutputStream(file,true)){out.write(bytes);out.flush();}}
        JSObject out=new JSObject();out.put("size",file.length());call.resolve(out);
    }catch(Exception e){call.reject("Could not write transfer chunk");}});}
    @PluginMethod public void releaseTransfer(PluginCall call){executor.execute(()->{try{
        String token=call.getString("token");File file=transfer(token);expectedSizes.remove(token);if(file.exists()&&!file.delete())throw new IOException();call.resolve();
    }catch(Exception e){call.reject("Could not release transfer");}});}
    private File completeTransfer(String token)throws IOException{
        Long expected=expectedSizes.get(token);File file=transfer(token);if(expected==null||!file.isFile()||file.length()!=expected)throw new IOException("Transfer incomplete");return file;
    }
    private DocumentFile rootToken(String token)throws Exception{
        if(token==null||!token.matches("[0-9a-f-]{36}"))throw new IOException();
        String raw=get("folder:"+token);if(raw==null)throw new IOException();
        DocumentFile file=DocumentFile.fromTreeUri(getContext(),Uri.parse(raw));if(file==null||!file.canRead())throw new IOException();return file;
    }
    @PluginMethod public void commitFolderFile(PluginCall call){executor.execute(()->{try{synchronized(FOLDER_WORKSPACE_LOCK){
        File source=completeTransfer(call.getString("token"));String relative=call.getString("path");String[] parts=components(relative);if(parts.length==0)throw new IOException();
        protectWorkspaceMarker(parts);DocumentFile selected=rootToken(call.getString("folderToken"));expectedWorkspace(selected,call.getString("workspaceId"));
        if(portablePrivate(call,parts)){
            nativeTree(selected).writeImmutable(parts[0],()->new FileInputStream(source),MAX_TRANSFER,call.getString("workspaceId"));
            expectedWorkspace(selected,call.getString("workspaceId"));call.resolve(new JSObject().put("path",relative));return;
        }
        DocumentFile dir=path(selected,parts,true,parts.length-1);String name=parts[parts.length-1];
        DocumentFile f=dir.findFile(name);if(f==null)f=dir.createFile(name.toLowerCase(Locale.ROOT).endsWith(".pdf")?"application/pdf":"application/octet-stream",name);
        if(f==null||!name.equals(f.getName())||!f.isFile())throw new IOException();
        try(InputStream in=new FileInputStream(source);OutputStream out=getContext().getContentResolver().openOutputStream(f.getUri(),"wt")){copyBounded(in,out,MAX_TRANSFER);}
        expectedWorkspace(selected,call.getString("workspaceId"));JSObject response=new JSObject();response.put("path",relative);call.resolve(response);
    }}catch(Exception e){call.reject("Could not write transferred file");}});}
    private static final class ExportSpec {
        final String name,mime;
        ExportSpec(String name,String mime){this.name=name;this.mime=mime;}
    }
    private ExportSpec exportSpec(PluginCall call,File source)throws IOException {
        String mime=call.getString("mimeType","application/pdf");
        String ext;
        if("application/pdf".equals(mime)){if(!isPdf(source))throw new IOException("Invalid PDF");ext=".pdf";}
        else if("application/zip".equals(mime)){
            try(InputStream in=new FileInputStream(source)){
                if(in.read()!=0x50||in.read()!=0x4b||in.read()!=0x03||in.read()!=0x04)throw new IOException("Invalid archive");
            }
            ext=".somnb";
        }else throw new IOException("Unsupported export type");
        if(source.length()<=0||source.length()>MAX_TRANSFER)throw new IOException("Invalid export size");
        String name=call.getString("name","document"+ext).replaceAll("[^\\p{L}\\p{N}._ -]","_").trim();
        if(name.isEmpty()||name.length()>140||name.equals(".")||name.equals(".."))name="document"+ext;
        if(!name.toLowerCase(Locale.ROOT).endsWith(ext)&&!("application/zip".equals(mime)&&name.toLowerCase(Locale.ROOT).endsWith(".zip")))name+=ext;
        return new ExportSpec(name,mime);
    }
    private static final class PreparedExport{
        final File folder,file;final ExportSpec spec;final String scope;final long epoch,expires;
        PreparedExport(File folder,File file,ExportSpec spec,String scope,long epoch){
            this.folder=folder;this.file=file;this.spec=spec;this.scope=scope;this.epoch=epoch;this.expires=android.os.SystemClock.elapsedRealtime()+60000L;
        }
        void discard(){file.delete();folder.delete();}
    }
    private final Map<String,PreparedExport> preparedExports=new java.util.concurrent.ConcurrentHashMap<>();
    private final java.util.concurrent.atomic.AtomicLong exportEpoch=new java.util.concurrent.atomic.AtomicLong();
    private PreparedExport pendingExportSave;
    private void invalidatePreparedExports(){
        exportEpoch.incrementAndGet();
        for(Map.Entry<String,PreparedExport> entry:preparedExports.entrySet())if(preparedExports.remove(entry.getKey(),entry.getValue()))entry.getValue().discard();
    }
    private boolean validExportScope(String scope){return scope!=null&&scope.matches("[A-Za-z0-9_-]{16,128}");}
    // Text only, and only when the person taps Paste summary.
    @PluginMethod public void readClipboard(PluginCall call){
        getActivity().runOnUiThread(()->{
            try{
                android.content.ClipboardManager manager=(android.content.ClipboardManager)getContext().getSystemService(Context.CLIPBOARD_SERVICE);
                android.content.ClipData data=manager==null?null:manager.getPrimaryClip();
                CharSequence value=data==null||data.getItemCount()==0?null:data.getItemAt(0).coerceToText(getContext());
                String text=value==null?"":value.toString();
                JSObject out=new JSObject();out.put("text",text.length()>200000?text.substring(0,200000):text);call.resolve(out);
            }catch(Exception e){call.reject("Could not read the clipboard");}
        });
    }
    @PluginMethod public void shareTransfer(PluginCall call){call.reject("Update Notebooks to use protected export");}
    @PluginMethod public void prepareTransferExport(PluginCall call){
        String scope=call.getString("scope");long epoch=exportEpoch.get();
        if(!validExportScope(scope)){call.reject("Invalid export scope");return;}
        executor.execute(()->{File folder=null;try{
            File source=completeTransfer(call.getString("token"));ExportSpec spec=exportSpec(call,source);
            for(Map.Entry<String,PreparedExport> entry:preparedExports.entrySet())if(android.os.SystemClock.elapsedRealtime()>entry.getValue().expires&&preparedExports.remove(entry.getKey(),entry.getValue()))entry.getValue().discard();
            if(preparedExports.size()>=2)throw new IOException("Export already pending");
            File shared=new File(getContext().getCacheDir(),"exports");if(!shared.exists()&&!shared.mkdirs())throw new IOException();
            File[] old=shared.listFiles();if(old!=null)for(File dir:old)if(System.currentTimeMillis()-dir.lastModified()>86400000L){File[] children=dir.listFiles();if(children!=null)for(File child:children)child.delete();dir.delete();}
            folder=new File(shared,UUID.randomUUID().toString());if(!folder.mkdir())throw new IOException();
            File file=new File(folder,spec.name);try(InputStream in=new FileInputStream(source);OutputStream out=new FileOutputStream(file)){copyBounded(in,out,MAX_TRANSFER);}
            String token=UUID.randomUUID().toString();PreparedExport prepared=new PreparedExport(folder,file,spec,scope,epoch);
            preparedExports.put(token,prepared);
            if(epoch!=exportEpoch.get()){if(preparedExports.remove(token,prepared))prepared.discard();throw new IOException("Export expired");}
            handler.postDelayed(()->{if(preparedExports.remove(token,prepared))prepared.discard();},60000L);
            call.resolve(new JSObject().put("token",token));
        }catch(Exception e){if(folder!=null){File[] children=folder.listFiles();if(children!=null)for(File child:children)child.delete();folder.delete();}call.reject("Could not prepare export");}});
    }
    @PluginMethod public void discardTransferExport(PluginCall call){
        String token=call.getString("token"),scope=call.getString("scope");PreparedExport entry=token==null?null:preparedExports.get(token);
        if(entry!=null&&entry.scope.equals(scope)&&preparedExports.remove(token,entry))entry.discard();
        call.resolve();
    }
    @PluginMethod public void presentTransferExport(PluginCall call){
        String token=call.getString("token"),scope=call.getString("scope"),mode=call.getString("mode");
        if(token==null||!validExportScope(scope)||!("share".equals(mode)||"save".equals(mode))){call.reject("Invalid export action");return;}
        getActivity().runOnUiThread(()->{
            PreparedExport entry=preparedExports.get(token);
            if(entry==null||!entry.scope.equals(scope)||!preparedExports.remove(token,entry)){call.reject("Export expired");return;}
            try{
                if(entry.epoch!=exportEpoch.get()||android.os.SystemClock.elapsedRealtime()>entry.expires)throw new IOException("Export expired");
                if("save".equals(mode)){
                    if(pendingExportSave!=null)throw new IOException("Save picker already open");
                    pendingExportSave=entry;
                    Intent picker=new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(entry.spec.mime).putExtra(Intent.EXTRA_TITLE,entry.spec.name);
                    startActivityForResult(call,picker,"exportSelected");
                }else{
                    Uri uri=androidx.core.content.FileProvider.getUriForFile(getContext(),getContext().getPackageName()+".fileprovider",entry.file);
                    Intent send=new Intent(Intent.ACTION_SEND).setType(entry.spec.mime).putExtra(Intent.EXTRA_STREAM,uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    // The name shown above the apps, and the subject when one of them is email.
                    String title=entry.spec.name.replaceFirst("\\.[A-Za-z]{2,5}$","");send.putExtra(Intent.EXTRA_TITLE,entry.spec.name).putExtra(Intent.EXTRA_SUBJECT,title);
                    send.setClipData(android.content.ClipData.newRawUri(entry.spec.name,uri));
                    getActivity().startActivity(Intent.createChooser(send,"Share file"));call.resolve(new JSObject().put("presented",true));
                }
            }catch(Exception e){if(pendingExportSave==entry)pendingExportSave=null;entry.discard();call.reject("Export picker unavailable");}
        });
    }
    @ActivityCallback private void exportSelected(PluginCall call,ActivityResult result){
        PreparedExport entry=pendingExportSave;pendingExportSave=null;
        if(entry==null){if(call!=null)call.reject("Export expired");return;}
        if(call==null){entry.discard();return;}
        if(result.getResultCode()!=Activity.RESULT_OK||result.getData()==null||result.getData().getData()==null){entry.discard();call.resolve(new JSObject().put("cancelled",true));return;}
        Uri destination=result.getData().getData();
        executor.execute(()->{try{
            if(!"content".equals(destination.getScheme()))throw new IOException("Invalid destination");
            try(InputStream in=new FileInputStream(entry.file);OutputStream out=getContext().getContentResolver().openOutputStream(destination,"wt")){if(out==null)throw new IOException();copyBounded(in,out,MAX_TRANSFER);}
            call.resolve(new JSObject().put("saved",true));
        }catch(Exception e){call.reject("Could not save exported file");}finally{entry.discard();}});
    }
    private byte[] readBounded(InputStream stream,int limit)throws IOException{
        if(stream==null)throw new IOException();ByteArrayOutputStream bytes=new ByteArrayOutputStream();byte[] buffer=new byte[32768];int n;
        while((n=stream.read(buffer))!=-1){if(bytes.size()+n>limit)throw new IOException("File too large");bytes.write(buffer,0,n);}
        return bytes.toByteArray();
    }
    private URL publicUrl(String raw)throws Exception{
        URL u=new URL(raw);
        if(!u.getProtocol().equals("https")||u.getUserInfo()!=null||u.getHost().isEmpty()||u.getHost().toLowerCase(Locale.ROOT).endsWith(".local"))throw new IOException("Invalid public URL");
        if(u.getPort()!=-1&&u.getPort()!=443)throw new IOException("Invalid port");
        return u;
    }
    private List<InetAddress> publicAddresses(String host)throws UnknownHostException{
        if(host.equalsIgnoreCase("localhost")||host.toLowerCase(Locale.ROOT).endsWith(".local"))throw new UnknownHostException("Local address");
        InetAddress[] addresses=InetAddress.getAllByName(host);
        if(addresses.length==0)throw new UnknownHostException();
        for(InetAddress ip:addresses){
            byte[] a=ip.getAddress();int first=a[0]&255, second=a[1]&255;
            if(ip.isAnyLocalAddress()||ip.isLoopbackAddress()||ip.isLinkLocalAddress()||ip.isSiteLocalAddress()||ip.isMulticastAddress() || (a.length==4&&(first==0||first>=224||(first==100&&second>=64&&second<=127)||(first==192&&second==0)||(first==198&&(second==18||second==19)))) || (a.length==16&&(first==0||(first&0xfe)==0xfc)))throw new UnknownHostException("Non-public address");
        }
        return Arrays.asList(addresses);
    }
    @PluginMethod public void downloadPdf(PluginCall call){executor.execute(()->{
        String transferToken=null;
        try{
            URL url=publicUrl(call.getString("url"));int max=Math.min(MAX_TRANSFER,Math.max(1024,call.getInt("maxBytes",MAX_TRANSFER)));
            boolean allowHtml=Boolean.TRUE.equals(call.getBoolean("allowHtml",false));
            int maxHtml=Math.min(4*1024*1024,Math.max(1024,call.getInt("maxHtmlBytes",4*1024*1024)));
            long deadline=System.nanoTime()+java.util.concurrent.TimeUnit.SECONDS.toNanos(300);
            okhttp3.OkHttpClient client=new okhttp3.OkHttpClient.Builder()
                .proxy(Proxy.NO_PROXY).dns(this::publicAddresses).cookieJar(okhttp3.CookieJar.NO_COOKIES)
                .followRedirects(false).followSslRedirects(false)
                .connectTimeout(15,java.util.concurrent.TimeUnit.SECONDS)
                .readTimeout(30,java.util.concurrent.TimeUnit.SECONDS)
                .callTimeout(5,java.util.concurrent.TimeUnit.MINUTES).build();
            for(int i=0;i<=5;i++){
                // OkHttp may handle numerical IP literals without DNS lookup; explicitly validate every URL host as well.
                publicAddresses(url.getHost().replace("[","").replace("]",""));
                okhttp3.Request request=new okhttp3.Request.Builder().url(url).header("Accept",allowHtml?"application/pdf, text/html, application/xhtml+xml":"application/pdf").build();
                long remaining=deadline-System.nanoTime();if(remaining<=0)throw new IOException("Transfer timeout");
                okhttp3.Call transferCall=client.newCall(request);transferCall.timeout().timeout(remaining,java.util.concurrent.TimeUnit.NANOSECONDS);
                try(okhttp3.Response response=transferCall.execute()){
                    int status=response.code();
                    if(status>=300&&status<400){String dest=response.header("Location");if(i==5||dest==null)throw new IOException("Redirect limit");url=publicUrl(new URL(url,dest).toString());continue;}
                    okhttp3.ResponseBody body=response.body();
                    String mime=response.header("Content-Type","");String base=mime.split(";",2)[0].trim().toLowerCase(Locale.ROOT);
                    boolean html=allowHtml&&(base.equals("text/html")||base.equals("application/xhtml+xml"));int limit=html?maxHtml:max;
                    if(status!=200||body==null||body.contentLength()>limit)throw new IOException("Bad response");
                    transferToken=newTransfer();File file=transfer(transferToken);long size;
                    try(InputStream stream=body.byteStream();OutputStream out=new FileOutputStream(file)){size=copyBounded(stream,out,limit);}
                    boolean pdf=isPdf(file);if(!pdf&&!html)throw new IOException("Not a PDF or supported HTML");
                    String name=url.getPath();name=name.substring(name.lastIndexOf('/')+1).replaceAll("[^a-zA-Z0-9._-]","_");if(name.isEmpty())name="document.pdf";if(!name.toLowerCase(Locale.ROOT).endsWith(".pdf"))name+=".pdf";if(name.length()>100)name="document.pdf";
                    expectedSizes.put(transferToken,size);JSObject result=transferResult(transferToken,name,size);if(!pdf)result.put("mimeType",mime.length()<=512?mime:base);String disposition=response.header("Content-Disposition");if(disposition!=null&&disposition.length()<=4096)result.put("contentDisposition",disposition);call.resolve(result);transferToken=null;return;
                }
            }
            call.reject("PDF download failed");
        }catch(Exception e){call.reject("PDF download failed. Use a direct public HTTPS link, up to 200 MiB.");}
        finally{if(transferToken!=null)try{transfer(transferToken).delete();}catch(Exception ignored){}}
    });}
}
