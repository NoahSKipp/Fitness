package com.ironspark.app;

import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private static final int MAX_REDIRECTS = 5;
    private static final Set<String> ALLOWED_HOSTS = new HashSet<>(Arrays.asList(
            "github.com",
            "api.github.com",
            "objects.githubusercontent.com",
            "release-assets.githubusercontent.com",
            "github-releases.githubusercontent.com"
    ));

    private static volatile WeakReference<AppUpdaterPlugin> activeInstance = new WeakReference<>(null);
    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
        String pending = MainActivity.peekPendingAuthCallback();
        if (pending != null) {
            emitAuthCallback(pending);
        }
    }

    public static void emitAuthCallback(String url) {
        if (url == null || url.isEmpty()) return;
        AppUpdaterPlugin inst = activeInstance.get();
        if (inst != null) {
            JSObject data = new JSObject();
            data.put("url", url);
            inst.notifyListeners("authCallback", data, true);
        }
    }

    @PluginMethod
    public void getPendingAuthCallback(PluginCall call) {
        String url = MainActivity.consumePendingAuthCallback();
        JSObject ret = new JSObject();
        ret.put("url", url);
        call.resolve(ret);
    }

    private boolean isTrustedHost(String host) {
        if (host == null) return false;
        String lower = host.toLowerCase();
        if (ALLOWED_HOSTS.contains(lower)) return true;
        return lower.endsWith(".githubusercontent.com");
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageManager pm = ctx.getPackageManager();
            PackageInfo info = pm.getPackageInfo(ctx.getPackageName(), 0);
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? info.getLongVersionCode()
                    : info.versionCode;
            JSObject ret = new JSObject();
            ret.put("versionName", info.versionName != null ? info.versionName : "0.1.0");
            ret.put("versionCode", versionCode);
            ret.put("packageName", ctx.getPackageName());
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to read app version info", e);
        }
    }

    @PluginMethod
    public void canInstallPackages(PluginCall call) {
        boolean granted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            granted = getContext().getPackageManager().canRequestPackageInstalls();
        }
        JSObject ret = new JSObject();
        ret.put("granted", granted);
        call.resolve(ret);
    }

    @PluginMethod
    public void openInstallPermissionSettings(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                Intent intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
            }
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to open install permission settings", e);
        }
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String rawUrl = call.getString("url");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Missing URL");
            return;
        }
        try {
            Uri uri = Uri.parse(rawUrl.trim());
            String scheme = uri.getScheme();
            if (scheme == null || (!"https".equalsIgnoreCase(scheme) && !"http".equalsIgnoreCase(scheme))) {
                call.reject("Unsupported URL scheme");
                return;
            }
            Intent intent = new Intent(Intent.ACTION_VIEW, uri);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("Failed to open external browser", e);
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String rawUrl = call.getString("url");
        String fileName = call.getString("fileName", "anvil-update.apk");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Missing APK download URL");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && !getContext().getPackageManager().canRequestPackageInstalls()) {
            JSObject ret = new JSObject();
            ret.put("started", false);
            ret.put("needsPermission", true);
            call.resolve(ret);
            return;
        }

        String safeName = fileName.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!safeName.toLowerCase().endsWith(".apk")) {
            safeName = safeName + ".apk";
        }
        final String targetName = safeName;

        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                URL currentUrl = new URL(rawUrl.trim());
                if (!"https".equalsIgnoreCase(currentUrl.getProtocol()) || !isTrustedHost(currentUrl.getHost())) {
                    call.reject("Untrusted update host: " + currentUrl.getHost());
                    return;
                }

                boolean connectedOk = false;
                for (int hop = 0; hop <= MAX_REDIRECTS; hop++) {
                    if (!"https".equalsIgnoreCase(currentUrl.getProtocol()) || !isTrustedHost(currentUrl.getHost())) {
                        call.reject("Redirected to untrusted host: " + currentUrl.getHost());
                        return;
                    }
                    conn = (HttpURLConnection) currentUrl.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "Anvil-Android-Updater");
                    conn.connect();

                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_PERM
                            || code == HttpURLConnection.HTTP_MOVED_TEMP
                            || code == HttpURLConnection.HTTP_SEE_OTHER
                            || code == 307
                            || code == 308) {
                        String location = conn.getHeaderField("Location");
                        conn.disconnect();
                        conn = null;
                        if (location == null || location.isEmpty()) {
                            call.reject("Redirect missing Location header");
                            return;
                        }
                        currentUrl = new URL(currentUrl, location);
                        continue;
                    }

                    if (code < 200 || code >= 300) {
                        call.reject("Download failed with HTTP " + code);
                        return;
                    }
                    connectedOk = true;
                    break;
                }

                if (!connectedOk || conn == null) {
                    call.reject("Too many redirects while downloading APK");
                    return;
                }

                File updatesDir = new File(getContext().getCacheDir(), "updates");
                if (!updatesDir.exists()) {
                    updatesDir.mkdirs();
                }
                // Remove old cached APKs
                File[] existing = updatesDir.listFiles();
                if (existing != null) {
                    for (File f : existing) {
                        f.delete();
                    }
                }

                File outFile = new File(updatesDir, targetName);
                long totalBytes = conn.getContentLengthLong();
                long downloaded = 0;
                int lastPct = -1;
                byte[] buffer = new byte[16 * 1024];

                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(outFile)) {
                    int n;
                    while ((n = in.read(buffer)) != -1) {
                        out.write(buffer, 0, n);
                        downloaded += n;
                        if (totalBytes > 0) {
                            int pct = (int) Math.min(100, (downloaded * 100L) / totalBytes);
                            if (pct != lastPct) {
                                lastPct = pct;
                                JSObject evt = new JSObject();
                                evt.put("progress", pct);
                                evt.put("bytesDownloaded", downloaded);
                                evt.put("totalBytes", totalBytes);
                                notifyListeners("downloadProgress", evt);
                            }
                        }
                    }
                    out.flush();
                }

                JSObject doneEvt = new JSObject();
                doneEvt.put("progress", 100);
                doneEvt.put("bytesDownloaded", downloaded);
                doneEvt.put("totalBytes", totalBytes > 0 ? totalBytes : downloaded);
                notifyListeners("downloadProgress", doneEvt);

                Context ctx = getContext();
                Uri apkUri = FileProvider.getUriForFile(
                        ctx,
                        ctx.getPackageName() + ".fileprovider",
                        outFile
                );

                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(installIntent);

                JSObject ret = new JSObject();
                ret.put("started", true);
                ret.put("filePath", outFile.getAbsolutePath());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("APK download/install failed: " + e.getMessage(), e);
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    @Override
    protected void handleOnDestroy() {
        activeInstance = new WeakReference<>(null);
        executor.shutdownNow();
        super.handleOnDestroy();
    }
}
