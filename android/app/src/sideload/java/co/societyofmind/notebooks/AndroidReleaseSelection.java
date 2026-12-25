package co.societyofmind.notebooks;

import java.io.IOException;
import java.math.BigInteger;

/** Pure release-channel ordering; only metadata from the pinned GitHub API. */
final class AndroidReleaseSelection {
    private static final String PREFIX = "notebooks-android-";
    private String selected;
    private static BigInteger[] version(String tag) {
        String[] parts = tag.substring(PREFIX.length()).split("\\.");
        return new BigInteger[]{new BigInteger(parts[0]), new BigInteger(parts[1]), new BigInteger(parts[2])};
    }
    boolean consider(String tag, boolean draft, boolean prerelease) throws IOException {
        if (draft || prerelease || !tag.startsWith(PREFIX)) return false;
        if (tag.length() > 80 || !tag.matches("notebooks-android-[0-9]+\\.[0-9]+\\.[0-9]+"))
            throw new IOException("Invalid stable Android release tag");
        if (selected == null) { selected = tag; return true; }
        BigInteger[] candidate = version(tag), current = version(selected);
        for (int i=0; i<3; i++) {
            int compare = candidate[i].compareTo(current[i]);
            if (compare < 0) return false;
            if (compare > 0) { selected = tag; return true; }
        }
        // Ambiguous equivalent versions (or duplicate metadata) cannot silently
        // downgrade or choose an arbitrary asset.
        throw new IOException("Duplicate stable Android release version");
    }
    String selected() { return selected; }
}
