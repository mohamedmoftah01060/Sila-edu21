package com.sila.edu;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.firebase.messaging.FirebaseMessaging;
import java.lang.ref.WeakReference;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

@CapacitorPlugin(
    name = "SilaNotifications",
    permissions = {
        @Permission(
            strings = { Manifest.permission.POST_NOTIFICATIONS },
            alias = "notifications"
        ),
        @Permission(
            strings = { Manifest.permission.CAMERA },
            alias = "camera"
        ),
        @Permission(
            strings = { Manifest.permission.RECORD_AUDIO },
            alias = "microphone"
        ),
        @Permission(
            strings = { Manifest.permission.READ_MEDIA_IMAGES },
            alias = "mediaImages"
        ),
        @Permission(
            strings = { Manifest.permission.READ_EXTERNAL_STORAGE },
            alias = "storageLegacy"
        )
    }
)
public class SilaNotificationsPlugin extends Plugin {

    private static final String KEY_INITIAL_PERMS_PROMPTED = "initial_perms_prompted_v1";
    private static WeakReference<SilaNotificationsPlugin> activeInstanceRef = new WeakReference<>(null);
    private JSObject pendingTapNavigation = null;

    @Override
    public void load() {
        super.load();
        activeInstanceRef = new WeakReference<>(this);
        SilaNotificationHelper.ensureNotificationChannel(getContext());
        Intent launchIntent = getActivity() != null ? getActivity().getIntent() : null;
        captureTapIntent(launchIntent, false);
        refreshNativeFcmTokenAsync();
    }

    @Override
    protected void handleOnDestroy() {
        SilaNotificationsPlugin current = activeInstanceRef.get();
        if (current == this) {
            activeInstanceRef.clear();
        }
        super.handleOnDestroy();
    }

    public static void emitFcmToken(String token) {
        if (token == null || token.trim().isEmpty()) return;
        SilaNotificationsPlugin plugin = activeInstanceRef.get();
        if (plugin == null) return;
        JSObject payload = new JSObject();
        payload.put("token", token.trim());
        plugin.notifyListeners("fcmTokenReceived", payload, true);
    }

    private void refreshNativeFcmTokenAsync() {
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (task.isSuccessful()) {
                    String token = task.getResult();
                    if (token != null && !token.trim().isEmpty()) {
                        SilaNotificationHelper.saveFcmToken(getContext(), token);
                    }
                }
            });
        } catch (Exception | LinkageError ignored) {
            // FirebaseMessaging unavailable when google-services.json is absent in local builds
        }
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        captureTapIntent(intent, true);
    }

    private void captureTapIntent(Intent intent, boolean notifyNow) {
        if (intent == null) return;
        String section = intent.getStringExtra(SilaNotificationHelper.EXTRA_SECTION);
        String relatedId = intent.getStringExtra(SilaNotificationHelper.EXTRA_RELATED_ID);
        String type = intent.getStringExtra(SilaNotificationHelper.EXTRA_TYPE);

        if ((section == null || section.isEmpty()) && (relatedId == null || relatedId.isEmpty())) {
            return;
        }

        JSObject payload = new JSObject();
        payload.put("section", section != null ? section : "workspace");
        payload.put("relatedId", relatedId != null ? relatedId : "");
        payload.put("type", type != null ? type : "general");
        pendingTapNavigation = payload;

        intent.removeExtra(SilaNotificationHelper.EXTRA_SECTION);
        intent.removeExtra(SilaNotificationHelper.EXTRA_RELATED_ID);
        intent.removeExtra(SilaNotificationHelper.EXTRA_TYPE);

        if (notifyNow) {
            notifyListeners("notificationTapped", payload, true);
        }
    }

    private String resolveSinglePermissionState(String manifestPermission, String alias) {
        if (ContextCompat.checkSelfPermission(getContext(), manifestPermission) == PackageManager.PERMISSION_GRANTED) {
            return "granted";
        }
        PermissionState state = getPermissionState(alias);
        if (state == PermissionState.GRANTED) {
            return "granted";
        }
        if (state == PermissionState.DENIED) {
            return "denied";
        }
        return "default";
    }

    private JSObject buildStatusObject() {
        JSObject ret = new JSObject();
        boolean granted = SilaNotificationHelper.hasNotificationPermission(getContext());
        String permissionStatus;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            PermissionState state = getPermissionState("notifications");
            if (granted || state == PermissionState.GRANTED) {
                permissionStatus = "granted";
            } else if (state == PermissionState.DENIED) {
                permissionStatus = "denied";
            } else {
                permissionStatus = "default";
            }
        } else {
            permissionStatus = granted ? "granted" : "denied";
        }

        ret.put("supported", true);
        ret.put("platform", "android");
        ret.put("permission", permissionStatus);
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        return ret;
    }

    private JSObject buildAllPermissionsStatusObject() {
        JSObject ret = buildStatusObject();
        String notifStatus = ret.optString("permission", "default");
        String cameraStatus = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? resolveSinglePermissionState(Manifest.permission.CAMERA, "camera")
            : "granted";
        String micStatus = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? resolveSinglePermissionState(Manifest.permission.RECORD_AUDIO, "microphone")
            : "granted";

        String mediaStatus;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            mediaStatus = resolveSinglePermissionState(Manifest.permission.READ_MEDIA_IMAGES, "mediaImages");
        } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            mediaStatus = resolveSinglePermissionState(Manifest.permission.READ_EXTERNAL_STORAGE, "storageLegacy");
        } else {
            mediaStatus = "granted";
        }

        SharedPreferences prefs = getContext().getSharedPreferences(SilaNotificationHelper.PREFS_NAME, Context.MODE_PRIVATE);
        boolean initialPromptCompleted = prefs.getBoolean(KEY_INITIAL_PERMS_PROMPTED, false);
        boolean allCoreGranted =
            "granted".equals(notifStatus)
                && "granted".equals(cameraStatus)
                && "granted".equals(micStatus)
                && "granted".equals(mediaStatus);

        ret.put("notifications", notifStatus);
        ret.put("camera", cameraStatus);
        ret.put("microphone", micStatus);
        ret.put("media", mediaStatus);
        ret.put("allCoreGranted", allCoreGranted);
        ret.put("initialPromptCompleted", initialPromptCompleted);
        return ret;
    }

    private void markInitialPromptStored() {
        SharedPreferences prefs = getContext().getSharedPreferences(SilaNotificationHelper.PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit().putBoolean(KEY_INITIAL_PERMS_PROMPTED, true).apply();
    }

    @PluginMethod
    public void checkStatus(PluginCall call) {
        call.resolve(buildStatusObject());
    }

    @PluginMethod
    public void checkAllPermissionsStatus(PluginCall call) {
        call.resolve(buildAllPermissionsStatusObject());
    }

    @PluginMethod
    public void markInitialPermissionsPrompted(PluginCall call) {
        markInitialPromptStored();
        call.resolve(buildAllPermissionsStatusObject());
    }

    @PluginMethod
    public void requestAllRequiredPermissions(PluginCall call) {
        SilaNotificationHelper.ensureNotificationChannel(getContext());
        markInitialPromptStored();

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) {
            call.resolve(buildAllPermissionsStatusObject());
            return;
        }

        List<String> aliases = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (!SilaNotificationHelper.hasNotificationPermission(getContext())) {
                aliases.add("notifications");
            }
            if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_MEDIA_IMAGES) != PackageManager.PERMISSION_GRANTED) {
                aliases.add("mediaImages");
            }
        } else {
            if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.READ_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                aliases.add("storageLegacy");
            }
        }

        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            aliases.add("camera");
        }
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            aliases.add("microphone");
        }

        if (aliases.isEmpty()) {
            call.resolve(buildAllPermissionsStatusObject());
            return;
        }

        requestPermissionForAliases(aliases.toArray(new String[0]), call, "allRequiredPermsCallback");
    }

    @PermissionCallback
    private void allRequiredPermsCallback(PluginCall call) {
        if (SilaNotificationHelper.hasNotificationPermission(getContext())
            && SilaNotificationHelper.hasSavedSession(getContext())) {
            SilaNotificationWorker.schedulePeriodic(getContext());
        }
        call.resolve(buildAllPermissionsStatusObject());
    }

    @PluginMethod
    public void requestNotificationPermission(PluginCall call) {
        SilaNotificationHelper.ensureNotificationChannel(getContext());
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) {
            call.resolve(buildStatusObject());
            return;
        }
        if (SilaNotificationHelper.hasNotificationPermission(getContext())) {
            call.resolve(buildStatusObject());
            return;
        }
        requestPermissionForAlias("notifications", call, "notificationsPermsCallback");
    }

    @PermissionCallback
    private void notificationsPermsCallback(PluginCall call) {
        if (SilaNotificationHelper.hasNotificationPermission(getContext())
            && SilaNotificationHelper.hasSavedSession(getContext())) {
            SilaNotificationWorker.schedulePeriodic(getContext());
        }
        call.resolve(buildStatusObject());
    }

    @PluginMethod
    public void showLocalNotification(PluginCall call) {
        String id = call.getString("id", "");
        String title = call.getString("title", "Sila · صلة");
        String body = call.getString("body", "");
        String section = call.getString("section", "workspace");
        String relatedId = call.getString("relatedId", "");
        String type = call.getString("type", "general");

        SilaNotificationHelper.showNotification(
            getContext(),
            id,
            title,
            body,
            section,
            relatedId,
            type
        );
        call.resolve();
    }

    @PluginMethod
    public void saveBackgroundSession(PluginCall call) {
        String uid = call.getString("uid", "");
        String refreshToken = call.getString("refreshToken", "");
        String apiKey = call.getString("apiKey", "");
        String projectId = call.getString("projectId", "");
        String databaseId = call.getString("databaseId", "(default)");
        String lang = call.getString("lang", "ar");

        if (uid.isEmpty() || refreshToken.isEmpty() || apiKey.isEmpty() || projectId.isEmpty()) {
            call.resolve();
            return;
        }

        SilaNotificationHelper.saveSession(
            getContext(),
            uid,
            refreshToken,
            apiKey,
            projectId,
            databaseId,
            lang
        );
        SilaNotificationWorker.schedulePeriodic(getContext());
        call.resolve();
    }

    @PluginMethod
    public void clearBackgroundSession(PluginCall call) {
        SilaNotificationHelper.clearSession(getContext());
        SilaNotificationWorker.cancelAll(getContext());
        call.resolve();
    }

    @PluginMethod
    public void markSeenIds(PluginCall call) {
        JSArray arr = call.getArray("ids");
        if (arr != null) {
            Set<String> ids = new HashSet<>();
            for (int i = 0; i < arr.length(); i++) {
                String val = arr.optString(i, "");
                if (!val.isEmpty()) ids.add(val);
            }
            SilaNotificationHelper.markSeenIds(getContext(), ids);
        }
        call.resolve();
    }

    @PluginMethod
    public void syncNow(PluginCall call) {
        SilaNotificationWorker.scheduleImmediate(getContext());
        call.resolve();
    }

    @PluginMethod
    public void getFcmToken(PluginCall call) {
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                JSObject res = new JSObject();
                if (task.isSuccessful() && task.getResult() != null && !task.getResult().trim().isEmpty()) {
                    String token = task.getResult().trim();
                    SilaNotificationHelper.saveFcmToken(getContext(), token);
                    res.put("token", token);
                } else {
                    res.put("token", SilaNotificationHelper.getSavedFcmToken(getContext()));
                }
                call.resolve(res);
            });
        } catch (Exception | LinkageError ignored) {
            JSObject res = new JSObject();
            res.put("token", SilaNotificationHelper.getSavedFcmToken(getContext()));
            call.resolve(res);
        }
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        if (getActivity() != null) {
            try {
                Intent intent = new Intent();
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    intent.setAction(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                    intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
                } else {
                    intent.setAction(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    intent.setData(Uri.parse("package:" + getContext().getPackageName()));
                }
                getActivity().startActivity(intent);
            } catch (Exception ignored) {
                openAppDetailsSettings();
            }
        }
        call.resolve();
    }

    @PluginMethod
    public void openAppPermissionsSettings(PluginCall call) {
        openAppDetailsSettings();
        call.resolve();
    }

    private void openAppDetailsSettings() {
        if (getActivity() == null) return;
        try {
            Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            fallback.setData(Uri.parse("package:" + getContext().getPackageName()));
            getActivity().startActivity(fallback);
        } catch (Exception ignored) {}
    }

    @PluginMethod
    public void getPendingTapNavigation(PluginCall call) {
        JSObject res = new JSObject();
        if (pendingTapNavigation != null) {
            res.put("hasNavigation", true);
            res.put("section", pendingTapNavigation.optString("section", "workspace"));
            res.put("relatedId", pendingTapNavigation.optString("relatedId", ""));
            res.put("type", pendingTapNavigation.optString("type", "general"));
            pendingTapNavigation = null;
        } else {
            res.put("hasNavigation", false);
        }
        call.resolve(res);
    }
}
