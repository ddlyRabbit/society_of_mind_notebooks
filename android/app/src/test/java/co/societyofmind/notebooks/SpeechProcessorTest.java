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
        String eight="police superintendent chandras shankar solensky said the accused appeared in court with covered faces";
        assertTrue(AndroidSpeechNative.heard(AndroidSpeechNative.plain(" The meeting starts tomorrow."),eight));
        assertFalse(AndroidSpeechNative.heard("the meeting starts",eight));
        assertFalse(AndroidSpeechNative.heard("the meeting starts tomorrow","police superintendent said the accused"));
        assertFalse(AndroidSpeechNative.heard("",""));
        assertTrue("clearly quick, the processor is not even asked",AndroidSpeechNative.useGpu(0,5000));
        assertTrue(AndroidSpeechNative.useGpu(50000,12000));
        assertFalse(AndroidSpeechNative.useGpu(13000,12000));
        assertFalse(AndroidSpeechNative.useGpu(0,12000));
        assertFalse(AndroidSpeechNative.useGpu(50000,0));
    }
    @Test public void aDeviceThatRestartedMeanwhileIsLeftAlone(){
        long at=1_700_000_000_000L,minute=60_000;
        assertTrue(AndroidSpeechNative.restarted(41,42,at,at+minute));
        assertFalse("the app was only closed",AndroidSpeechNative.restarted(42,42,at,at-90*minute));
        assertFalse("closed, and the device restarted in the evening",AndroidSpeechNative.restarted(41,42,at,at+300*minute));
        assertFalse(AndroidSpeechNative.restarted(-1,42,at,at+minute));
        assertFalse("people restart a device too",AndroidSpeechNative.leave(0));
        assertTrue(AndroidSpeechNative.leave(1));
    }
    @Test public void onlyTheQuickCoresTranscribe(){
        long s=1785600,m=2496000,q=2995200;
        assertEquals("Galaxy Tab S8 Ultra",4,AndroidSpeechNative.threadsFor(8,new long[]{s,s,s,s,m,m,m,q}));
        assertEquals("two are left for drawing",6,AndroidSpeechNative.threadsFor(8,new long[]{q,q,q,q,q,q,q,q}));
        assertEquals("speeds unknown",6,AndroidSpeechNative.threadsFor(8,new long[0]));
        assertEquals(1,AndroidSpeechNative.threadsFor(2,new long[]{q,q}));
    }
    @Test public void olderAndroidsUseTheProcessor(){
        assertEquals("litert",AndroidSpeechNative.engineFor(36));
        assertEquals("litert",AndroidSpeechNative.engineFor(29));
        assertEquals("",AndroidSpeechNative.engineFor(28));
    }
    @Test public void lostConnectionIsSaidPlainly(){
        assertTrue(AndroidSpeechNative.problem("speech-download-connect","speech-download-connect:dns").startsWith("The download stopped. Check the connection"));
        assertTrue(AndroidSpeechNative.problem("speech-download-hash","speech-download-hash:mismatch").contains("(speech-download-hash:mismatch)"));
        assertTrue(AndroidSpeechNative.problem("operation","operation:native").contains("Your recording is retained"));
    }
}
