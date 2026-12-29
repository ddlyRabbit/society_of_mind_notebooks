package co.societyofmind.notebooks;
import static org.junit.Assert.*;
import org.junit.Test;
public class SpeechProcessorTest {
    private static final String NEW="processor\t: 0\nFeatures\t: fp asimd evtstrm aes crc32 atomics fphp asimdhp cpuid asimdrdm asimddp\n",OLD="processor\t: 1\nFeatures\t: fp asimd evtstrm aes crc32\n";
    @Test public void fasterKernelsNeedEveryCore(){
        assertTrue(AndroidSpeechNative.fastProcessor(NEW+NEW));
        assertFalse(AndroidSpeechNative.fastProcessor(NEW+OLD));
        assertFalse(AndroidSpeechNative.fastProcessor(OLD));
        assertFalse(AndroidSpeechNative.fastProcessor(""));
        assertTrue(AndroidSpeechNative.fastProcessor("flags\t\t: fpu sse4_2 avx f16c bmi1 avx2 bmi2 fma\n"));
        assertFalse(AndroidSpeechNative.fastProcessor("flags\t\t: fpu sse4_2 avx f16c\n"));
    }
    @Test public void theGraphicsChipIsUsedOnlyForTheSameWordsFaster(){
        String heard=AndroidSpeechNative.plain(" The meeting, tomorrow!")+"|"+AndroidSpeechNative.plain("Ask not…");
        assertEquals("the meeting tomorrow|ask not",heard);
        assertTrue(AndroidSpeechNative.useGpu(heard,heard,5000,1200));
        assertFalse(AndroidSpeechNative.useGpu(heard,heard,5000,4500));
        assertFalse(AndroidSpeechNative.useGpu(heard,"the meeting to|ask not",5000,1200));
        assertFalse(AndroidSpeechNative.useGpu(heard,"",5000,0));
        assertFalse(AndroidSpeechNative.useGpu("","",5000,1200));
    }
    @Test public void onlyTheQuickCoresTranscribe(){
        long s=1785600,m=2496000,q=2995200;
        assertEquals("Galaxy Tab S8 Ultra",4,AndroidSpeechNative.threadsFor(8,new long[]{s,s,s,s,m,m,m,q}));
        assertEquals("two are left for drawing",6,AndroidSpeechNative.threadsFor(8,new long[]{q,q,q,q,q,q,q,q}));
        assertEquals("speeds unknown",6,AndroidSpeechNative.threadsFor(8,new long[0]));
        assertEquals(1,AndroidSpeechNative.threadsFor(2,new long[]{q,q}));
    }
    @Test public void qualcommChipsNeverGetVulkan(){
        assertEquals("opencl",AndroidSpeechNative.engineFor(36,"QTI","qcom"));
        assertEquals("opencl",AndroidSpeechNative.engineFor(30,"","qcom"));
        assertEquals("vulkan",AndroidSpeechNative.engineFor(34,"Google","tensor"));
        assertEquals("vulkan",AndroidSpeechNative.engineFor(34,null,null));
        assertEquals("",AndroidSpeechNative.engineFor(28,"QTI","qcom"));
    }
    @Test public void lostConnectionIsSaidPlainly(){
        assertTrue(AndroidSpeechNative.problem("speech-download-connect","speech-download-connect:dns").startsWith("The download stopped. Check the connection"));
        assertTrue(AndroidSpeechNative.problem("speech-download-hash","speech-download-hash:mismatch").contains("(speech-download-hash:mismatch)"));
        assertTrue(AndroidSpeechNative.problem("operation","operation:native").contains("Your recording is retained"));
    }
}
