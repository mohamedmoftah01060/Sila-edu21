package com.sila.edu;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.KeyFactory;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.PublicKey;
import java.security.Signature;
import java.security.spec.X509EncodedKeySpec;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

@CapacitorPlugin(name = "SilaDeltaUpdate")
public class SilaDeltaUpdatePlugin extends Plugin {

    private static final String PREFS_NAME = "SilaDeltaPrefs";
    private static final String KEY_ACTIVE_PATH = "activePath";
    private static final String KEY_ACTIVE_BUILD_ID = "activeBuildId";
    private static final String KEY_BACKUP_PATH = "backupPath";
    private static final String KEY_BACKUP_BUILD_ID = "backupBuildId";
    private static final String KEY_PENDING_VERIFICATION = "pendingVerification";
    private static final String KEY_BOOT_ATTEMPTS = "bootAttempts";
    private static final String KEY_ROLLBACK_BUILD_ID = "lastRollbackBuildId";
    private static final String KEY_ROLLBACK_REASON = "lastRollbackReason";
    private static final String KEY_ROLLBACK_AT = "lastRollbackAt";

    private static final String CAP_WEBVIEW_PREFS = "CapWebViewSettings";
    private static final String CAP_SERVER_PATH = "serverBasePath";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

    /**
     * Runs before BridgeActivity.onCreate() so if a newly applied OTA delta bundle failed
     * to mark itself healthy on prior launch, Capacitor boots straight back into the backup
     * bundle or bundled APK assets and records the rollback reason.
     */
    public static void verifyPendingBootBeforeBridgeInit(Context context) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean pending = prefs.getBoolean(KEY_PENDING_VERIFICATION, false);
        if (!pending) return;

        int attempts = prefs.getInt(KEY_BOOT_ATTEMPTS, 0) + 1;
        if (attempts <= 1) {
            prefs.edit().putInt(KEY_BOOT_ATTEMPTS, attempts).apply();
            return;
        }

        String failedBuildId = prefs.getString(KEY_ACTIVE_BUILD_ID, "");
        String backupPath = prefs.getString(KEY_BACKUP_PATH, "");
        String backupBuildId = prefs.getString(KEY_BACKUP_BUILD_ID, "");
        SharedPreferences capPrefs = context.getSharedPreferences(CAP_WEBVIEW_PREFS, Activity.MODE_PRIVATE);
        SharedPreferences.Editor capEditor = capPrefs.edit();
        SharedPreferences.Editor deltaEditor = prefs.edit();

        if (backupPath != null && !backupPath.isEmpty() && new File(backupPath, "index.html").isFile()) {
            capEditor.putString(CAP_SERVER_PATH, backupPath);
            deltaEditor.putString(KEY_ACTIVE_PATH, backupPath);
            deltaEditor.putString(KEY_ACTIVE_BUILD_ID, backupBuildId != null ? backupBuildId : "");
        } else {
            capEditor.remove(CAP_SERVER_PATH);
            deltaEditor.putString(KEY_ACTIVE_PATH, "");
            deltaEditor.putString(KEY_ACTIVE_BUILD_ID, "");
        }
        deltaEditor.putString(KEY_BACKUP_PATH, "");
        deltaEditor.putString(KEY_BACKUP_BUILD_ID, "");
        deltaEditor.putBoolean(KEY_PENDING_VERIFICATION, false);
        deltaEditor.putInt(KEY_BOOT_ATTEMPTS, 0);
        deltaEditor.putString(KEY_ROLLBACK_BUILD_ID, failedBuildId != null ? failedBuildId : "");
        deltaEditor.putString(
            KEY_ROLLBACK_REASON,
            "Android boot watchdog rolled back after " + attempts + " failed startup attempts"
        );
        deltaEditor.putString(KEY_ROLLBACK_AT, String.valueOf(System.currentTimeMillis()));

        capEditor.apply();
        deltaEditor.apply();
    }

    @PluginMethod
    public void getLocalManifest(PluginCall call) {
        try {
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String activePath = prefs.getString(KEY_ACTIVE_PATH, "");
            String activeBuildId = prefs.getString(KEY_ACTIVE_BUILD_ID, "");

            if (activePath != null && !activePath.isEmpty()) {
                File otaManifest = new File(activePath, "delta-manifest.json");
                if (otaManifest.isFile()) {
                    String json = readFileToString(otaManifest);
                    JSObject ret = new JSObject();
                    ret.put("manifestJson", json);
                    ret.put("source", "ota");
                    ret.put("activePath", activePath);
                    ret.put("activeBuildId", activeBuildId != null ? activeBuildId : "");
                    call.resolve(ret);
                    return;
                }
            }

            try (InputStream is = getContext().getAssets().open("public/delta-manifest.json")) {
                String json = readStreamToString(is);
                JSObject ret = new JSObject();
                ret.put("manifestJson", json);
                ret.put("source", "bundled");
                ret.put("activePath", "");
                ret.put("activeBuildId", "");
                call.resolve(ret);
                return;
            } catch (IOException ignored) {
                JSObject ret = new JSObject();
                ret.put("manifestJson", "");
                ret.put("source", "none");
                ret.put("activePath", "");
                ret.put("activeBuildId", "");
                call.resolve(ret);
            }
        } catch (Exception e) {
            call.reject("Failed to read local manifest: " + e.getMessage());
        }
    }

    @PluginMethod
    public void getRollbackReport(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String reason = prefs.getString(KEY_ROLLBACK_REASON, "");
        if (reason == null || reason.isEmpty()) {
            call.resolve(null);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("buildId", prefs.getString(KEY_ROLLBACK_BUILD_ID, ""));
        ret.put("reason", reason);
        ret.put("timestamp", prefs.getString(KEY_ROLLBACK_AT, ""));
        call.resolve(ret);
    }

    @PluginMethod
    public void applyDeltaUpdate(PluginCall call) {
        final String baseUrl = call.getString("baseUrl", "");
        final String manifestJson = call.getString("manifestJson", "");
        final String publicKeyPem = call.getString("publicKeyPem", "");

        if (baseUrl == null || !baseUrl.startsWith("https://")) {
            call.reject("Delta update baseUrl must use HTTPS.");
            return;
        }
        if (manifestJson == null || manifestJson.isEmpty()) {
            call.reject("Missing remote delta manifest.");
            return;
        }

        final String normalizedBaseUrl = baseUrl.endsWith("/")
            ? baseUrl.substring(0, baseUrl.length() - 1)
            : baseUrl;

        executor.execute(() -> {
            File stagingDir = null;
            boolean integrityFailure = false;
            try {
                JSONObject remoteManifest = new JSONObject(manifestJson);
                String buildId = remoteManifest.optString("buildId", "");
                JSONObject remoteFiles = remoteManifest.getJSONObject("files");
                if (buildId.isEmpty() || !remoteFiles.has("/index.html")) {
                    call.reject("Invalid remote delta manifest.");
                    return;
                }

                // 1. Verify ECDSA P-256 signature (fail closed in release builds if public key is missing)
                boolean hasPinnedKey = publicKeyPem != null && !publicKeyPem.trim().isEmpty();
                if (!hasPinnedKey) {
                    if (!BuildConfig.DEBUG) {
                        integrityFailure = true;
                        throw new SecurityException("Missing pinned OTA delta public key in release build.");
                    }
                } else if (!verifyManifestEcdsaSignature(remoteManifest, publicKeyPem)) {
                    integrityFailure = true;
                    throw new SecurityException("Manifest digital signature verification failed.");
                }

                // 2. Native binary compatibility gate
                String installedNativeVersion = getInstalledAppVersionName();
                String minNative = remoteManifest.optString("minNativeVersion", "");
                String maxNative = remoteManifest.optString("maxNativeVersion", "");
                if (!minNative.isEmpty() && compareSemver(installedNativeVersion, minNative) < 0) {
                    throw new IllegalStateException(
                        "Native APK version " + installedNativeVersion + " is older than required " + minNative
                    );
                }
                if (!maxNative.isEmpty() && !"null".equals(maxNative) && compareSemver(installedNativeVersion, maxNative) > 0) {
                    throw new IllegalStateException(
                        "Native APK version " + installedNativeVersion + " exceeds maxNativeVersion " + maxNative
                    );
                }

                SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                String currentActivePath = prefs.getString(KEY_ACTIVE_PATH, "");
                String currentActiveBuildId = prefs.getString(KEY_ACTIVE_BUILD_ID, "");
                JSONObject localFiles = readCurrentLocalFilesMap(currentActivePath);

                File otaRoot = new File(getContext().getFilesDir(), "sila_ota");
                if (!otaRoot.exists() && !otaRoot.mkdirs()) {
                    call.reject("Unable to create OTA storage directory.");
                    return;
                }

                // Persistent staging folder keyed by buildId so interrupted downloads resume!
                String safeBuildId = buildId.replaceAll("[^a-zA-Z0-9._-]", "_");
                stagingDir = new File(otaRoot, "staging_" + safeBuildId);
                cleanupOldStagingDirs(otaRoot, stagingDir.getCanonicalPath());
                if (!stagingDir.exists() && !stagingDir.mkdirs()) {
                    call.reject("Unable to create OTA staging directory.");
                    return;
                }

                String stagingCanonical = stagingDir.getCanonicalPath();
                List<String> allPaths = new ArrayList<>();
                List<String> changedPaths = new ArrayList<>();
                long totalDownloadBytes = 0L;

                Iterator<String> keys = remoteFiles.keys();
                while (keys.hasNext()) {
                    String relPath = keys.next();
                    if (!isSafeRelativePath(relPath)) {
                        integrityFailure = true;
                        throw new SecurityException("Unsafe manifest path: " + relPath);
                    }
                    allPaths.add(relPath);
                    JSONObject remoteMeta = remoteFiles.getJSONObject(relPath);
                    String remoteHash = remoteMeta.getString("hash");
                    long remoteSize = remoteMeta.getLong("size");

                    JSONObject localMeta = localFiles != null ? localFiles.optJSONObject(relPath) : null;
                    boolean sameHash = localMeta != null && remoteHash.equalsIgnoreCase(localMeta.optString("hash", ""));
                    if (!sameHash) {
                        changedPaths.add(relPath);
                        totalDownloadBytes += Math.max(0L, remoteSize);
                    }
                }

                int downloadedCount = 0;
                long downloadedBytes = 0L;
                int reusedCount = 0;
                int resumedCount = 0;

                for (String relPath : allPaths) {
                    JSONObject remoteMeta = remoteFiles.getJSONObject(relPath);
                    String expectedHash = remoteMeta.getString("hash");
                    long expectedSize = remoteMeta.getLong("size");

                    File targetFile = new File(stagingDir, relPath.substring(1));
                    if (!targetFile.getCanonicalPath().startsWith(stagingCanonical + File.separator)) {
                        integrityFailure = true;
                        throw new SecurityException("Path escape detected: " + relPath);
                    }
                    File parent = targetFile.getParentFile();
                    if (parent != null && !parent.exists() && !parent.mkdirs()) {
                        throw new IOException("Failed to create parent folder for " + relPath);
                    }

                    // Resume hit: already verified in staging directory from a previous attempt
                    if (targetFile.isFile() && verifyExistingFile(targetFile, expectedHash, expectedSize)) {
                        resumedCount += 1;
                        continue;
                    }

                    boolean reused = false;
                    if (!changedPaths.contains(relPath)) {
                        reused = tryCopyVerifiedLocalFile(currentActivePath, relPath, targetFile, expectedHash, expectedSize);
                        if (reused) {
                            reusedCount += 1;
                        }
                    }

                    if (!reused) {
                        emitProgress("downloading", downloadedCount, Math.max(1, changedPaths.size()), downloadedBytes, Math.max(1L, totalDownloadBytes), relPath);
                        downloadResumableAndVerifyWithRetry(
                            normalizedBaseUrl + relPath,
                            targetFile,
                            expectedHash,
                            expectedSize
                        );
                        downloadedCount += 1;
                        downloadedBytes += expectedSize;
                        emitProgress("verifying", downloadedCount, Math.max(1, changedPaths.size()), downloadedBytes, Math.max(1L, totalDownloadBytes), relPath);
                    }
                }

                // Write verified delta-manifest.json into staging root
                File manifestOut = new File(stagingDir, "delta-manifest.json");
                try (FileOutputStream fos = new FileOutputStream(manifestOut)) {
                    fos.write(manifestJson.getBytes(StandardCharsets.UTF_8));
                }

                File stagedIndex = new File(stagingDir, "index.html");
                if (!stagedIndex.isFile() || stagedIndex.length() == 0L) {
                    integrityFailure = true;
                    throw new IOException("Staged bundle missing index.html");
                }

                File activeDir = new File(otaRoot, "active_" + safeBuildId + "_" + System.currentTimeMillis());
                if (!stagingDir.renameTo(activeDir)) {
                    throw new IOException("Failed to promote staged bundle.");
                }
                stagingDir = null;

                String newActivePath = activeDir.getCanonicalPath();
                String previousPath = currentActivePath != null ? currentActivePath : "";
                String previousBuild = currentActiveBuildId != null ? currentActiveBuildId : "";

                prefs.edit()
                    .putString(KEY_BACKUP_PATH, previousPath)
                    .putString(KEY_BACKUP_BUILD_ID, previousBuild)
                    .putString(KEY_ACTIVE_PATH, newActivePath)
                    .putString(KEY_ACTIVE_BUILD_ID, buildId)
                    .putBoolean(KEY_PENDING_VERIFICATION, true)
                    .putInt(KEY_BOOT_ATTEMPTS, 0)
                    .apply();

                SharedPreferences capPrefs = getContext().getSharedPreferences(CAP_WEBVIEW_PREFS, Activity.MODE_PRIVATE);
                capPrefs.edit().putString(CAP_SERVER_PATH, newActivePath).apply();

                cleanupOldOtaDirs(otaRoot, newActivePath, previousPath);

                getActivity().runOnUiThread(() -> bridge.setServerBasePath(newActivePath));

                JSObject ret = new JSObject();
                ret.put("buildId", buildId);
                ret.put("activePath", newActivePath);
                ret.put("downloadedFiles", downloadedCount);
                ret.put("reusedFiles", reusedCount);
                ret.put("resumedFiles", resumedCount);
                ret.put("downloadedBytes", downloadedBytes);
                call.resolve(ret);
            } catch (Exception e) {
                if (integrityFailure && stagingDir != null) {
                    deleteRecursively(stagingDir);
                }
                call.reject("Delta update failed (previous version preserved): " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void markBootHealthy(PluginCall call) {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putBoolean(KEY_PENDING_VERIFICATION, false)
            .putInt(KEY_BOOT_ATTEMPTS, 0)
            .apply();
        call.resolve();
    }

    @PluginMethod
    public void rollbackToPrevious(PluginCall call) {
        try {
            String reason = call.getString("reason", "Manual or runtime rollback requested");
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String failedBuildId = prefs.getString(KEY_ACTIVE_BUILD_ID, "");
            String backupPath = prefs.getString(KEY_BACKUP_PATH, "");
            String backupBuildId = prefs.getString(KEY_BACKUP_BUILD_ID, "");

            SharedPreferences capPrefs = getContext().getSharedPreferences(CAP_WEBVIEW_PREFS, Activity.MODE_PRIVATE);
            final boolean useBackup =
                backupPath != null && !backupPath.isEmpty() && new File(backupPath, "index.html").isFile();

            SharedPreferences.Editor deltaEditor = prefs.edit()
                .putString(KEY_BACKUP_PATH, "")
                .putString(KEY_BACKUP_BUILD_ID, "")
                .putBoolean(KEY_PENDING_VERIFICATION, false)
                .putInt(KEY_BOOT_ATTEMPTS, 0)
                .putString(KEY_ROLLBACK_BUILD_ID, failedBuildId != null ? failedBuildId : "")
                .putString(KEY_ROLLBACK_REASON, reason != null ? reason : "Rollback")
                .putString(KEY_ROLLBACK_AT, String.valueOf(System.currentTimeMillis()));

            if (useBackup) {
                capPrefs.edit().putString(CAP_SERVER_PATH, backupPath).apply();
                deltaEditor
                    .putString(KEY_ACTIVE_PATH, backupPath)
                    .putString(KEY_ACTIVE_BUILD_ID, backupBuildId != null ? backupBuildId : "");
            } else {
                capPrefs.edit().remove(CAP_SERVER_PATH).apply();
                deltaEditor
                    .putString(KEY_ACTIVE_PATH, "")
                    .putString(KEY_ACTIVE_BUILD_ID, "");
            }
            deltaEditor.apply();

            getActivity().runOnUiThread(() -> {
                if (useBackup) {
                    bridge.setServerBasePath(backupPath);
                } else {
                    bridge.setServerAssetPath("public");
                }
            });

            JSObject ret = new JSObject();
            ret.put("restored", useBackup ? "backup" : "bundled");
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Rollback failed: " + e.getMessage());
        }
    }

    private String getInstalledAppVersionName() {
        try {
            PackageInfo pkg = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            return pkg.versionName != null ? pkg.versionName.replaceFirst("^[vV]", "") : "1.0.0";
        } catch (Exception ignored) {
            return "1.0.0";
        }
    }

    private static int compareSemver(String a, String b) {
        String[] pa = a.replaceFirst("^[vV]", "").split("[-+]")[0].split("\\.");
        String[] pb = b.replaceFirst("^[vV]", "").split("[-+]")[0].split("\\.");
        for (int i = 0; i < 3; i++) {
            int va = i < pa.length ? parseIntSafe(pa[i]) : 0;
            int vb = i < pb.length ? parseIntSafe(pb[i]) : 0;
            if (va < vb) return -1;
            if (va > vb) return 1;
        }
        return 0;
    }

    private static int parseIntSafe(String s) {
        try {
            return Integer.parseInt(s.trim());
        } catch (Exception ignored) {
            return 0;
        }
    }

    private static boolean verifyManifestEcdsaSignature(JSONObject manifest, String publicKeyPem) {
        try {
            String sigBase64 = manifest.optString("signature", "");
            if (sigBase64.isEmpty()) return false;

            String canonical = buildCanonicalPayloadForJava(manifest);
            String pemBody = publicKeyPem
                .replace("-----BEGIN PUBLIC KEY-----", "")
                .replace("-----END PUBLIC KEY-----", "")
                .replaceAll("\\s+", "");
            byte[] keyBytes = Base64.decode(pemBody, Base64.DEFAULT);
            PublicKey pubKey = KeyFactory.getInstance("EC").generatePublic(new X509EncodedKeySpec(keyBytes));

            Signature verifier = Signature.getInstance("SHA256withECDSA");
            verifier.initVerify(pubKey);
            verifier.update(canonical.getBytes(StandardCharsets.UTF_8));
            byte[] sigBytes = Base64.decode(sigBase64, Base64.DEFAULT);
            return verifier.verify(sigBytes);
        } catch (Exception ignored) {
            return false;
        }
    }

    private static String buildCanonicalPayloadForJava(JSONObject manifest) throws Exception {
        JSONObject files = manifest.getJSONObject("files");
        List<String> keys = new ArrayList<>();
        Iterator<String> it = files.keys();
        while (it.hasNext()) keys.add(it.next());
        Collections.sort(keys);

        StringBuilder sb = new StringBuilder();
        sb.append("{");
        sb.append("\"version\":").append(JSONObject.quote(manifest.optString("version", ""))).append(",");
        sb.append("\"buildId\":").append(JSONObject.quote(manifest.optString("buildId", ""))).append(",");
        sb.append("\"builtAt\":").append(JSONObject.quote(manifest.optString("builtAt", ""))).append(",");
        sb.append("\"algorithm\":\"sha256\",");
        sb.append("\"minNativeVersion\":").append(JSONObject.quote(manifest.optString("minNativeVersion", "1.0.0"))).append(",");
        String maxNative = manifest.has("maxNativeVersion") && !manifest.isNull("maxNativeVersion")
            ? JSONObject.quote(manifest.optString("maxNativeVersion"))
            : "null";
        sb.append("\"maxNativeVersion\":").append(maxNative).append(",");
        sb.append("\"rolloutPercentage\":").append(manifest.optInt("rolloutPercentage", 100)).append(",");
        sb.append("\"totalSize\":").append(manifest.optLong("totalSize", 0L)).append(",");
        sb.append("\"fileCount\":").append(manifest.optInt("fileCount", 0)).append(",");
        sb.append("\"files\":{");
        for (int i = 0; i < keys.size(); i++) {
            String k = keys.get(i);
            JSONObject entry = files.getJSONObject(k);
            if (i > 0) sb.append(",");
            sb.append(JSONObject.quote(k)).append(":{");
            sb.append("\"hash\":").append(JSONObject.quote(entry.getString("hash").toLowerCase(Locale.US))).append(",");
            sb.append("\"size\":").append(entry.getLong("size")).append("}");
        }
        sb.append("}}");
        return sb.toString();
    }

    private void emitProgress(
        String phase,
        int completedFiles,
        int totalFiles,
        long downloadedBytes,
        long totalBytes,
        String currentFile
    ) {
        JSObject payload = new JSObject();
        payload.put("phase", phase);
        payload.put("completedFiles", completedFiles);
        payload.put("totalFiles", totalFiles);
        payload.put("downloadedBytes", downloadedBytes);
        payload.put("totalBytes", totalBytes);
        payload.put("currentFile", currentFile);
        notifyListeners("deltaProgress", payload);
    }

    private JSONObject readCurrentLocalFilesMap(String activePath) {
        try {
            if (activePath != null && !activePath.isEmpty()) {
                File f = new File(activePath, "delta-manifest.json");
                if (f.isFile()) {
                    return new JSONObject(readFileToString(f)).optJSONObject("files");
                }
            }
            try (InputStream is = getContext().getAssets().open("public/delta-manifest.json")) {
                return new JSONObject(readStreamToString(is)).optJSONObject("files");
            }
        } catch (Exception ignored) {
            return null;
        }
    }

    private boolean tryCopyVerifiedLocalFile(
        String activePath,
        String relPath,
        File targetFile,
        String expectedHash,
        long expectedSize
    ) {
        String subPath = relPath.substring(1);
        if (activePath != null && !activePath.isEmpty()) {
            File src = new File(activePath, subPath);
            if (src.isFile()) {
                try (InputStream is = new FileInputStream(src)) {
                    if (copyAndVerifyStream(is, targetFile, expectedHash, expectedSize)) {
                        return true;
                    }
                } catch (IOException | NoSuchAlgorithmException ignored) {
                    // Fall through
                }
            }
        }

        try (InputStream is = getContext().getAssets().open("public/" + subPath)) {
            return copyAndVerifyStream(is, targetFile, expectedHash, expectedSize);
        } catch (IOException | NoSuchAlgorithmException ignored) {
            return false;
        }
    }

    private void downloadResumableAndVerifyWithRetry(
        String fileUrl,
        File targetFile,
        String expectedHash,
        long expectedSize
    ) throws Exception {
        File partFile = new File(targetFile.getAbsolutePath() + ".part");
        Exception lastErr = null;

        for (int attempt = 1; attempt <= 3; attempt++) {
            HttpURLConnection conn = null;
            try {
                long existingPartLen = partFile.isFile() ? partFile.length() : 0L;
                if (existingPartLen >= expectedSize) {
                    partFile.delete();
                    existingPartLen = 0L;
                }

                conn = (HttpURLConnection) new URL(fileUrl).openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(15_000);
                conn.setReadTimeout(30_000);
                conn.setUseCaches(false);
                conn.setRequestProperty("Cache-Control", "no-cache");
                if (existingPartLen > 0L) {
                    conn.setRequestProperty("Range", "bytes=" + existingPartLen + "-");
                }

                int status = conn.getResponseCode();
                boolean appendMode = status == 206 && existingPartLen > 0L;
                if (status != 200 && status != 206) {
                    throw new IOException("HTTP " + status + " fetching " + fileUrl);
                }

                try (InputStream is = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream fos = new FileOutputStream(partFile, appendMode)) {
                    byte[] buffer = new byte[16 * 1024];
                    int read;
                    while ((read = is.read(buffer)) != -1) {
                        fos.write(buffer, 0, read);
                    }
                }

                if (!verifyExistingFile(partFile, expectedHash, expectedSize)) {
                    partFile.delete();
                    throw new IOException("SHA-256 or size verification failed for " + fileUrl);
                }
                if (!partFile.renameTo(targetFile)) {
                    throw new IOException("Failed to finalize downloaded file " + fileUrl);
                }
                return;
            } catch (Exception ex) {
                lastErr = ex;
                if (attempt < 3) {
                    Thread.sleep(800L * (1L << (attempt - 1)));
                }
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        throw lastErr != null ? lastErr : new IOException("Download failed for " + fileUrl);
    }

    private static boolean verifyExistingFile(
        File file,
        String expectedHash,
        long expectedSize
    ) throws IOException, NoSuchAlgorithmException {
        if (!file.isFile()) return false;
        if (expectedSize >= 0 && file.length() != expectedSize) return false;
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[16 * 1024];
        try (InputStream is = new FileInputStream(file)) {
            int read;
            while ((read = is.read(buffer)) != -1) {
                digest.update(buffer, 0, read);
            }
        }
        return bytesToHex(digest.digest()).equalsIgnoreCase(expectedHash);
    }

    private static boolean copyAndVerifyStream(
        InputStream is,
        File targetFile,
        String expectedHash,
        long expectedSize
    ) throws IOException, NoSuchAlgorithmException {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        byte[] buffer = new byte[16 * 1024];
        long totalRead = 0L;

        try (FileOutputStream fos = new FileOutputStream(targetFile)) {
            int read;
            while ((read = is.read(buffer)) != -1) {
                digest.update(buffer, 0, read);
                fos.write(buffer, 0, read);
                totalRead += read;
            }
        }

        if (expectedSize >= 0 && totalRead != expectedSize) {
            targetFile.delete();
            return false;
        }

        String actualHash = bytesToHex(digest.digest());
        if (!actualHash.equalsIgnoreCase(expectedHash)) {
            targetFile.delete();
            return false;
        }
        return true;
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) {
            sb.append(String.format(Locale.US, "%02x", b & 0xff));
        }
        return sb.toString();
    }

    private static boolean isSafeRelativePath(String relPath) {
        if (relPath == null || !relPath.startsWith("/") || relPath.length() < 2) return false;
        if (relPath.contains("..") || relPath.contains("\\") || relPath.contains("\0")) return false;
        return true;
    }

    private static void cleanupOldStagingDirs(File otaRoot, String keepStagingPath) {
        File[] children = otaRoot.listFiles();
        if (children == null) return;
        for (File child : children) {
            try {
                if (child.getName().startsWith("staging_") && !child.getCanonicalPath().equals(keepStagingPath)) {
                    deleteRecursively(child);
                }
            } catch (IOException ignored) {
                // Ignore
            }
        }
    }

    private static void cleanupOldOtaDirs(File otaRoot, String keepActive, String keepBackup) {
        File[] children = otaRoot.listFiles();
        if (children == null) return;
        for (File child : children) {
            try {
                String canonical = child.getCanonicalPath();
                if (!canonical.equals(keepActive) && !canonical.equals(keepBackup)) {
                    deleteRecursively(child);
                }
            } catch (IOException ignored) {
                // Ignore cleanup failure
            }
        }
    }

    private static void deleteRecursively(File file) {
        if (file == null || !file.exists()) return;
        if (file.isDirectory()) {
            File[] children = file.listFiles();
            if (children != null) {
                for (File child : children) {
                    deleteRecursively(child);
                }
            }
        }
        file.delete();
    }

    private static String readFileToString(File file) throws IOException {
        try (FileInputStream fis = new FileInputStream(file)) {
            return readStreamToString(fis);
        }
    }

    private static String readStreamToString(InputStream is) throws IOException {
        ByteArrayOutputStream baos = new ByteArrayOutputStream();
        byte[] buf = new byte[8192];
        int n;
        while ((n = is.read(buf)) != -1) {
            baos.write(buf, 0, n);
        }
        return baos.toString(StandardCharsets.UTF_8.name());
    }
}
