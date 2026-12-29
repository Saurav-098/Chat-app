package com.privatespace.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.IBinder;
import android.os.SystemClock;
import android.text.TextUtils;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import org.json.JSONArray;
import org.json.JSONObject;

public class MessageSyncService extends Service {

    private static final long POLL_INTERVAL_SECONDS = 12L;

    private ScheduledExecutorService scheduler;
    private ConnectivityManager connectivityManager;
    private ConnectivityManager.NetworkCallback networkCallback;
    private final AtomicBoolean pollInFlight = new AtomicBoolean(false);

    @Override
    public void onCreate() {
        super.onCreate();
        promoteToForeground();
        registerNetworkWatcher();
        startPoller();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (!NotificationHelper.hasSession(this)) {
            stopSelf();
            return START_NOT_STICKY;
        }
        promoteToForeground();
        triggerPollSoon();
        return START_STICKY;
    }

    private void promoteToForeground() {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
                startForeground(
                    NotificationHelper.SYNC_SERVICE_NOTIF_ID,
                    NotificationHelper.buildSyncForegroundNotification(this),
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_REMOTE_MESSAGING
                );
            } else {
                startForeground(
                    NotificationHelper.SYNC_SERVICE_NOTIF_ID,
                    NotificationHelper.buildSyncForegroundNotification(this)
                );
            }
        } catch (Exception ignored) {
            // Fallback safely if OS blocks foreground promotion
        }
    }

    private void registerNetworkWatcher() {
        connectivityManager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
        if (connectivityManager == null) return;

        networkCallback = new ConnectivityManager.NetworkCallback() {
            @Override
            public void onAvailable(Network network) {
                triggerPollSoon();
            }
        };

        try {
            connectivityManager.registerDefaultNetworkCallback(networkCallback);
        } catch (Exception ignored) {
            networkCallback = null;
        }
    }

    private void startPoller() {
        if (scheduler != null && !scheduler.isShutdown()) return;
        scheduler = Executors.newSingleThreadScheduledExecutor();
        scheduler.scheduleWithFixedDelay(
            this::pollPendingAlerts,
            2L,
            POLL_INTERVAL_SECONDS,
            TimeUnit.SECONDS
        );
    }

    private void triggerPollSoon() {
        if (scheduler != null && !scheduler.isShutdown()) {
            scheduler.execute(this::pollPendingAlerts);
        }
    }

    private boolean isNetworkConnected() {
        if (connectivityManager == null) return true;
        try {
            Network active = connectivityManager.getActiveNetwork();
            if (active == null) return false;
            NetworkCapabilities caps = connectivityManager.getNetworkCapabilities(active);
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Exception e) {
            return true;
        }
    }

    private void pollPendingAlerts() {
        if (!NotificationHelper.hasSession(this)) {
            stopSelf();
            return;
        }
        if (MainActivity.isAppInForeground) {
            // Foreground Socket.IO handles active chat toasts cleanly
            NotificationHelper.getPrefs(this)
                .edit()
                .putLong(NotificationHelper.KEY_LAST_SYNC, System.currentTimeMillis())
                .apply();
            return;
        }
        if (!isNetworkConnected()) return;
        if (!pollInFlight.compareAndSet(false, true)) return;

        HttpURLConnection conn = null;
        try {
            SharedPreferences prefs = NotificationHelper.getPrefs(this);
            String serverUrl = prefs.getString(NotificationHelper.KEY_SERVER_URL, "");
            String token = prefs.getString(NotificationHelper.KEY_AUTH_TOKEN, "");
            long since = prefs.getLong(
                NotificationHelper.KEY_LAST_SYNC,
                System.currentTimeMillis() - 60000L
            );

            if (TextUtils.isEmpty(serverUrl) || TextUtils.isEmpty(token)) return;

            String endpoint = serverUrl.replaceAll("/+$", "")
                + "/api/message/pending-alerts?since=" + since;

            URL url = new URL(endpoint);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(10000);
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setRequestProperty("Accept", "application/json");

            int code = conn.getResponseCode();
            if (code == 401 || code == 403) {
                return;
            }
            if (code < 200 || code >= 300) {
                return;
            }

            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
            }

            JSONObject json = new JSONObject(sb.toString());
            long serverTime = json.optLong("serverTime", System.currentTimeMillis());
            JSONArray alerts = json.optJSONArray("alerts");

            if (alerts != null) {
                for (int i = 0; i < alerts.length(); i++) {
                    JSONObject item = alerts.optJSONObject(i);
                    if (item == null) continue;
                    String msgId = item.optString("id", "");
                    String senderId = item.optString("senderId", "");
                    String title = item.optString("title", "Private Space");
                    String body = item.optString("body", "Sent you a private message");
                    boolean isCall = item.optBoolean("isCall", false);

                    NotificationHelper.showHeadsUpNotification(
                        this,
                        msgId,
                        title,
                        body,
                        senderId,
                        isCall
                    );
                }
            }

            prefs.edit().putLong(NotificationHelper.KEY_LAST_SYNC, serverTime).apply();
        } catch (Exception ignored) {
            // Render cold start or temporary network drop: retry silently on next cycle
        } finally {
            if (conn != null) {
                conn.disconnect();
            }
            pollInFlight.set(false);
        }
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        if (NotificationHelper.hasSession(this)) {
            try {
                Intent restartIntent = new Intent(getApplicationContext(), MessageSyncService.class);
                int flags = PendingIntent.FLAG_ONE_SHOT | PendingIntent.FLAG_IMMUTABLE;
                PendingIntent pi = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? PendingIntent.getForegroundService(getApplicationContext(), 1024, restartIntent, flags)
                    : PendingIntent.getService(getApplicationContext(), 1024, restartIntent, flags);
                AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
                if (am != null) {
                    am.set(
                        AlarmManager.ELAPSED_REALTIME_WAKEUP,
                        SystemClock.elapsedRealtime() + 3000L,
                        pi
                    );
                }
            } catch (Exception ignored) {
                // Ignore safely
            }
        }
        super.onTaskRemoved(rootIntent);
    }

    @Override
    public void onDestroy() {
        if (connectivityManager != null && networkCallback != null) {
            try {
                connectivityManager.unregisterNetworkCallback(networkCallback);
            } catch (Exception ignored) {
                // Ignore safely
            }
        }
        if (scheduler != null) {
            scheduler.shutdownNow();
            scheduler = null;
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
