package co.societyofmind.notebooks;
import java.nio.charset.StandardCharsets;

/** Narrow JNI ABI; no Android lifecycle or filesystem policy in this layer. */
final class QwenNativeEngine implements AutoCloseable {
    static final boolean COMPILED;
    static {boolean ok=false;try{System.loadLibrary("som_native_qwen");ok=true;}catch(LinkageError ignored){}COMPILED=ok;}
    private static native long nativeCreate();
    private static native void nativeCancel(long id);
    private static native void nativeClose(long id);
    private static native String nativeSelect(long id,byte[] path,byte[] prompt,byte[] grammar);
    private static native void nativeRelease();
    private final long id;
    QwenNativeEngine(){if(!COMPILED)throw new IllegalStateException("Qwen runtime unavailable");id=nativeCreate();if(id==0)throw new IllegalStateException("Qwen runtime busy");}
    String select(String path,String prompt,String grammar){String result=nativeSelect(id,path.getBytes(StandardCharsets.UTF_8),prompt.getBytes(StandardCharsets.UTF_8),grammar.getBytes(StandardCharsets.UTF_8));if(result==null)throw new IllegalStateException("Local Qwen unavailable or cancelled");return result;}
    void cancel(){nativeCancel(id);}
    @Override public void close(){nativeClose(id);}
    static void release(){if(COMPILED)nativeRelease();}
}
