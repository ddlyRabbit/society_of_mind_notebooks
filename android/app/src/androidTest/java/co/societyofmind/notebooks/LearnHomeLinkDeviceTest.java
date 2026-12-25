package co.societyofmind.notebooks;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import java.util.ArrayList;
import org.junit.Test;
import static org.junit.Assert.*;

/** Verifies actual Android Intent construction and deterministic fallback, no external app launch. */
public final class LearnHomeLinkDeviceTest {
    @Test public void installedFirstPartyLauncherIsExactAndContainsNoSecrets() {
        ArrayList<Intent> intents = new ArrayList<>();
        assertTrue(LearnHomeLink.open(intents::add));
        assertEquals(1, intents.size());
        Intent x = intents.get(0);
        assertEquals(Intent.ACTION_MAIN,x.getAction());
        assertEquals("co.societyofmind.learn.preview",x.getComponent().getPackageName());
        assertEquals("co.societyofmind.learn.MainActivity",x.getComponent().getClassName());
        assertTrue(x.hasCategory(Intent.CATEGORY_LAUNCHER));
        assertNull(x.getData());
        assertNull(x.getExtras());
    }
    @Test public void absentAppFallsBackToCanonicalHttpsOnly() {
        ArrayList<Intent> intents = new ArrayList<>();
        assertFalse(LearnHomeLink.open(x->{intents.add(x);if(intents.size()==1)throw new ActivityNotFoundException();}));
        assertEquals(2,intents.size());
        Intent x = intents.get(1);
        assertEquals(Intent.ACTION_VIEW,x.getAction());
        assertEquals("https://learn.societyofmind.co/",x.getDataString());
        assertTrue(x.hasCategory(Intent.CATEGORY_BROWSABLE));
        assertNull(x.getExtras());
        assertNull(x.getComponent());
    }
}
