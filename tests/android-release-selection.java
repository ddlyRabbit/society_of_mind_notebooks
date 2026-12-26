package co.societyofmind.notebooks;

class AndroidReleaseSelectionFixture {
    static void check(boolean value) { if (!value) throw new AssertionError(); }
    public static void main(String[] args) throws Exception {
        AndroidReleaseSelection s = new AndroidReleaseSelection();
        check(!s.consider("notebooks-macos-9.0.0",false,false));
        check(!s.consider("notebooks-android-9.0.0",false,true));
        check(!s.consider("notebooks-android-10.0.0",true,false));
        check(s.selected()==null);
        check(s.consider("notebooks-android-1.0.9",false,false));
        check(s.consider("notebooks-android-1.0.10",false,false));
        check(!s.consider("notebooks-android-1.0.8",false,false));
        check(!s.consider("notebooks-macos-20.0.0",false,false));
        check(s.selected().equals("notebooks-android-1.0.10"));
        try { s.consider("notebooks-android-1.0.010",false,false); throw new AssertionError(); } catch (java.io.IOException expected) {}
        try { s.consider("notebooks-android-invalid",false,false); throw new AssertionError(); } catch (java.io.IOException expected) {}
        AndroidReleaseSelection sole = new AndroidReleaseSelection();
        check(sole.consider("notebooks-android-1.0.1",false,false) && sole.selected().equals("notebooks-android-1.0.1"));
        System.out.println("PASS Android release selection ignores Mac/draft/prerelease, numeric ordering, duplicate rejection, no Android and sole old Android");
    }
}
