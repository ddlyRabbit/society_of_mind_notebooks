package co.societyofmind.notebooks;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import okhttp3.CookieJar;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import org.json.JSONObject;
import org.json.JSONArray;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URI;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;
import java.util.concurrent.Executors;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.TimeUnit;

@CapacitorPlugin(name="UpdateNative")
public class UpdateNative extends Plugin {
    static final long MAX_APK = 200L * 1024 * 1024;
    private static final String PACKAGE = "co.societyofmind.notebooks";
    private static final String REPOSITORY = "ddlyRabbit/society_of_mind_notebooks";
    private static final String RELEASE_API = "https://api.github.com/repos/" + REPOSITORY + "/releases";
    private static final String RELEASE_PREFIX = "https://github.com/" + REPOSITORY + "/releases/download/";
    private static final String MANIFEST_ASSET = "notebooks-update.json";
    private final ExecutorService worker = Executors.newSingleThreadExecutor();
    private final OkHttpClient http = new OkHttpClient.Builder()
        .cookieJar(CookieJar.NO_COOKIES).followRedirects(false).followSslRedirects(false)
        .connectTimeout(15, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS)
        .callTimeout(5, TimeUnit.MINUTES).build();
    private Release latest;
    private PackageInfo installed() throws Exception {
        return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), signingFlags());
    }
    private static int signingFlags() {
        return Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
    }
    private static long version(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }
    private static Set<Signature> signers(PackageInfo info) {
        Signature[] signatures = Build.VERSION.SDK_INT >= 28 ?
            (info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners()) : info.signatures;
        Set<Signature> out = new HashSet<>();
        if (signatures != null) for (Signature s : signatures) out.add(s);
        return out;
    }
    private boolean installedFromPlay() throws Exception {
        PackageManager pm = getContext().getPackageManager();
        String installer = Build.VERSION.SDK_INT >= 30 ?
            pm.getInstallSourceInfo(getContext().getPackageName()).getInstallingPackageName() :
            pm.getInstallerPackageName(getContext().getPackageName());
        return "com.android.vending".equals(installer);
    }
    private File folder() { return new File(getContext().getCacheDir(), "notebooks-update"); }
    private File apk() { return new File(folder(), "Notebooks-update.apk"); }
    private static URI https(String raw, boolean allowQuery) throws Exception {
        URI u = new URI(raw);
        if (!"https".equalsIgnoreCase(u.getScheme()) || u.getHost() == null ||
            u.getUserInfo() != null || u.getFragment() != null || !allowQuery && u.getQuery() != null ||
            u.getPort() != -1 && u.getPort() != 443)
            throw new IOException("Invalid HTTPS update address");
        return u;
    }
    private static URI releaseAsset(String tag, String name) throws Exception {
        return https(RELEASE_PREFIX + tag + "/" + name, false);
    }
    private static boolean githubCdn(URI url) {
        return "release-assets.githubusercontent.com".equalsIgnoreCase(url.getHost()) ||
            "objects.githubusercontent.com".equalsIgnoreCase(url.getHost());
    }
    // No automatic HTTP redirect handling: every hop is checked before a
    // request is sent. Only exact pinned release asset URLs and GitHub's
    // release-asset CDN are used. Signed CDN query parameters are never logged.
    private Response fetchAsset(URI pinned) throws Exception {
        URI url = pinned;
        for (int hop=0; hop<=3; hop++) {
            Response response = http.newCall(new Request.Builder().url(url.toString()).get().build()).execute();
            int code = response.code();
            if (code != 301 && code != 302 && code != 303 && code != 307 && code != 308) return response;
            String location = response.header("Location");
            response.close();
            if (location == null || hop == 3) throw new IOException("Invalid release redirect");
            url = https(url.resolve(location).toString(), true);
            if (!githubCdn(url)) throw new IOException("Untrusted release redirect");
        }
        throw new IOException("Too many release redirects");
    }
    private String readJsonText(Response response, int maximum) throws Exception {
        if (!response.isSuccessful() || response.body() == null) throw new IOException("Update service unavailable");
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        try (InputStream stream = response.body().byteStream()) {
            byte[] bytes = new byte[4096]; int n;
            while ((n = stream.read(bytes)) != -1) {
                if (buffer.size() + n > maximum) throw new IOException("Update metadata too large");
                buffer.write(bytes,0,n);
            }
        }
        return buffer.toString("UTF-8");
    }
    private JSONObject readJson(Response response, int maximum) throws Exception {
        return new JSONObject(readJsonText(response,maximum));
    }
    private static JSONObject findAsset(JSONArray assets, String tag, String name) throws Exception {
        JSONObject found = null;
        String expected = releaseAsset(tag,name).toString();
        for (int i=0;i<assets.length();i++) {
            JSONObject asset = assets.getJSONObject(i);
            if (!name.equals(asset.optString("name"))) continue;
            if (found != null || !expected.equals(string(asset,"browser_download_url")) ||
                !"uploaded".equals(string(asset,"state"))) throw new IOException("Unexpected release asset");
            found = asset;
        }
        if (found == null) throw new IOException("Required release asset missing");
        return found;
    }
    private static long integer(JSONObject json, String key) throws Exception {
        Object value = json.get(key);
        if (!(value instanceof Integer) && !(value instanceof Long)) throw new IOException("Expected integer");
        return ((Number) value).longValue();
    }
    private static String string(JSONObject json, String key) throws Exception {
        Object value = json.get(key);
        if (!(value instanceof String)) throw new IOException("Expected text");
        return (String)value;
    }
    static class Release {
        final long versionCode, size;
        final String versionName, hash, notes;
        final URI url;
        Release(URI expectedApk, String expectedName, long expectedSize, JSONObject json) throws Exception {
            if (integer(json, "schema") != 1 || !PACKAGE.equals(string(json,"packageName")))
                throw new IOException("Wrong package or update schema");
            versionCode = integer(json,"versionCode");
            size = integer(json,"size");
            versionName = string(json,"versionName");
            hash = string(json,"sha256").toLowerCase(Locale.ROOT);
            if (versionCode <= 0 || versionCode > 2100000000L || size <= 0 || size > MAX_APK ||
                versionName.length() > 64 || !versionName.matches("[0-9]+\\.[0-9]+\\.[0-9]+") ||
                !hash.matches("[0-9a-f]{64}")) throw new IOException("Invalid release metadata");
            notes = json.optString("notes", "");
            if (notes.length() > 4000) throw new IOException("Release notes too long");
            if (!versionName.equals(expectedName) || size != expectedSize ||
                !expectedApk.toString().equals(string(json,"apkUrl"))) throw new IOException("Manifest does not match the published release");
            url = expectedApk;
        }
    }
    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buf = new byte[65536]; int n;
            while ((n = in.read(buf)) != -1) digest.update(buf,0,n);
        }
        StringBuilder s = new StringBuilder(64);
        for (byte b : digest.digest()) s.append(String.format(Locale.ROOT, "%02x", b & 255));
        return s.toString();
    }
    private boolean verified(File file, Release release) {
        try {
            if (!file.isFile() || file.length() != release.size || !release.hash.equals(sha256(file))) return false;
            PackageInfo local = installed();
            PackageInfo candidate = getContext().getPackageManager().getPackageArchiveInfo(file.getAbsolutePath(), signingFlags());
            Set<Signature> current = signers(local);
            return candidate != null && PACKAGE.equals(candidate.packageName) && candidate.packageName.equals(local.packageName)
                && version(candidate) == release.versionCode && release.versionCode > version(local)
                && release.versionName.equals(candidate.versionName) && !current.isEmpty()
                && current.equals(signers(candidate));
        } catch (Exception ignored) { return false; }
    }
    private JSObject base(String status) throws Exception {
        PackageInfo info = installed();
        JSObject out = new JSObject();
        out.put("channel","direct"); out.put("installedVersion", info.versionName); out.put("installedCode",version(info));
        out.put("status",status); return out;
    }
    private JSObject state(Release release, String status) throws Exception {
        JSObject out = base(status);
        if (release != null) {
            out.put("version",release.versionName); out.put("versionCode",release.versionCode);
            out.put("size",release.size); out.put("notes",release.notes);
        }
        return out;
    }
    private void requireDirect() throws Exception {
        if (installedFromPlay()) throw new IOException("Direct updater unavailable");
    }
    private Release getRelease() throws Exception {
        // Repository-wide /latest may refer to Mac. Scan bounded pages from
        // the exact pinned public API, and choose the highest stable Android
        // tag independently of publication order. Never read arbitrary links.
        JSONObject metadata = null;
        AndroidReleaseSelection selector = new AndroidReleaseSelection();
        boolean complete = false;
        for (int page=1; page<=5; page++) {
            JSONArray releases;
            try (Response response = http.newCall(new Request.Builder()
                    .url(RELEASE_API + "?per_page=100&page=" + page)
                    .get().header("Accept","application/vnd.github+json")
                    .header("X-GitHub-Api-Version","2022-11-28").build()).execute()) {
                if (response.code() == 404 && page == 1) return null;
                releases = new JSONArray(readJsonText(response,2 * 1024 * 1024));
            }
            if (releases.length() > 100) throw new IOException("Too many release records");
            for (int i=0; i<releases.length(); i++) {
                JSONObject release = releases.getJSONObject(i);
                if (selector.consider(string(release,"tag_name"),release.getBoolean("draft"),release.getBoolean("prerelease")))
                    metadata = release;
            }
            if (releases.length() < 100) { complete = true; break; }
        }
        if (!complete) throw new IOException("Android release listing exceeds safe limit");
        if (metadata == null) return null;
        String tag = string(metadata,"tag_name");
        if (metadata.getBoolean("draft") || metadata.getBoolean("prerelease") ||
            tag.length() > 80 || !tag.matches("notebooks-android-[0-9]+\\.[0-9]+\\.[0-9]+"))
            throw new IOException("No stable Android release");
        String expectedName = tag.substring("notebooks-android-".length());
        JSONArray assets = metadata.getJSONArray("assets");
        String apkName = "Notebooks-" + expectedName + ".apk";
        JSONObject apkAsset = findAsset(assets,tag,apkName);
        JSONObject manifestAsset = findAsset(assets,tag,MANIFEST_ASSET);
        long assetSize = integer(apkAsset,"size");
        long manifestSize = integer(manifestAsset,"size");
        if (assetSize <= 0 || assetSize > MAX_APK || manifestSize <= 0 || manifestSize > 16384)
            throw new IOException("Published asset exceeds limit");
        JSONObject body;
        try (Response response = fetchAsset(releaseAsset(tag,MANIFEST_ASSET))) {
            if (response.body() == null || response.body().contentLength() != -1 &&
                response.body().contentLength() != manifestSize)
                throw new IOException("Manifest asset size mismatch");
            body = readJson(response,16384);
        }
        Release release = new Release(releaseAsset(tag,apkName),expectedName,assetSize,body);
        // GitHub exposes SHA-256 digests on modern assets. Cross-check if present;
        // the APK is independently hashed locally and its signer is still checked.
        String githubDigest = apkAsset.optString("digest","");
        if (!githubDigest.isEmpty() && !"null".equals(githubDigest) &&
            !("sha256:"+release.hash).equalsIgnoreCase(githubDigest))
            throw new IOException("Release asset digest mismatch");
        return release;
    }
    @PluginMethod public void check(PluginCall call) {
        worker.execute(() -> {
            try {
                if (installedFromPlay()) {
                    call.resolve(base("unconfigured")); return;
                }
                latest = null;
                Release candidate = getRelease();
                if (candidate == null) {
                    apk().delete(); call.resolve(base("noRelease")); return;
                }
                if (candidate.versionCode <= version(installed())) {
                    apk().delete(); call.resolve(base("current")); return;
                }
                latest = candidate;
                boolean ready = verified(apk(),candidate);
                if (!ready) apk().delete();
                call.resolve(state(candidate,ready ? "ready" : "available"));
            } catch (Exception e) { latest = null; call.reject("Could not check the direct update service. Try again later."); }
        });
    }
    @PluginMethod public void download(PluginCall call) {
        worker.execute(() -> {
            File part = new File(folder(), "pending.apk");
            try {
                requireDirect();
                final Release candidate = latest;
                if (candidate == null || candidate.versionCode <= version(installed())) throw new IOException("Check for updates first");
                if (verified(apk(),candidate)) { call.resolve(state(candidate,"ready")); return; }
                if (!folder().isDirectory() && !folder().mkdirs()) throw new IOException("Unavailable update cache");
                if (folder().getUsableSpace() < candidate.size * 2) throw new IOException("Insufficient space");
                apk().delete();
                try (Response response = fetchAsset(candidate.url)) {
                    if (!response.isSuccessful() || response.body() == null ||
                        response.body().contentLength() != -1 && response.body().contentLength() != candidate.size) throw new IOException("Unexpected APK response");
                    try (InputStream input = response.body().byteStream(); FileOutputStream output = new FileOutputStream(part)) {
                        long count = 0; byte[] bytes = new byte[65536]; int n;
                        while ((n = input.read(bytes)) != -1) {
                            count += n;
                            if (count > candidate.size) throw new IOException("APK exceeds declared size");
                            output.write(bytes,0,n);
                        }
                        if (count != candidate.size) throw new IOException("Incomplete APK");
                        output.getFD().sync();
                    }
                }
                if (!verified(part,candidate) || !part.renameTo(apk())) throw new IOException("APK failed verification");
                call.resolve(state(candidate,"ready"));
            } catch (Exception e) { call.reject("Download failed or the APK could not be verified. Nothing was installed."); }
            finally { part.delete(); }
        });
    }
    @PluginMethod public void install(PluginCall call) {
        worker.execute(() -> {
            try {
                requireDirect();
                final Release candidate = latest;
                if (candidate == null || !verified(apk(),candidate)) throw new IOException("No verified update");
                getActivity().runOnUiThread(() -> {
                    try {
                        if (Build.VERSION.SDK_INT >= 26 && !getContext().getPackageManager().canRequestPackageInstalls()) {
                            getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                                Uri.parse("package:" + getContext().getPackageName())));
                            call.resolve(state(candidate,"permissionRequired")); return;
                        }
                        Uri uri = FileProvider.getUriForFile(getContext(),getContext().getPackageName()+".updates",apk());
                        getActivity().startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(uri,"application/vnd.android.package-archive")
                            .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION));
                        call.resolve(state(candidate,"installerOpened"));
                    } catch (Exception e) { call.reject("Could not launch Android's package installer."); }
                });
            } catch (Exception e) { call.reject("Update unavailable or signature verification failed."); }
        });
    }
}
