package co.societyofmind.notebooks;
import static org.junit.Assert.*;
import java.io.File;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;
public class ScanFileTest {
    @Rule public TemporaryFolder disk=new TemporaryFolder();
    @Test public void aScanIsReadOnlyFromTheAppsOwnFolders()throws Exception{
        File cache=disk.newFolder("cache"),files=disk.newFolder("files"),beside=disk.newFolder("cache-of-another"),scan=new File(new File(cache,"scanner"),"scan.pdf");
        assertTrue(scan.getParentFile().mkdir()&&scan.createNewFile());File other=new File(beside,"scan.pdf");assertTrue(other.createNewFile());
        assertEquals(scan.getCanonicalFile(),WorkspaceDeviceTools.ownFile(scan.getPath(),files,null,cache));
        assertNull(WorkspaceDeviceTools.ownFile(other.getPath(),files,cache));
        assertNull(WorkspaceDeviceTools.ownFile(cache.getPath()+"/../cache-of-another/scan.pdf",cache));
        assertNull(WorkspaceDeviceTools.ownFile(cache.getPath(),cache));
        assertNull(WorkspaceDeviceTools.ownFile(new File(cache,"gone.pdf").getPath(),cache));
        assertNull(WorkspaceDeviceTools.ownFile(null,cache));
    }
}
