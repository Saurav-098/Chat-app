package com.privatespace.app;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.text.TextUtils;
import androidx.core.content.FileProvider;
import com.getcapacitor.plugin.WebView;
import java.io.BufferedInputStream;
import java.io.BufferedOutputStream;
import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;
import org.json.JSONArray;
import org.json.JSONObject;

public final class OtaUpdater {

    private static final String PREFS_NAME = "ps_ota_prefs";
    private static final String KEY_INSTALLED_VERSION = "installed_ota_version";
    private static final String KEY_PENDING_PATH = "pending_ota_path";

    private static final String DEFAULT_GITHUB_MANIFEST =
        "https://github.com/Saurav-098/Chat-app/releases/download/ota-latest/ota-manifest.json";
    private static final String DEFAULT_FRONTEND_URL =
        "https://chat-app-3fnl.onrender.com";

    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean BUSY = new AtomicBoolean(false);

    public interface UpdateCallback {
        void onWebBundleReady(long version, String path);
        void onApkUpdateAvailable(long version, String apkUrl);
    }

    public interface ApkCallback {
        void onProgressOrError(String status);
    }

    private OtaUpdater() {}

    public static SharedPreferences getPrefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static long getBundledVersion(Context context) {
        try (InputStream is = context.getAssets().open("public/ota-manifest.json")) {
            String raw = readAll(is);
            JSONObject obj = new JSONObject(raw);
            return obj.optLong("version", 0L);
        } catch (Exception ignored) {
            return 0L;
        }
    }

    public static long getCurrentWebVersion(Context context) {
        long bundled = getBundledVersion(context);
        long installed = getPrefs(context).getLong(KEY_INSTALLED_VERSION, 0L);
        SharedPreferences capPrefs = context.getSharedPreferences(
            WebView.WEBVIEW_PREFS_NAME,
            Activity.MODE_PRIVATE
        );
        String capPath = capPrefs.getString(WebView.CAP_SERVER_PATH, null);
        if (!TextUtils.isEmpty(capPath) && new File(capPath, "index.html").exists()) {
            return Math.max(bundled, installed);
        }
        return bundled;
    }

    public static String getSavedServerBasePath(Context context) {
        String pending = getPrefs(context).getString(KEY_PENDING_PATH, "");
        if (!TextUtils.isEmpty(pending) && new File(pending, "index.html").exists()) {
            return pending;
        }
        SharedPreferences capPrefs = context.getSharedPreferences(
            WebView.WEBVIEW_PREFS_NAME,
            Activity.MODE_PRIVATE
        );
        String capPath = capPrefs.getString(WebView.CAP_SERVER_PATH, "");
        if (!TextUtils.isEmpty(capPath) && new File(capPath, "index.html").exists()) {
            return capPath;
        }
        return "";
    }

    @SuppressWarnings("deprecation")
    private static long getAppVersionCode(Context context) {
        try {
            PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                return info.getLongVersionCode();
            }
            return info.versionCode;
        } catch (Exception ignored) {
            return 1L;
        }
    }

    public static void checkForUpdate(Context context, String serverUrl, UpdateCallback callback) {
        if (!BUSY.compareAndSet(false, true)) return;

        final Context appCtx = context.getApplicationContext();
        EXECUTOR.execute(() -> {
            try {
                long currentWebVer = getCurrentWebVersion(appCtx);
                long currentNativeVer = getAppVersionCode(appCtx);

                String githubManifestUrl = DEFAULT_GITHUB_MANIFEST;
                String frontendUrl = DEFAULT_FRONTEND_URL;

                if (!TextUtils.isEmpty(serverUrl)) {
                    String otaEndpoint = serverUrl.replaceAll("/+$", "") + "/api/app/ota";
                    JSONObject cfg = fetchJson(otaEndpoint, 5000);
                    if (cfg != null) {
                        String g = cfg.optString("githubManifestUrl", "");
                        String f = cfg.optString("frontendUrl", "");
                        if (!TextUtils.isEmpty(g)) githubManifestUrl = g;
                        if (!TextUtils.isEmpty(f)) frontendUrl = f;
                    }
                }

                JSONObject githubManifest = fetchJson(githubManifestUrl, 6000);
                JSONObject webManifest = null;
                if (!TextUtils.isEmpty(frontendUrl)) {
                    String webManifestUrl = frontendUrl.replaceAll("/+$", "") + "/ota-manifest.json?t=" + System.currentTimeMillis();
                    webManifest = fetchJson(webManifestUrl, 6000);
                }

                JSONObject bestManifest = null;
                String bestBaseUrl = "";

                long ghVer = githubManifest != null ? githubManifest.optLong("version", 0L) : 0L;
                long webVer = webManifest != null ? webManifest.optLong("version", 0L) : 0L;

                if (ghVer >= webVer && ghVer > 0L) {
                    bestManifest = githubManifest;
                } else if (webVer > 0L) {
                    bestManifest = webManifest;
                    bestBaseUrl = frontendUrl.replaceAll("/+$", "");
                }

                if (bestManifest == null) return;

                long remoteWebVer = bestManifest.optLong("version", 0L);
                long remoteNativeVer = bestManifest.optLong("nativeVersion", 1L);
                String apkUrl = bestManifest.optString("apkUrl", "");

                if (remoteNativeVer > currentNativeVer && !TextUtils.isEmpty(apkUrl)) {
                    if (callback != null) {
                        callback.onApkUpdateAvailable(remoteNativeVer, apkUrl);
                    }
                    return;
                }

                if (remoteWebVer <= currentWebVer) return;

                File bundlesRoot = new File(appCtx.getFilesDir(), "ota_bundles");
                if (!bundlesRoot.exists()) bundlesRoot.mkdirs();

                File stagingDir = new File(bundlesRoot, "staging_" + remoteWebVer);
                deleteRecursive(stagingDir);
                stagingDir.mkdirs();

                boolean downloaded = false;
                String bundleUrl = bestManifest.optString("bundleUrl", "");

                if (!TextUtils.isEmpty(bundleUrl)) {
                    downloaded = downloadAndUnzip(bundleUrl, stagingDir);
                }

                if (!downloaded && !TextUtils.isEmpty(bestBaseUrl)) {
                    JSONArray files = bestManifest.optJSONArray("files");
                    if (files != null && files.length() > 0) {
                        downloaded = downloadManifestFiles(bestBaseUrl, files, stagingDir);
                    }
                }

                if (!downloaded && webManifest != null && bestManifest != webManifest && !TextUtils.isEmpty(frontendUrl)) {
                    JSONArray files = webManifest.optJSONArray("files");
                    if (files != null && files.length() > 0) {
                        deleteRecursive(stagingDir);
                        stagingDir.mkdirs();
                        downloaded = downloadManifestFiles(frontendUrl.replaceAll("/+$", ""), files, stagingDir);
                        if (downloaded) {
                            remoteWebVer = webManifest.optLong("version", remoteWebVer);
                        }
                    }
                }

                File indexFile = new File(stagingDir, "index.html");
                if (!downloaded || !indexFile.exists() || indexFile.length() == 0) {
                    deleteRecursive(stagingDir);
                    return;
                }

                File finalDir = new File(bundlesRoot, "v_" + remoteWebVer);
                deleteRecursive(finalDir);
                if (!stagingDir.renameTo(finalDir)) {
                    deleteRecursive(stagingDir);
                    return;
                }

                String finalPath = finalDir.getAbsolutePath();

                // Persist into Capacitor's native serverBasePath so next app launch automatically loads this version
                appCtx.getSharedPreferences(WebView.WEBVIEW_PREFS_NAME, Activity.MODE_PRIVATE)
                    .edit()
                    .putString(WebView.CAP_SERVER_PATH, finalPath)
                    .apply();

                getPrefs(appCtx)
                    .edit()
                    .putLong(KEY_INSTALLED_VERSION, remoteWebVer)
                    .putString(KEY_PENDING_PATH, finalPath)
                    .apply();

                // Clean older OTA bundles to save phone storage
                File[] children = bundlesRoot.listFiles();
                if (children != null) {
                    for (File child : children) {
                        if (!child.getName().equals(finalDir.getName())) {
                            deleteRecursive(child);
                        }
                    }
                }

                if (callback != null) {
                    callback.onWebBundleReady(remoteWebVer, finalPath);
                }
            } catch (Exception ignored) {
                // Keep app running seamlessly on local/current bundle
            } finally {
                BUSY.set(false);
            }
        });
    }

    public static void downloadAndInstallApk(Context context, String apkUrl, ApkCallback callback) {
        if (TextUtils.isEmpty(apkUrl)) return;
        final Context appCtx = context.getApplicationContext();

        EXECUTOR.execute(() -> {
            HttpURLConnection conn = null;
            try {
                File apkFile = new File(appCtx.getCacheDir(), "private-space-update.apk");
                if (apkFile.exists()) apkFile.delete();

                URL url = new URL(apkUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(30000);

                if (conn.getResponseCode() < 200 || conn.getResponseCode() >= 300) {
                    if (callback != null) callback.onProgressOrError("error");
                    return;
                }

                try (
                    InputStream in = new BufferedInputStream(conn.getInputStream());
                    FileOutputStream out = new FileOutputStream(apkFile)
                ) {
                    byte[] buf = new byte[8192];
                    int len;
                    while ((len = in.read(buf)) != -1) {
                        out.write(buf, 0, len);
                    }
                }

                Uri uri = FileProvider.getUriForFile(
                    appCtx,
                    appCtx.getPackageName() + ".fileprovider",
                    apkFile
                );

                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(uri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
                appCtx.startActivity(intent);
                if (callback != null) callback.onProgressOrError("launched");
            } catch (Exception e) {
                if (callback != null) callback.onProgressOrError("error");
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    private static JSONObject fetchJson(String urlStr, int timeoutMs) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setRequestProperty("Accept", "application/json");
            if (conn.getResponseCode() < 200 || conn.getResponseCode() >= 300) {
                return null;
            }
            String body = readAll(conn.getInputStream());
            return new JSONObject(body);
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static boolean downloadAndUnzip(String zipUrl, File targetDir) {
        HttpURLConnection conn = null;
        try {
            String canonicalTarget = targetDir.getCanonicalPath();
            URL url = new URL(zipUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(10000);
            conn.setReadTimeout(30000);

            if (conn.getResponseCode() < 200 || conn.getResponseCode() >= 300) {
                return false;
            }

            try (ZipInputStream zis = new ZipInputStream(new BufferedInputStream(conn.getInputStream()))) {
                ZipEntry entry;
                byte[] buffer = new byte[8192];
                while ((entry = zis.getNextEntry()) != null) {
                    String name = entry.getName();
                    if (TextUtils.isEmpty(name)) continue;
                    File outFile = new File(targetDir, name);
                    String canonicalOut = outFile.getCanonicalPath();
                    if (!canonicalOut.startsWith(canonicalTarget + File.separator)) {
                        return false; // Zip Slip protection
                    }
                    if (entry.isDirectory()) {
                        outFile.mkdirs();
                    } else {
                        File parent = outFile.getParentFile();
                        if (parent != null && !parent.exists()) parent.mkdirs();
                        try (BufferedOutputStream bos = new BufferedOutputStream(new FileOutputStream(outFile))) {
                            int len;
                            while ((len = zis.read(buffer)) != -1) {
                                bos.write(buffer, 0, len);
                            }
                        }
                    }
                    zis.closeEntry();
                }
            }
            return true;
        } catch (Exception ignored) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static boolean downloadManifestFiles(String baseUrl, JSONArray files, File targetDir) {
        try {
            String canonicalTarget = targetDir.getCanonicalPath();
            for (int i = 0; i < files.length(); i++) {
                String relPath = files.optString(i, "");
                if (TextUtils.isEmpty(relPath) || relPath.contains("..")) continue;
                File outFile = new File(targetDir, relPath);
                if (!outFile.getCanonicalPath().startsWith(canonicalTarget + File.separator)) {
                    return false;
                }
                File parent = outFile.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();

                if (!downloadSingleFile(baseUrl + "/" + relPath.replaceAll("^/+", ""), outFile)) {
                    return false;
                }
            }
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private static boolean downloadSingleFile(String fileUrl, File outFile) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(fileUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setInstanceFollowRedirects(true);
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(20000);
            if (conn.getResponseCode() < 200 || conn.getResponseCode() >= 300) {
                return false;
            }
            try (
                InputStream in = new BufferedInputStream(conn.getInputStream());
                BufferedOutputStream out = new BufferedOutputStream(new FileOutputStream(outFile))
            ) {
                byte[] buf = new byte[8192];
                int len;
                while ((len = in.read(buf)) != -1) {
                    out.write(buf, 0, len);
                }
            }
            return true;
        } catch (Exception ignored) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static String readAll(InputStream is) throws Exception {
        StringBuilder sb = new StringBuilder();
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line);
            }
        }
        return sb.toString();
    }

    private static void deleteRecursive(File file) {
        if (file == null || !file.exists()) return;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursive(child);
                }
            }
        }
        file.delete();
    }
}
