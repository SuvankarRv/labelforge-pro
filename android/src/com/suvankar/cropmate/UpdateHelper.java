package com.suvankar.cropmate;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;

public class UpdateHelper {
    public static final String SITE_URL = "https://suvankarrv.github.io/labelforge-pro/";
    public static final String VERSION_URL = "https://suvankarrv.github.io/labelforge-pro/version.json";
    public static final String DEFAULT_APK_URL = "https://suvankarrv.github.io/labelforge-pro/downloads/CropMate.apk";
    public static final int CURRENT_APK_VERSION_CODE = 2;

    public static final String PREFS_NAME = "cropmate_prefs";
    public static final String KEY_LAST_WEB_VERSION = "last_web_version";
    public static final String KEY_LAST_NOTIFIED_APK = "last_notified_apk";
    public static final String KEY_LAST_CHECK_MS = "last_check_ms";

    public static final String CHANNEL_UPDATES = "cropmate_updates";
    public static final String CHANNEL_DOWNLOADS = "cropmate_downloads";
    public static final int NOTIF_ID_APK_UPDATE = 1001;
    public static final int NOTIF_ID_WEB_UPDATE = 1002;

    public static class UpdateResult {
        public final String webVersion;
        public final int apkVersionCode;
        public final String apkVersionName;
        public final String apkUrl;
        public final String releaseNotes;
        public final String detailsText;
        public final boolean hasApkUpdate;
        public final boolean hasWebUpdate;

        public UpdateResult(String webVersion, int apkVersionCode, String apkVersionName,
                            String apkUrl, String releaseNotes, String detailsText,
                            boolean hasApkUpdate, boolean hasWebUpdate) {
            this.webVersion = webVersion;
            this.apkVersionCode = apkVersionCode;
            this.apkVersionName = apkVersionName;
            this.apkUrl = apkUrl;
            this.releaseNotes = releaseNotes;
            this.detailsText = detailsText;
            this.hasApkUpdate = hasApkUpdate;
            this.hasWebUpdate = hasWebUpdate;
        }
    }

    public static void ensureChannels(Context ctx) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            NotificationChannel updates = new NotificationChannel(
                    CHANNEL_UPDATES,
                    "App Updates",
                    NotificationManager.IMPORTANCE_HIGH
            );
            updates.setDescription("Alerts when a new CropMate version or feature update is ready.");
            nm.createNotificationChannel(updates);

            NotificationChannel downloads = new NotificationChannel(
                    CHANNEL_DOWNLOADS,
                    "Saved PDFs",
                    NotificationManager.IMPORTANCE_DEFAULT
            );
            downloads.setDescription("Notifications when cropped shipping label PDFs are saved.");
            nm.createNotificationChannel(downloads);
        }
    }

    private static String formatChangelogDetails(JSONObject json, String fallbackNotes) {
        try {
            org.json.JSONArray cl = json.optJSONArray("changelog");
            if (cl == null || cl.length() == 0) return fallbackNotes;
            JSONObject latest = cl.optJSONObject(0);
            if (latest == null) return fallbackNotes;
            StringBuilder out = new StringBuilder();
            org.json.JSONArray added = latest.optJSONArray("added");
            if (added != null && added.length() > 0) {
                out.append("What's New:\n");
                for (int i = 0; i < Math.min(4, added.length()); i++) {
                    String s = added.optString(i, "").trim();
                    if (!s.isEmpty()) out.append("- ").append(s).append("\n");
                }
            }
            org.json.JSONArray fixed = latest.optJSONArray("fixed");
            if (fixed != null && fixed.length() > 0) {
                if (out.length() > 0) out.append("\n");
                out.append("What's Fixed:\n");
                for (int i = 0; i < Math.min(4, fixed.length()); i++) {
                    String s = fixed.optString(i, "").trim();
                    if (!s.isEmpty()) out.append("- ").append(s).append("\n");
                }
            }
            String built = out.toString().trim();
            return built.isEmpty() ? fallbackNotes : built;
        } catch (Exception e) {
            return fallbackNotes;
        }
    }

    public static UpdateResult checkForUpdates(Context ctx, boolean sendNotifications) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(VERSION_URL + "?t=" + System.currentTimeMillis());
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(8000);
            conn.setUseCaches(false);
            if (conn.getResponseCode() != 200) return null;

            BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), "UTF-8"));
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) sb.append(line);
            br.close();

            JSONObject json = new JSONObject(sb.toString());
            String webVersion = json.optString("webVersion", "").trim();
            int apkCode = json.optInt("apkVersionCode", CURRENT_APK_VERSION_CODE);
            String apkName = json.optString("apkVersionName", webVersion);
            String apkUrl = json.optString("apkUrl", DEFAULT_APK_URL);
            String notes = json.optString("releaseNotes", "New features and improvements are ready.");
            String detailsText = formatChangelogDetails(json, notes);

            SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String lastWeb = prefs.getString(KEY_LAST_WEB_VERSION, "");
            int lastNotifiedApk = prefs.getInt(KEY_LAST_NOTIFIED_APK, 0);

            boolean hasApkUpdate = apkCode > CURRENT_APK_VERSION_CODE;
            boolean hasWebUpdate = !webVersion.isEmpty() && !lastWeb.isEmpty() && !webVersion.equals(lastWeb);

            SharedPreferences.Editor ed = prefs.edit();
            ed.putLong(KEY_LAST_CHECK_MS, System.currentTimeMillis());
            if (!webVersion.isEmpty()) ed.putString(KEY_LAST_WEB_VERSION, webVersion);
            ed.apply();

            if (sendNotifications) {
                if (hasApkUpdate && apkCode > lastNotifiedApk) {
                    showUpdateNotification(
                            ctx,
                            NOTIF_ID_APK_UPDATE,
                            "Update your app — CropMate v" + apkName,
                            detailsText,
                            apkUrl,
                            true
                    );
                    prefs.edit().putInt(KEY_LAST_NOTIFIED_APK, apkCode).apply();
                } else if (hasWebUpdate) {
                    showUpdateNotification(
                            ctx,
                            NOTIF_ID_WEB_UPDATE,
                            "CropMate Updated — v" + webVersion,
                            detailsText,
                            null,
                            false
                    );
                }
            }

            return new UpdateResult(webVersion, apkCode, apkName, apkUrl, notes, detailsText, hasApkUpdate, hasWebUpdate);
        } catch (Exception ignored) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    public static void showUpdateNotification(Context ctx, int notifId, String title, String body,
                                              String externalUrl, boolean isApk) {
        try {
            ensureChannels(ctx);
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;

            Intent intent;
            if (isApk && externalUrl != null && !externalUrl.isEmpty()) {
                intent = new Intent(Intent.ACTION_VIEW, Uri.parse(externalUrl));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            } else {
                intent = new Intent(ctx, MainActivity.class);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                intent.putExtra("force_refresh", true);
            }

            int flags = PendingIntent.FLAG_UPDATE_CURRENT;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                flags |= PendingIntent.FLAG_IMMUTABLE;
            }
            PendingIntent pi = PendingIntent.getActivity(ctx, notifId, intent, flags);

            Notification.Builder b = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                    ? new Notification.Builder(ctx, CHANNEL_UPDATES)
                    : new Notification.Builder(ctx);

            b.setSmallIcon(R.mipmap.ic_launcher)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setStyle(new Notification.BigTextStyle().bigText(body))
                    .setContentIntent(pi)
                    .setAutoCancel(true);

            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
                b.setPriority(Notification.PRIORITY_HIGH);
            }
            nm.notify(notifId, b.build());
        } catch (SecurityException ignored) {
            // POST_NOTIFICATIONS denied by user
        }
    }
}
