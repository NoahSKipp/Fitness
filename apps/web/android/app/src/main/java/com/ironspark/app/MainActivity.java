package com.ironspark.app;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(AppUpdaterPlugin.class);
        super.onCreate(savedInstanceState);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        dispatchAuthCallbackIfPresent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        dispatchAuthCallbackIfPresent(getIntent());
    }

    private void dispatchAuthCallbackIfPresent(Intent intent) {
        if (intent == null) return;
        Uri data = intent.getData();
        if (data == null) return;
        if ("com.ironspark.app".equals(data.getScheme()) && "auth".equals(data.getHost())) {
            String fullUrl = data.toString();
            intent.setData(null);
            if (bridge != null) {
                try {
                    String payload = JSONObject.quote(fullUrl);
                    bridge.triggerWindowJSEvent("ironsparkAuthCallback", "{\"url\":" + payload + "}");
                } catch (Exception ignored) {
                    // ignore malformed callback payload
                }
            }
        }
    }
}
