package co.societyofmind.notebooks;

import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import java.io.File;
import java.io.IOException;

/** The two file steps the model code needs, on every Android version the app supports.
 *  java.nio.file only exists from Android 8, and the app runs from Android 7. */
final class NativeFiles {
    private NativeFiles() {}

    static boolean isSymbolicLink(File file) {
        try { return OsConstants.S_ISLNK(Os.lstat(file.getPath()).st_mode); }
        catch (ErrnoException missing) { return false; }
    }

    /** Puts a finished file in place in one step, replacing an older one. */
    static void replace(File from, File to) throws IOException {
        try { Os.rename(from.getPath(), to.getPath()); }
        catch (ErrnoException e) { throw new IOException("Could not put the file in place", e); }
    }
}
