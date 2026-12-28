package co.societyofmind.notebooks;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;
import org.junit.Test;

public class GemmaNativeTest {
    private static final String[] ARM={"arm64-v8a"},OLD={};
    @Test public void onlyPhonesThatCanRunTheModelAreLetIn(){
        // A 12 GB phone reports a little over 11 GB, an 8 GB phone about 7.5.
        assertNull(GemmaNative.unsupported(34,ARM,false,11_400_000_000L,false));
        assertEquals("memory",GemmaNative.unsupported(34,ARM,false,7_600_000_000L,false));
        assertEquals("memory",GemmaNative.unsupported(34,ARM,false,7_600_000_000L,true));assertNull(GemmaNative.unsupported(34,ARM,false,9_300_000_000L,true));
        assertEquals("memory",GemmaNative.unsupported(34,ARM,true,11_400_000_000L,false));
        assertEquals("version",GemmaNative.unsupported(25,ARM,false,11_400_000_000L,false));
        assertEquals("processor",GemmaNative.unsupported(34,OLD,false,11_400_000_000L,false));
    }
    @Test public void theModelStaysInMemoryOnlyWhileItWorks(){
        assertTrue(GemmaNative.rested(0,5_000_000_000L));assertFalse(GemmaNative.rested(1,60_000_000_000L));assertFalse(GemmaNative.rested(0,1_000_000_000L));
    }
    @Test public void messagesSayWhatToDo(){
        assertTrue(GemmaNative.message("operation:memory").contains("Close a few apps"));
        assertTrue(GemmaNative.message("operation:missing").contains("Download Gemma 4"));
        assertTrue(GemmaNative.message("gemma-download-storage:storage").contains("4.5 GB"));
        assertTrue(GemmaNative.message("gemma-download-body:io").contains("continues where it stopped"));
        assertTrue(GemmaNative.message("fixture-grounded-selection:fixture").contains("fixture"));
    }
}
