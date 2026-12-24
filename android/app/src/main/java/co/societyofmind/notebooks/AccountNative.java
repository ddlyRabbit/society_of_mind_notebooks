package co.societyofmind.notebooks;

import android.content.Intent;
import android.net.Uri;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import com.getcapacitor.*;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.security.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import java.nio.charset.StandardCharsets;
import java.util.List;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import org.json.JSONObject;
import okhttp3.*;

@CapacitorPlugin(name="AccountNative")
public final class AccountNative extends Plugin {
    private static final String API="https://api.societyofmind.co", ALIAS="som-account-session-v1";
    private final ExecutorService queue=Executors.newSingleThreadExecutor();
    private final OkHttpClient http=new OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
      .callTimeout(30,java.util.concurrent.TimeUnit.SECONDS).build();
    private volatile Pending pending;
    private record Pending(String nonce,String verifier,String provider,long created,PluginCall call){}
    private static final MediaType JSON=MediaType.get("application/json");
    private static String b64(byte[] bytes){return Base64.encodeToString(bytes,Base64.URL_SAFE|Base64.NO_PADDING|Base64.NO_WRAP);}
    private static String random(){byte[] bytes=new byte[32];new SecureRandom().nextBytes(bytes);return b64(bytes);}
    private static boolean proof(String s,int n){return s!=null&&s.matches("[A-Za-z0-9_-]{"+n+"}");}
    private javax.crypto.SecretKey key() throws Exception {
        KeyStore ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null);
        if(!ks.containsAlias(ALIAS)){KeyGenerator gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");
           gen.init(new KeyGenParameterSpec.Builder(ALIAS,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT)
             .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setKeySize(256).build());gen.generateKey();}
        return (javax.crypto.SecretKey)ks.getKey(ALIAS,null);
    }
    private android.content.SharedPreferences prefs(){return getContext().getSharedPreferences("som-account-private",0);}
    private void save(String token)throws Exception{if(!proof(token,43))throw new Exception();Cipher c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,key());
       prefs().edit().putString("session",b64(c.getIV())+"."+b64(c.doFinal(token.getBytes(StandardCharsets.UTF_8)))).commit();}
    private String token()throws Exception{String raw=prefs().getString("session",null);if(raw==null)return null;String[] a=raw.split("\\.");if(a.length!=2)throw new Exception();Cipher c=Cipher.getInstance("AES/GCM/NoPadding");
       c.init(Cipher.DECRYPT_MODE,key(),new GCMParameterSpec(128,Base64.decode(a[0],Base64.URL_SAFE)));String t=new String(c.doFinal(Base64.decode(a[1],Base64.URL_SAFE)),StandardCharsets.UTF_8);if(!proof(t,43))throw new Exception();return t;}
    private void clear(){prefs().edit().remove("session").commit();}
    private JSONObject request(String path,String method,JSONObject data,String bearer)throws Exception{
      Request.Builder b=new Request.Builder().url(API+path).header("Accept","application/json");
      if(bearer!=null)b.header("Authorization","Bearer "+bearer);
      b.method(method,method.equals("POST")?RequestBody.create(data==null?"{}":data.toString(),JSON):null);
      try(Response r=http.newCall(b.build()).execute()){
       if(!r.isSuccessful()){if(r.code()==401&&bearer!=null)clear();throw new Exception("Account request failed ("+r.code()+").");}
       ResponseBody body=r.body();if(body==null)throw new Exception();okio.Buffer buf=new okio.Buffer();long n;while((n=body.source().read(buf,8192))!=-1){if(buf.size()>262144)throw new Exception();}byte[] bytes=buf.readByteArray();
       if(bytes.length>262144)throw new Exception();return new JSONObject(new String(bytes,StandardCharsets.UTF_8));
      }
    }
    private static JSObject metadata(JSONObject response)throws Exception{
      JSONObject user=response.optJSONObject("user");if(user==null||!user.optString("canonicalId").matches("[0-9a-fA-F-]{36}"))throw new Exception();
      JSObject out=new JSObject();out.put("canonicalId",user.getString("canonicalId"));out.put("user",user);return out;
    }
    @PluginMethod public void signIn(PluginCall call){queue.execute(()->{
      try{String provider=call.getString("provider","google");if(!provider.equals("google")&&!provider.equals("apple"))throw new Exception();
       if(pending!=null){pending.call.reject("Sign-in replaced.");pending=null;}
       boolean link=Boolean.TRUE.equals(call.getBoolean("link",false));String linkCode="";
       if(link){String t=token();if(t==null)throw new Exception();String c=request("/account/link/"+provider,"POST",new JSONObject().put("confirm",provider.equals("apple")?"LINK APPLE":"LINK GOOGLE"),t).getString("code");if(!proof(c,43))throw new Exception();linkCode="&link="+c;}
       String nonce=random(),verifier=random(),challenge=b64(MessageDigest.getInstance("SHA-256").digest(verifier.getBytes(StandardCharsets.UTF_8)));
       pending=new Pending(nonce,verifier,provider,System.currentTimeMillis(),call);
       Uri uri=Uri.parse(API+(provider.equals("apple")?"/notebooks-apple-login":"/notebooks-android-login")+"?state="+nonce+"&challenge="+challenge+linkCode);
       getActivity().runOnUiThread(()->{try{getActivity().startActivity(new Intent(Intent.ACTION_VIEW,uri));}catch(Exception e){pending=null;call.reject("Browser unavailable.");}});
      }catch(Exception e){call.reject("Could not start secure account sign-in.");}
    });}
    @Override protected void handleOnNewIntent(Intent intent){
      Uri uri=intent.getData();if(uri==null||!"co.societyofmind.notebooks".equals(uri.getScheme())||!"account".equals(uri.getHost())||uri.getQuery()!=null||uri.getFragment()!=null||uri.getPort()!=-1||uri.getEncodedPath()==null||uri.getEncodedPath().contains("%"))return;
      queue.execute(()->{Pending p=pending;List<String> parts=uri.getPathSegments();if(p==null||parts.size()!=2||!p.nonce.equals(parts.get(0)))return;
       pending=null;if(System.currentTimeMillis()-p.created>900000||!proof(parts.get(1),32)){p.call.reject("Sign-in expired or cancelled.");return;}
       try{JSONObject result=request(p.provider.equals("apple")?"/notebooks-apple-session":"/notebooks-android-session","POST",new JSONObject().put("code",parts.get(1)).put("nonce",p.nonce).put("verifier",p.verifier),null);JSObject meta=metadata(result);save(result.getString("token"));p.call.resolve(meta);}catch(Exception e){p.call.reject("Account sign-in failed.");}
      });
    }
    @PluginMethod public void getSession(PluginCall call){queue.execute(()->{try{String t=token();if(t==null){call.resolve();return;}call.resolve(metadata(request("/account/me","GET",null,t)));}catch(Exception e){try{if(token()==null){call.resolve();return;}}catch(Exception ignored){}call.reject("Account status unavailable.");}});}
    @PluginMethod public void requestMembership(PluginCall call){queue.execute(()->{try{String path=call.getString("path",""),method=call.getString("method","GET"),t=token();JSONObject body=call.getObject("body");
      if(t==null||!path.matches("/membership/v1/(status|begin|pending|cancel|verify)")||!method.matches("GET|POST")||(body!=null&&body.toString().length()>65536))throw new Exception();
      call.resolve(new JSObject(request(path,method,body,t).toString()));}catch(Exception e){call.reject("Membership request failed.");}});}
    @PluginMethod public void signOut(PluginCall call){queue.execute(()->{try{String t=token();if(t!=null)request("/logout","POST",null,t);}catch(Exception ignored){}finally{clear();pending=null;call.resolve();}});}
    @PluginMethod public void deleteAccount(PluginCall call){queue.execute(()->{try{String t=token();if(t==null||!"DELETE MY ACCOUNT".equals(call.getString("confirm")))throw new Exception();JSONObject r=request("/account/delete","POST",new JSONObject().put("confirm","DELETE MY ACCOUNT"),t);clear();call.resolve(new JSObject(r.toString()));}catch(Exception e){call.reject("Deletion request failed. Your account was not confirmed deleted.");}});}
}
