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
    @Test public void lostConnectionIsSaidPlainly(){
        assertTrue(AndroidSpeechNative.problem("speech-download-connect","speech-download-connect:dns").startsWith("The download stopped. Check the connection"));
        assertTrue(AndroidSpeechNative.problem("speech-download-hash","speech-download-hash:mismatch").contains("(speech-download-hash:mismatch)"));
        assertTrue(AndroidSpeechNative.problem("operation","operation:native").contains("Your recording is retained"));
    }
}
