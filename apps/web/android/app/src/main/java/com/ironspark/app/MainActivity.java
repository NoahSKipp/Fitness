package com.ironspark.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import java.util.concurrent.atomic.AtomicReference;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final AtomicReference<String> PENDING_AUTH_CALLBACK_URL = new AtomicReference<>(null);

    public static String consumePendingAuthCallback() {
        return PENDING_AUTH_CALLBACK_URL.getAndSet(null);
    }

    public static String peekPendingAuthCallback() {
        return PENDING_AUTH_CALLBACK_URL.get();
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
        captureAuthCallbackIfPresent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureAuthCallbackIfPresent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        captureAuthCallbackIfPresent(getIntent());
        deliverPendingAuthCallback();
        notifyWebViewResumed();
    }

    private boolean isAuthCallbackUri(Uri data) {
        if (data == null || !"auth".equals(data.getHost())) return false;
        String scheme = data.getScheme();
        return "com.ironspark.app".equals(scheme)
                || "com.anvil.app".equals(scheme)
                || "anvil".equals(scheme);
    }

    private void captureAuthCallbackIfPresent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (!isAuthCallbackUri(data)) return;
        String fullUrl = data.toString();
        PENDING_AUTH_CALLBACK_URL.set(fullUrl);
        intent.setData(null);
        deliverPendingAuthCallback();
    }

    private void deliverPendingAuthCallback() {
        String fullUrl = PENDING_AUTH_CALLBACK_URL.get();
        if (fullUrl == null) return;
        AppUpdaterPlugin.emitAuthCallback(fullUrl);
        if (bridge != null && bridge.getWebView() != null) {
            try {
                String quoted = JSONObject.quote(fullUrl);
                bridge.eval(
                        "(function(){var u=" + quoted
                                + ";window.__pendingAnvilAuthUrl=u;"
                                + "window.dispatchEvent(new CustomEvent('anvilAuthCallback',{detail:{url:u}}));})();",
                        null
                );
            } catch (Exception ignored) {
                // Pending URL remains buffered in PENDING_AUTH_CALLBACK_URL for JS polling on mount/resume
            }
        }
    }

    private void notifyWebViewResumed() {
        if (bridge != null && bridge.getWebView() != null) {
            try {
                bridge.eval("window.dispatchEvent(new Event('anvilAppResume'));", null);
            } catch (Exception ignored) {
                // ignore if WebView is not ready yet
            }
        }
    }
}
