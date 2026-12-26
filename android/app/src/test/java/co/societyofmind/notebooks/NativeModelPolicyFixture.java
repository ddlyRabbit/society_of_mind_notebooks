package co.societyofmind.notebooks;

import java.io.IOException;
import java.net.ConnectException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import javax.net.ssl.SSLHandshakeException;

/** Pure Java deterministic fixture for exact CDN host and safe error reasons. */
public final class NativeModelPolicyFixture {
    private static final String SECRET="https://example.invalid/private?sig=not-for-logs";
    private static void check(boolean b,String label){if(!b)throw new AssertionError(label);}
    private static void code(String stage,Throwable e,String expected){String actual=NativeModelPolicy.diagnostic(stage,e);check(actual.equals(expected),"safe diagnostic mismatch: "+expected);check(!actual.contains("sig=")&&!actual.contains("example.invalid"),"raw exception text escaped");}
    public static void verifyAll(){
        for(String h:new String[]{"huggingface.co","cdn-lfs.huggingface.co","cdn-lfs-us-1.hf.co","cdn-lfs-eu-1.hf.co","cas-bridge.xethub.hf.co","us.aws.cdn.hf.co"})check(NativeModelPolicy.allowedHost(h),"verified host refused: "+h);
        for(String h:new String[]{null,"","hf.co","aws.cdn.hf.co","eu.aws.cdn.hf.co","evil.hf.co","us.aws.cdn.hf.co.evil.invalid","evil.us.aws.cdn.hf.co","https://us.aws.cdn.hf.co","us.aws.cdn.hf.co:443","us.aws.cdn.hf.co@evil.invalid"})check(!NativeModelPolicy.allowedHost(h),"unexpected broad host accepted");
        code("speech-download-redirect",NativeModelPolicy.failure("redirect-denied"),"speech-download-redirect:redirect-denied");
        code("vad-download-response",NativeModelPolicy.failure("http-403"),"vad-download-response:http-403");
        code("gemma-download-response",NativeModelPolicy.failure("response-length"),"gemma-download-response:response-length");
        code("gemma-download-integrity",NativeModelPolicy.failure("digest"),"gemma-download-integrity:digest");
        code("fixture-language-probe",NativeModelPolicy.failure("memory"),"fixture-language-probe:memory");
        code("speech-download-connect",new IOException(SECRET,new UnknownHostException(SECRET)),"speech-download-connect:dns");
        code("speech-download-connect",new SSLHandshakeException(SECRET),"speech-download-connect:tls");
        code("gemma-download-connect",new ConnectException(SECRET),"gemma-download-connect:connect");
        code("gemma-download-body",new SocketTimeoutException(SECRET),"gemma-download-body:timeout");
        code("fixture-voice",new UnsatisfiedLinkError(SECRET),"fixture-voice:native-linkage");
        code(SECRET,new IOException(SECRET),"operation:io");
        code("token-like-untrusted-id",NativeModelPolicy.failure(SECRET),"operation:validation");
        code("fixture-grounded-selection",new IllegalArgumentException(SECRET),"fixture-grounded-selection:validation");
    }
    public static void main(String[] ignored){verifyAll();System.out.println("PASS native exact HF CDN allowlist and redacted stage diagnostic fixture");}
}
