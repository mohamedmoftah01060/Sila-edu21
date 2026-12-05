package com.sila.edu;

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
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONArray;
import org.json.JSONObject;

public final class SilaNotificationHelper {

    public static final String CHANNEL_ID = "sila_alerts_high";
    public static final String PREFS_NAME = "sila_notif_prefs";
    public static final String KEY_UID = "uid";
    public static final String KEY_REFRESH_TOKEN = "refresh_token";
    public static final String KEY_API_KEY = "api_key";
    public static final String KEY_PROJECT_ID = "project_id";
    public static final String KEY_DATABASE_ID = "database_id";
    public static final String KEY_LANG = "lang";
    public static final String KEY_SEEN_IDS = "seen_ids";
    public static final String KEY_FCM_TOKEN = "fcm_token";

    public static final String EXTRA_SECTION = "sila_section";
    public static final String EXTRA_RELATED_ID = "sila_related_id";
    public static final String EXTRA_TYPE = "sila_type";

    private SilaNotificationHelper() {}

    public static void saveFcmToken(Context context, String token) {
        if (context == null || token == null || token.trim().isEmpty()) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putString(KEY_FCM_TOKEN, token.trim()).apply();
    }

    public static String getSavedFcmToken(Context context) {
        if (context == null) return "";
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String token = prefs.getString(KEY_FCM_TOKEN, "");
        return token != null ? token : "";
    }

    public static boolean hasNotificationPermission(Context context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED;
        }
        return NotificationManagerCompat.from(context).areNotificationsEnabled();
    }

    public static void ensureNotificationChannel(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null) return;

        if (nm.getNotificationChannel(CHANNEL_ID) != null) return;

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String lang = prefs.getString(KEY_LANG, "ar");
        String channelName = "ar".equals(lang)
            ? "إشعارات وتنبيهات صلة"
            : "Sila Notifications & Alerts";
        String channelDesc = "ar".equals(lang)
            ? "تنبيهات تعليقات الإعلانات، الدردشات، الحجوزات، والتقييمات"
            : "Instant alerts for listing comments, chats, bookings, and updates";

        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            channelName,
            NotificationManager.IMPORTANCE_HIGH
        );
        channel.setDescription(channelDesc);
        channel.enableLights(true);
        channel.setLightColor(Color.rgb(15, 118, 110));
        channel.enableVibration(true);
        channel.setVibrationPattern(new long[] { 0, 220, 120, 220 });
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        channel.setShowBadge(true);

        AudioAttributes audioAttrs = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();
        channel.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION), audioAttrs);

        nm.createNotificationChannel(channel);
    }

    public static void saveSession(
        Context context,
        String uid,
        String refreshToken,
        String apiKey,
        String projectId,
        String databaseId,
        String lang
    ) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_UID, uid)
            .putString(KEY_REFRESH_TOKEN, refreshToken)
            .putString(KEY_API_KEY, apiKey)
            .putString(KEY_PROJECT_ID, projectId)
            .putString(KEY_DATABASE_ID, databaseId)
            .putString(KEY_LANG, lang != null ? lang : "ar")
            .apply();
        ensureNotificationChannel(context);
    }

    public static void clearSession(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().clear().apply();
    }

    public static boolean hasSavedSession(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String uid = prefs.getString(KEY_UID, "");
        String rt = prefs.getString(KEY_REFRESH_TOKEN, "");
        return uid != null && !uid.isEmpty() && rt != null && !rt.isEmpty();
    }

    public static Set<String> getSeenIds(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        Set<String> stored = prefs.getStringSet(KEY_SEEN_IDS, null);
        return stored != null ? new HashSet<>(stored) : new HashSet<>();
    }

    public static void markSeenIds(Context context, Set<String> newIds) {
        if (newIds == null || newIds.isEmpty()) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        Set<String> merged = getSeenIds(context);
        merged.addAll(newIds);
        if (merged.size() > 250) {
            Set<String> trimmed = new HashSet<>();
            int count = 0;
            for (String s : merged) {
                trimmed.add(s);
                count++;
                if (count >= 250) break;
            }
            merged = trimmed;
        }
        prefs.edit().putStringSet(KEY_SEEN_IDS, merged).apply();
    }

    public static void showNotification(
        Context context,
        String id,
        String title,
        String body,
        String section,
        String relatedId,
        String type
    ) {
        if (!hasNotificationPermission(context)) return;
        ensureNotificationChannel(context);

        Intent launchIntent = new Intent(context, MainActivity.class);
        launchIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        if (section != null && !section.isEmpty()) {
            launchIntent.putExtra(EXTRA_SECTION, section);
        }
        if (relatedId != null && !relatedId.isEmpty()) {
            launchIntent.putExtra(EXTRA_RELATED_ID, relatedId);
        }
        if (type != null && !type.isEmpty()) {
            launchIntent.putExtra(EXTRA_TYPE, type);
        }

        int notifIntId = id != null && !id.isEmpty()
            ? (id.hashCode() & 0x7fffffff)
            : (int) (System.currentTimeMillis() & 0x7fffffff);

        PendingIntent pendingIntent = PendingIntent.getActivity(
            context,
            notifIntId,
            launchIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_sila)
            .setLargeIcon(BitmapFactory.decodeResource(context.getResources(), R.mipmap.ic_launcher))
            .setColor(Color.rgb(4, 50, 59))
            .setContentTitle(title != null && !title.isEmpty() ? title : "Sila · صلة")
            .setContentText(body != null ? body : "")
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body != null ? body : ""))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setCategory(NotificationCompat.CATEGORY_MESSAGE)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setDefaults(NotificationCompat.DEFAULT_ALL)
            .setContentIntent(pendingIntent);

        try {
            NotificationManagerCompat.from(context).notify(notifIntId, builder.build());
        } catch (SecurityException ignored) {
            // Permission revoked mid-flight
        }
    }

    public static void fetchAndNotifyUnread(Context context) {
        if (!hasNotificationPermission(context)) return;

        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String uid = prefs.getString(KEY_UID, "");
        String refreshToken = prefs.getString(KEY_REFRESH_TOKEN, "");
        String apiKey = prefs.getString(KEY_API_KEY, "");
        String projectId = prefs.getString(KEY_PROJECT_ID, "");
        String databaseId = prefs.getString(KEY_DATABASE_ID, "(default)");

        if (
            uid == null || uid.isEmpty() ||
            refreshToken == null || refreshToken.isEmpty() ||
            apiKey == null || apiKey.isEmpty() ||
            projectId == null || projectId.isEmpty()
        ) {
            return;
        }

        try {
            String[] tokens = exchangeRefreshToken(apiKey, refreshToken);
            if (tokens == null || tokens[0] == null || tokens[0].isEmpty()) return;

            String idToken = tokens[0];
            String nextRefreshToken = tokens[1];
            if (nextRefreshToken != null && !nextRefreshToken.isEmpty() && !nextRefreshToken.equals(refreshToken)) {
                prefs.edit().putString(KEY_REFRESH_TOKEN, nextRefreshToken).apply();
            }

            String endpoint = "https://firestore.googleapis.com/v1/projects/"
                + URLEncoder.encode(projectId, "UTF-8")
                + "/databases/"
                + URLEncoder.encode(databaseId != null && !databaseId.isEmpty() ? databaseId : "(default)", "UTF-8")
                + "/documents:runQuery";

            JSONObject uidFilter = new JSONObject()
                .put("fieldFilter", new JSONObject()
                    .put("field", new JSONObject().put("fieldPath", "recipient_id"))
                    .put("op", "EQUAL")
                    .put("value", new JSONObject().put("stringValue", uid)));

            JSONObject readFilter = new JSONObject()
                .put("fieldFilter", new JSONObject()
                    .put("field", new JSONObject().put("fieldPath", "is_read"))
                    .put("op", "EQUAL")
                    .put("value", new JSONObject().put("booleanValue", false)));

            JSONArray filters = new JSONArray().put(uidFilter).put(readFilter);
            JSONObject structuredQuery = new JSONObject()
                .put("from", new JSONArray().put(new JSONObject().put("collectionId", "notifications")))
                .put("where", new JSONObject()
                    .put("compositeFilter", new JSONObject()
                        .put("op", "AND")
                        .put("filters", filters)))
                .put("limit", 15);

            JSONObject payload = new JSONObject().put("structuredQuery", structuredQuery);

            HttpURLConnection conn = (HttpURLConnection) new URL(endpoint).openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(12000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            conn.setRequestProperty("Authorization", "Bearer " + idToken);

            try (OutputStream os = conn.getOutputStream()) {
                os.write(payload.toString().getBytes(StandardCharsets.UTF_8));
            }

            if (conn.getResponseCode() < 200 || conn.getResponseCode() >= 300) {
                conn.disconnect();
                return;
            }

            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while ((line = br.readLine()) != null) {
                    sb.append(line);
                }
            }
            conn.disconnect();

            JSONArray rows = new JSONArray(sb.toString());
            Set<String> seenIds = getSeenIds(context);
            Set<String> newlyShown = new HashSet<>();

            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.optJSONObject(i);
                if (row == null) continue;
                JSONObject document = row.optJSONObject("document");
                if (document == null) continue;

                String docName = document.optString("name", "");
                String[] parts = docName.split("/");
                String docId = parts.length > 0 ? parts[parts.length - 1] : "";
                if (docId.isEmpty() || seenIds.contains(docId)) continue;

                JSONObject fields = document.optJSONObject("fields");
                if (fields == null) continue;

                String title = readStringField(fields, "title", "Sila · صلة");
                String body = readStringField(fields, "body", "");
                String section = readStringField(fields, "target_section", "workspace");
                String relatedId = readStringField(fields, "related_id", "");
                String type = readStringField(fields, "type", "general");

                showNotification(context, docId, title, body, section, relatedId, type);
                newlyShown.add(docId);
                if (newlyShown.size() >= 5) break;
            }

            if (!newlyShown.isEmpty()) {
                markSeenIds(context, newlyShown);
            }
        } catch (Exception ignored) {
            // Silently skip transient background network errors
        }
    }

    private static String[] exchangeRefreshToken(String apiKey, String refreshToken) {
        try {
            URL url = new URL(
                "https://securetoken.googleapis.com/v1/token?key=" + URLEncoder.encode(apiKey, "UTF-8")
            );
            HttpURLConnection conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(12000);
            conn.setReadTimeout(12000);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/x-www-form-urlencoded");

            String body = "grant_type=refresh_token&refresh_token=" + URLEncoder.encode(refreshToken, "UTF-8");
            try (OutputStream os = conn.getOutputStream()) {
                os.write(body.getBytes(StandardCharsets.UTF_8));
            }

            if (conn.getResponseCode() < 200 || conn.getResponseCode() >= 300) {
                conn.disconnect();
                return null;
            }

            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(
                new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8)
            )) {
                String line;
                while ((line = br.readLine()) != null) {
                    sb.append(line);
                }
            }
            conn.disconnect();

            JSONObject json = new JSONObject(sb.toString());
            return new String[] {
                json.optString("id_token", ""),
                json.optString("refresh_token", refreshToken)
            };
        } catch (Exception e) {
            return null;
        }
    }

    private static String readStringField(JSONObject fields, String key, String fallback) {
        JSONObject field = fields.optJSONObject(key);
        if (field == null) return fallback;
        String val = field.optString("stringValue", "");
        return val.isEmpty() ? fallback : val;
    }
}
