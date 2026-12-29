package com.privatespace.app;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.text.TextUtils;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;

public final class NotificationHelper {

    public static final String PREFS_NAME = "ps_notif_prefs";
    public static final String KEY_SERVER_URL = "server_url";
    public static final String KEY_AUTH_TOKEN = "auth_token";
    public static final String KEY_USER_ID = "user_id";
    public static final String KEY_MUTED = "muted";
    public static final String KEY_LAST_SYNC = "last_sync_ts";
    private static final String KEY_SEEN_IDS = "seen_ids";

    public static final String MESSAGES_CHANNEL_ID = "ps_messages_channel_v1";
    public static final String SYNC_CHANNEL_ID = "ps_sync_channel_v1";
    public static final int SYNC_SERVICE_NOTIF_ID = 9001;
    public static final String EXTRA_OPEN_SENDER_ID = "openSenderId";

    private static final Object SEEN_LOCK = new Object();

    private NotificationHelper() {}

    public static SharedPreferences getPrefs(Context context) {
        return context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    public static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;

        if (nm.getNotificationChannel(MESSAGES_CHANNEL_ID) == null) {
            Uri soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .build();

            NotificationChannel msgChannel = new NotificationChannel(
                MESSAGES_CHANNEL_ID,
                "Messages & Calls",
                NotificationManager.IMPORTANCE_HIGH
            );
            msgChannel.setDescription("Heads-up alerts for incoming messages and calls");
            msgChannel.enableLights(true);
            msgChannel.enableVibration(true);
            msgChannel.setVibrationPattern(new long[]{0, 220, 120, 220});
            msgChannel.setSound(soundUri, attrs);
            msgChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            nm.createNotificationChannel(msgChannel);
        }

        if (nm.getNotificationChannel(SYNC_CHANNEL_ID) == null) {
            NotificationChannel syncChannel = new NotificationChannel(
                SYNC_CHANNEL_ID,
                "Background Message Connection",
                NotificationManager.IMPORTANCE_MIN
            );
            syncChannel.setDescription("Keeps Private Space ready for incoming message notifications");
            syncChannel.setSound(null, null);
            syncChannel.enableVibration(false);
            syncChannel.setShowBadge(false);
            nm.createNotificationChannel(syncChannel);
        }
    }

    public static boolean hasNotificationPermission(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            return true;
        }
        return ContextCompat.checkSelfPermission(
            context,
            Manifest.permission.POST_NOTIFICATIONS
        ) == PackageManager.PERMISSION_GRANTED;
    }

    public static boolean hasSession(Context context) {
        SharedPreferences prefs = getPrefs(context);
        String url = prefs.getString(KEY_SERVER_URL, "");
        String token = prefs.getString(KEY_AUTH_TOKEN, "");
        return !TextUtils.isEmpty(url) && !TextUtils.isEmpty(token);
    }

    public static boolean isMuted(Context context) {
        return getPrefs(context).getBoolean(KEY_MUTED, false);
    }

    public static void saveSession(Context context, String serverUrl, String token, String userId) {
        SharedPreferences prefs = getPrefs(context);
        long existingSync = prefs.getLong(KEY_LAST_SYNC, 0L);
        SharedPreferences.Editor editor = prefs.edit()
            .putString(KEY_SERVER_URL, serverUrl != null ? serverUrl.trim() : "")
            .putString(KEY_AUTH_TOKEN, token != null ? token.trim() : "")
            .putString(KEY_USER_ID, userId != null ? userId.trim() : "");

        if (existingSync <= 0L) {
            editor.putLong(KEY_LAST_SYNC, System.currentTimeMillis() - 15000L);
        }
        editor.apply();
    }

    public static void clearSession(Context context) {
        getPrefs(context)
            .edit()
            .remove(KEY_AUTH_TOKEN)
            .remove(KEY_USER_ID)
            .remove(KEY_SEEN_IDS)
            .apply();
    }

    public static Notification buildSyncForegroundNotification(Context context) {
        ensureChannels(context);

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent pi = PendingIntent.getActivity(
            context,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        return new NotificationCompat.Builder(context, SYNC_CHANNEL_ID)
            .setSmallIcon(android.R.drawable.stat_notify_chat)
            .setContentTitle("Private Space")
            .setContentText("Connected for instant message alerts")
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setSilent(true)
            .setOngoing(true)
            .setShowWhen(false)
            .setContentIntent(pi)
            .build();
    }

    public static void startSyncService(Context context) {
        if (!hasSession(context)) return;

        Intent serviceIntent = new Intent(context.getApplicationContext(), MessageSyncService.class);
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                ContextCompat.startForegroundService(context.getApplicationContext(), serviceIntent);
            } else {
                context.getApplicationContext().startService(serviceIntent);
            }
        } catch (Exception ignored) {
            // Android 12+ background start restrictions if triggered outside foreground
        }
    }

    public static void stopSyncService(Context context) {
        try {
            Intent serviceIntent = new Intent(context.getApplicationContext(), MessageSyncService.class);
            context.getApplicationContext().stopService(serviceIntent);
        } catch (Exception ignored) {
            // Ignore safely
        }
    }

    public static boolean markSeenIfNew(Context context, String msgId) {
        if (TextUtils.isEmpty(msgId)) return true;

        synchronized (SEEN_LOCK) {
            SharedPreferences prefs = getPrefs(context);
            String raw = prefs.getString(KEY_SEEN_IDS, "");
            Set<String> set = new LinkedHashSet<>();
            if (!TextUtils.isEmpty(raw)) {
                set.addAll(Arrays.asList(raw.split(",")));
            }
            if (set.contains(msgId)) {
                return false;
            }
            set.add(msgId);
            List<String> list = new ArrayList<>(set);
            if (list.size() > 50) {
                list = list.subList(list.size() - 50, list.size());
            }
            prefs.edit().putString(KEY_SEEN_IDS, TextUtils.join(",", list)).apply();
            return true;
        }
    }

    public static void showHeadsUpNotification(
        Context context,
        String messageId,
        String title,
        String body,
        String senderId,
        boolean isCall
    ) {
        if (isMuted(context)) return;
        if (!hasNotificationPermission(context)) return;
        if (!markSeenIfNew(context, messageId)) return;

        ensureChannels(context);

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (!TextUtils.isEmpty(senderId)) {
            openIntent.putExtra(EXTRA_OPEN_SENDER_ID, senderId);
        }

        int requestCode = !TextUtils.isEmpty(senderId) ? senderId.hashCode() : (int) System.currentTimeMillis();
        PendingIntent contentIntent = PendingIntent.getActivity(
            context,
            requestCode,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String safeTitle = !TextUtils.isEmpty(title) ? title : "Private Space";
        String safeBody = !TextUtils.isEmpty(body) ? body : "New notification";

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, MESSAGES_CHANNEL_ID)
            .setSmallIcon(isCall ? android.R.drawable.sym_call_incoming : android.R.drawable.stat_notify_chat)
            .setLargeIcon(BitmapFactory.decodeResource(context.getResources(), R.mipmap.ic_launcher))
            .setColor(0xFFF43F5E)
            .setContentTitle(safeTitle)
            .setContentText(safeBody)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(safeBody))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(isCall ? NotificationCompat.CATEGORY_CALL : NotificationCompat.CATEGORY_MESSAGE)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(contentIntent);

        int notifId = !TextUtils.isEmpty(senderId)
            ? Math.abs(senderId.hashCode()) % 100000 + 1000
            : (int) (System.currentTimeMillis() % 100000) + 1000;

        try {
            NotificationManagerCompat.from(context).notify(notifId, builder.build());
        } catch (SecurityException ignored) {
            // POST_NOTIFICATIONS revoked by user
        }
    }
}
