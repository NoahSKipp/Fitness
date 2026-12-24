package com.anvil.app;

import android.content.Intent;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import androidx.activity.OnBackPressedCallback;
import androidx.activity.result.ActivityResultLauncher;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import androidx.health.connect.client.PermissionController;
import com.getcapacitor.BridgeActivity;
import java.util.Set;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final AtomicReference<String> PENDING_AUTH_CALLBACK_URL = new AtomicReference<>(null);
    private static final AtomicReference<String> PENDING_WIDGET_ACTION = new AtomicReference<>(null);
    private ActivityResultLauncher<Set<String>> healthConnectPermissionLauncher;
    private Consumer<Set<String>> pendingHealthCallback;

    public static String consumePendingAuthCallback() {
        return PENDING_AUTH_CALLBACK_URL.getAndSet(null);
    }

    public static String peekPendingAuthCallback() {
        return PENDING_AUTH_CALLBACK_URL.get();
    }

    public static String consumePendingWidgetAction() {
        return PENDING_WIDGET_ACTION.getAndSet(null);
    }

    public void launchHealthConnectPermissions(Set<String> permissions, Consumer<Set<String>> callback) {
        runOnUiThread(() -> {
            if (healthConnectPermissionLauncher == null) {
                callback.accept(Set.of());
                return;
            }
            if (pendingHealthCallback != null) {
                Consumer<Set<String>> stale = pendingHealthCallback;
                pendingHealthCallback = null;
                stale.accept(Set.of());
            }
            pendingHealthCallback = callback;
            try {
                healthConnectPermissionLauncher.launch(permissions);
            } catch (Exception e) {
                Consumer<Set<String>> failed = pendingHealthCallback;
                pendingHealthCallback = null;
                if (failed != null) {
                    failed.accept(Set.of());
                }
            }
        });
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // Pre-register Health Connect permission contract before STARTED state
        healthConnectPermissionLauncher = registerForActivityResult(
                PermissionController.createRequestPermissionResultContract(),
                granted -> {
                    Consumer<Set<String>> cb = pendingHealthCallback;
                    pendingHealthCallback = null;
                    if (cb != null) {
                        cb.accept(granted != null ? granted : Set.of());
                    }
                }
        );

        registerPlugin(AppUpdaterPlugin.class);
        registerPlugin(HealthConnectPlugin.class);
        registerPlugin(WearSyncPlugin.class);
        registerPlugin(WorkoutNotificationPlugin.class);
        registerPlugin(SocialNotificationsPlugin.class);
        registerPlugin(WearInstallerPlugin.class);
        registerPlugin(WidgetsPlugin.class);
        registerPlugin(ImageSharePlugin.class);
        registerPlugin(SystemBarsPlugin.class);
        super.onCreate(savedInstanceState);

        configureEdgeToEdgeInsets();
        configureBackHandler();
        captureAuthCallbackIfPresent(getIntent());
        captureWidgetActionIfPresent(getIntent());
    }

    private static final String PREFS_UI = "anvil_ui";

    /** Paints the strips behind the system bars in the app background, and remembers it for the next start. */
    @SuppressWarnings("deprecation")
    public void applySystemBars(boolean light) {
        getSharedPreferences(PREFS_UI, MODE_PRIVATE).edit().putBoolean("light", light).apply();
        int bg = Color.parseColor(light ? "#EEF0EC" : "#1B2023");
        Window window = getWindow();
        if (window != null) {
            window.setStatusBarColor(bg);
            window.setNavigationBarColor(bg);
            View decor = window.getDecorView();
            decor.setBackgroundColor(bg);
            WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, decor);
            if (controller != null) {
                controller.setAppearanceLightStatusBars(light);
                controller.setAppearanceLightNavigationBars(light);
            }
        }
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            contentView.setBackgroundColor(bg);
        }
    }

    private void configureEdgeToEdgeInsets() {
        applySystemBars(getSharedPreferences(PREFS_UI, MODE_PRIVATE).getBoolean("light", false));
        View contentView = findViewById(android.R.id.content);
        if (contentView != null) {
            ViewCompat.setOnApplyWindowInsetsListener(contentView, (v, insets) -> {
                Insets bars = insets.getInsets(
                        WindowInsetsCompat.Type.systemBars()
                                | WindowInsetsCompat.Type.displayCutout()
                                | WindowInsetsCompat.Type.ime()
                );
                v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
                return WindowInsetsCompat.CONSUMED;
            });
            ViewCompat.requestApplyInsets(contentView);
        }
    }

    private void configureBackHandler() {
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (bridge != null && bridge.getWebView() != null) {
                    bridge.getWebView().evaluateJavascript(
                            "window.__handleAnvilBack ? String(window.__handleAnvilBack()) : 'false'",
                            value -> {
                                if (!"\"true\"".equals(value) && !"true".equals(value)) {
                                    runOnUiThread(() -> moveTaskToBack(true));
                                }
                            }
                    );
                } else {
                    moveTaskToBack(true);
                }
            }
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureAuthCallbackIfPresent(intent);
        captureWidgetActionIfPresent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        captureAuthCallbackIfPresent(getIntent());
        captureWidgetActionIfPresent(getIntent());
        deliverPendingAuthCallback();
        deliverPendingWidgetAction();
        notifyWebViewResumed();
    }

    private boolean isAuthCallbackUri(Uri data) {
        if (data == null || !"auth".equals(data.getHost())) return false;
        String scheme = data.getScheme();
        return "com.anvil.app".equals(scheme) || "anvil".equals(scheme);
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

    private void captureWidgetActionIfPresent(Intent intent) {
        if (intent == null) return;
        String action = intent.getStringExtra(WidgetDataStore.ACTION_EXTRA);
        if (action == null || action.isEmpty()) return;
        PENDING_WIDGET_ACTION.set(action);
        intent.removeExtra(WidgetDataStore.ACTION_EXTRA);
        deliverPendingWidgetAction();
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

    private void deliverPendingWidgetAction() {
        String action = PENDING_WIDGET_ACTION.get();
        if (action == null || action.isEmpty()) return;
        if (bridge != null && bridge.getWebView() != null) {
            try {
                String quoted = JSONObject.quote(action);
                bridge.eval(
                        "(function(){var a=" + quoted
                                + ";window.__pendingAnvilWidgetAction=a;"
                                + "window.dispatchEvent(new CustomEvent('anvilWidgetAction',{detail:{action:a}}));})();",
                        null
                );
            } catch (Exception ignored) {
                // Remains buffered in PENDING_WIDGET_ACTION for JS polling on mount/resume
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

