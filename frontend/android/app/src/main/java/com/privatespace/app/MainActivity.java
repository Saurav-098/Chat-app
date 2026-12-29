package com.privatespace.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.text.TextUtils;
import android.webkit.JavascriptInterface;
import androidx.core.app.ActivityCompat;
import com.getcapacitor.BridgeActivity;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {

    public static volatile boolean isAppInForeground = false;
    private static final int REQ_POST_NOTIFICATIONS = 2001;
    private volatile String pendingOpenSenderId = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        NotificationHelper.ensureChannels(this);
        captureOpenSender(getIntent());

        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge
                .getWebView()
                .addJavascriptInterface(new AudioBridge(this), "PrivateSpaceAudio");
            this.bridge
                .getWebView()
                .addJavascriptInterface(new NotificationBridge(this), "PrivateSpaceNotif");
            this.bridge
                .getWebView()
                .addJavascriptInterface(new OtaBridge(this), "PrivateSpaceOta");
        }

        if (NotificationHelper.hasSession(this) && NotificationHelper.hasNotificationPermission(this)) {
            NotificationHelper.startSyncService(this);
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureOpenSender(intent);
    }

    private void captureOpenSender(Intent intent) {
        if (intent == null) return;
        String senderId = intent.getStringExtra(NotificationHelper.EXTRA_OPEN_SENDER_ID);
        if (!TextUtils.isEmpty(senderId)) {
            pendingOpenSenderId = senderId;
            dispatchOpenSenderToWebView(senderId);
        }
    }

    private void dispatchOpenSenderToWebView(final String senderId) {
        if (TextUtils.isEmpty(senderId) || this.bridge == null || this.bridge.getWebView() == null) {
            return;
        }
        this.bridge.getWebView().post(() -> {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                String safeArg = JSONObject.quote(senderId);
                String js = "window.dispatchEvent(new CustomEvent('ps-open-chat',{detail:{senderId:"
                    + safeArg + "}}));";
                this.bridge.getWebView().evaluateJavascript(js, null);
            }
        });
    }

    @Override
    public void onResume() {
        super.onResume();
        isAppInForeground = true;
    }

    @Override
    public void onPause() {
        isAppInForeground = false;
        super.onPause();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQ_POST_NOTIFICATIONS) {
            boolean granted = grantResults != null
                && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            if (granted && NotificationHelper.hasSession(this)) {
                NotificationHelper.startSyncService(this);
            }
        }
    }

    private void dispatchOtaEvent(final String eventName, final String jsonDetail) {
        if (this.bridge == null || this.bridge.getWebView() == null) return;
        this.bridge.getWebView().post(() -> {
            if (this.bridge != null && this.bridge.getWebView() != null) {
                String js = "window.dispatchEvent(new CustomEvent("
                    + JSONObject.quote(eventName)
                    + ",{detail:" + jsonDetail + "}));";
                this.bridge.getWebView().evaluateJavascript(js, null);
            }
        });
    }

    public class OtaBridge {
        private final Context context;

        OtaBridge(Context context) {
            this.context = context.getApplicationContext();
        }

        @JavascriptInterface
        public void checkForUpdate(String serverUrl) {
            OtaUpdater.checkForUpdate(context, serverUrl, new OtaUpdater.UpdateCallback() {
                @Override
                public void onWebBundleReady(long version, String path) {
                    dispatchOtaEvent("ps-ota-ready", "{\"version\":" + version + "}");
                }

                @Override
                public void onApkUpdateAvailable(long version, String apkUrl) {
                    dispatchOtaEvent(
                        "ps-apk-update",
                        "{\"version\":" + version + ",\"apkUrl\":" + JSONObject.quote(apkUrl) + "}"
                    );
                }
            });
        }

        @JavascriptInterface
        public void applyUpdate() {
            final String path = OtaUpdater.getSavedServerBasePath(context);
            if (!TextUtils.isEmpty(path)) {
                runOnUiThread(() -> {
                    if (MainActivity.this.bridge != null) {
                        MainActivity.this.bridge.setServerBasePath(path);
                    }
                });
            }
        }

        @JavascriptInterface
        public void installApk(String apkUrl) {
            OtaUpdater.downloadAndInstallApk(context, apkUrl, status -> {
                if ("error".equals(status)) {
                    dispatchOtaEvent("ps-apk-error", "{}");
                }
            });
        }

        @JavascriptInterface
        public long getCurrentVersion() {
            return OtaUpdater.getCurrentWebVersion(context);
        }
    }

    public class NotificationBridge {
        private final Context context;

        NotificationBridge(Context context) {
            this.context = context.getApplicationContext();
        }

        @JavascriptInterface
        public void syncSession(String serverUrl, String token, String userId) {
            NotificationHelper.saveSession(context, serverUrl, token, userId);
            if (NotificationHelper.hasNotificationPermission(context)) {
                NotificationHelper.startSyncService(context);
            }
        }

        @JavascriptInterface
        public void clearSession() {
            NotificationHelper.clearSession(context);
            NotificationHelper.stopSyncService(context);
        }

        @JavascriptInterface
        public void setMuted(boolean muted) {
            NotificationHelper.getPrefs(context)
                .edit()
                .putBoolean(NotificationHelper.KEY_MUTED, muted)
                .apply();
        }

        @JavascriptInterface
        public boolean hasPermission() {
            return NotificationHelper.hasNotificationPermission(context);
        }

        @JavascriptInterface
        public void requestPermission() {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                    && !NotificationHelper.hasNotificationPermission(MainActivity.this)) {
                    ActivityCompat.requestPermissions(
                        MainActivity.this,
                        new String[]{Manifest.permission.POST_NOTIFICATIONS},
                        REQ_POST_NOTIFICATIONS
                    );
                } else if (NotificationHelper.hasSession(context)) {
                    NotificationHelper.startSyncService(context);
                }
            });
        }

        @JavascriptInterface
        public void showNotification(
            String messageId,
            String title,
            String body,
            String senderId,
            boolean isCall
        ) {
            NotificationHelper.showHeadsUpNotification(
                context,
                messageId,
                title,
                body,
                senderId,
                isCall
            );
        }

        @JavascriptInterface
        public String consumePendingSender() {
            String val = pendingOpenSenderId;
            pendingOpenSenderId = null;
            return val != null ? val : "";
        }
    }

    public static class AudioBridge {
        private final Context context;

        AudioBridge(Context context) {
            this.context = context.getApplicationContext();
        }

        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public void setSpeakerOn(final boolean speakerOn) {
            try {
                AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return;

                am.setMode(AudioManager.MODE_IN_COMMUNICATION);

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    int targetType = speakerOn
                        ? AudioDeviceInfo.TYPE_BUILTIN_SPEAKER
                        : AudioDeviceInfo.TYPE_BUILTIN_EARPIECE;

                    for (AudioDeviceInfo device : am.getAvailableCommunicationDevices()) {
                        if (device.getType() == targetType) {
                            am.setCommunicationDevice(device);
                            break;
                        }
                    }
                } else {
                    am.setSpeakerphoneOn(speakerOn);
                }
            } catch (Exception ignored) {
                // Keep call running smoothly if device blocks audio mode changes
            }
        }

        @JavascriptInterface
        @SuppressWarnings("deprecation")
        public void resetAudioMode() {
            try {
                AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
                if (am == null) return;

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    am.clearCommunicationDevice();
                } else {
                    am.setSpeakerphoneOn(false);
                }
                am.setMode(AudioManager.MODE_NORMAL);
            } catch (Exception ignored) {
                // Ignore safely
            }
        }
    }
}
