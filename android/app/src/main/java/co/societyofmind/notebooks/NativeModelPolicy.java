package co.societyofmind.notebooks;

import java.io.IOException;
import java.io.InterruptedIOException;
import java.net.ConnectException;
import java.net.NoRouteToHostException;
import java.net.SocketTimeoutException;
import java.net.UnknownHostException;
import javax.net.ssl.SSLException;

/** Exact public model CDN host policy and deliberately non-sensitive diagnostic
 * codes. Never log exception messages, stack traces, signed URLs, headers,
 * account data, local filenames, recordings or inference input/output. */
final class NativeModelPolicy {
    private NativeModelPolicy() {}
    static boolean allowedHost(String host) {
        return "huggingface.co".equals(host)||"cdn-lfs.huggingface.co".equals(host)||
            "cdn-lfs-us-1.hf.co".equals(host)||"cdn-lfs-eu-1.hf.co".equals(host)||
            "cas-bridge.xethub.hf.co".equals(host)||"us.aws.cdn.hf.co".equals(host);
    }
    static final class Failure extends IllegalStateException {
        final String reason;
        Failure(String reason){super("Local model operation failed");this.reason=reason;}
    }
    static Failure failure(String reason){return new Failure(reason);}
    private static boolean approvedReason(String r){
        return r!=null&&(r.matches("http-[1-5][0-9]{2}")||r.equals("redirect-denied")||r.equals("missing-body")||r.equals("response-length")||
            r.equals("oversize")||r.equals("digest")||r.equals("storage")||r.equals("fixture")||r.equals("memory")||r.equals("missing"));
    }
    static String diagnostic(String stage, Throwable error){
        String safeStage=stage!=null&&stage.matches("(?:operation|install-(?:status|storage|integrity)|fixture-(?:integrity|silence|voice|language-probe|grounded-selection|receipt)|(?:speech|vad|gemma)-download-(?:storage|redirect|connect|response|body|integrity|commit))")?stage:"operation";
        Throwable e=error;String reason=null;
        for(int i=0;e!=null&&i<6;i++,e=e.getCause()){
            if(e instanceof Failure && approvedReason(((Failure)e).reason)){reason=((Failure)e).reason;break;}
            if(e instanceof UnknownHostException){reason="dns";break;}
            if(e instanceof SSLException){reason="tls";break;}
            if(e instanceof SocketTimeoutException){reason="timeout";break;}
            if(e instanceof ConnectException){reason="connect";break;}
            if(e instanceof NoRouteToHostException){reason="route";break;}
            if(e instanceof InterruptedIOException){reason="interrupted";break;}
            if(e instanceof LinkageError){reason="native-linkage";break;}
            if(e instanceof IOException && reason==null)reason="io";
        }
        return safeStage+":"+(reason==null?"validation":reason);
    }
}
