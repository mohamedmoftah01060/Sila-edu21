package com.sila.edu;

import android.Manifest;
import android.app.DownloadManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.MimeTypeMap;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(
    name = "SilaFileDownloader",
    permissions = {
        @Permission(
            strings = { Manifest.permission.WRITE_EXTERNAL_STORAGE },
            alias = "storageWrite"
        )
    }
)
public class SilaFileDownloaderPlugin extends Plugin {

    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();

    @Override
    protected void handleOnDestroy() {
        ioExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    private static String sanitizeFileName(String rawName, String fallback) {
        String cleaned = rawName == null ? "" : rawName
            .replaceAll("[\\r\\n\\t\\x00-\\x1F]", " ")
            .replaceAll("[/\\\\]+", "_")
            .replaceAll("[<>:\"|?*]+", "_")
            .replaceAll("\\.\\.+", ".")
            .replaceAll("\\s+", " ")
            .trim()
            .replaceAll("^[._\\s]+", "");
        if (cleaned.isEmpty() || ".".equals(cleaned) || "..".equals(cleaned)) {
            return fallback;
        }
        if (cleaned.length() > 160) {
            int dotIdx = cleaned.lastIndexOf('.');
            if (dotIdx > 0 && cleaned.length() - dotIdx <= 12) {
                String ext = cleaned.substring(dotIdx);
                return cleaned.substring(0, 160 - ext.length()) + ext;
            }
            return cleaned.substring(0, 160);
        }
        return cleaned;
    }

    private static String resolveMimeType(String fileName, String providedMime) {
        if (providedMime != null && !providedMime.trim().isEmpty()) {
            String base = providedMime.split(";")[0].trim();
            if (!base.isEmpty()) return base;
        }
        String ext = "";
        int dot = fileName.lastIndexOf('.');
        if (dot != -1 && dot < fileName.length() - 1) {
            ext = fileName.substring(dot + 1).toLowerCase();
        }
        if ("json".equals(ext)) return "application/json";
        if ("zip".equals(ext)) return "application/zip";
        if ("csv".equals(ext)) return "text/csv";
        if ("apk".equals(ext)) return "application/vnd.android.package-archive";
        String mapped = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        return mapped != null && !mapped.isEmpty() ? mapped : "application/octet-stream";
    }

    private static byte[] decodeBase64Payload(String base64Input) {
        String payload = base64Input == null ? "" : base64Input.trim();
        int commaIdx = payload.indexOf(',');
        if (payload.startsWith("data:") && commaIdx != -1) {
            payload = payload.substring(commaIdx + 1);
        }
        return Base64.decode(payload, Base64.DEFAULT);
    }

    @PluginMethod
    public void saveFile(PluginCall call) {
        String rawName = call.getString("fileName", "sila-download");
        String rawMime = call.getString("mimeType", "");
        String base64Data = call.getString("base64Data", "");

        if (base64Data == null || base64Data.trim().isEmpty()) {
            call.reject("Empty file data.");
            return;
        }

        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.Q) {
            boolean hasWritePerm = ContextCompat.checkSelfPermission(
                getContext(),
                Manifest.permission.WRITE_EXTERNAL_STORAGE
            ) == PackageManager.PERMISSION_GRANTED;

            if (!hasWritePerm && getPermissionState("storageWrite") != PermissionState.DENIED) {
                requestPermissionForAlias("storageWrite", call, "handleStorageWritePermission");
                return;
            }
        }

        performSaveFile(call, rawName, rawMime, base64Data);
    }

    @PermissionCallback
    private void handleStorageWritePermission(PluginCall call) {
        if (call == null) return;
        String rawName = call.getString("fileName", "sila-download");
        String rawMime = call.getString("mimeType", "");
        String base64Data = call.getString("base64Data", "");
        performSaveFile(call, rawName, rawMime, base64Data);
    }

    private void performSaveFile(
        PluginCall call,
        String rawName,
        String rawMime,
        String base64Data
    ) {
        final String safeName = sanitizeFileName(rawName, "sila-download");
        final String mimeType = resolveMimeType(safeName, rawMime);

        ioExecutor.execute(() -> {
            try {
                byte[] bytes = decodeBase64Payload(base64Data);
                if (bytes.length == 0) {
                    call.reject("Decoded file is empty.");
                    return;
                }

                Context context = getContext();

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentResolver resolver = context.getContentResolver();
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.MediaColumns.DISPLAY_NAME, safeName);
                    values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
                    values.put(
                        MediaStore.MediaColumns.RELATIVE_PATH,
                        Environment.DIRECTORY_DOWNLOADS + File.separator + "Sila"
                    );
                    values.put(MediaStore.MediaColumns.IS_PENDING, 1);

                    Uri collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                    Uri itemUri = resolver.insert(collection, values);
                    if (itemUri == null) {
                        throw new IOException("Could not create file in Downloads.");
                    }

                    try (OutputStream out = resolver.openOutputStream(itemUri)) {
                        if (out == null) {
                            throw new IOException("Could not open output stream in Downloads.");
                        }
                        out.write(bytes);
                        out.flush();
                    } catch (Exception writeErr) {
                        resolver.delete(itemUri, null, null);
                        throw writeErr;
                    }

                    ContentValues completed = new ContentValues();
                    completed.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    resolver.update(itemUri, completed, null, null);

                    JSObject ret = new JSObject();
                    ret.put("saved", true);
                    ret.put("fileName", safeName);
                    ret.put("location", "Downloads/Sila/" + safeName);
                    ret.put("uri", itemUri.toString());
                    call.resolve(ret);
                    return;
                }

                boolean canWritePublic = ContextCompat.checkSelfPermission(
                    context,
                    Manifest.permission.WRITE_EXTERNAL_STORAGE
                ) == PackageManager.PERMISSION_GRANTED;

                if (canWritePublic) {
                    File publicDownloads = Environment.getExternalStoragePublicDirectory(
                        Environment.DIRECTORY_DOWNLOADS
                    );
                    File silaDir = new File(publicDownloads, "Sila");
                    if (!silaDir.exists() && !silaDir.mkdirs()) {
                        silaDir = publicDownloads;
                    }
                    File outFile = createUniqueFile(silaDir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }
                    MediaScannerConnection.scanFile(
                        context,
                        new String[] { outFile.getAbsolutePath() },
                        new String[] { mimeType },
                        null
                    );

                    JSObject ret = new JSObject();
                    ret.put("saved", true);
                    ret.put("fileName", outFile.getName());
                    ret.put("location", "Downloads/Sila/" + outFile.getName());
                    ret.put("uri", Uri.fromFile(outFile).toString());
                    call.resolve(ret);
                    return;
                }

                // Fallback when WRITE_EXTERNAL_STORAGE is denied on API < 29: save in app external Downloads & open share/save sheet
                File appDownloads = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
                if (appDownloads == null) {
                    appDownloads = context.getCacheDir();
                }
                File outFile = createUniqueFile(appDownloads, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }

                Uri contentUri = FileProvider.getUriForFile(
                    context,
                    context.getPackageName() + ".fileprovider",
                    outFile
                );
                Intent shareIntent = new Intent(Intent.ACTION_SEND);
                shareIntent.setType(mimeType);
                shareIntent.putExtra(Intent.EXTRA_STREAM, contentUri);
                shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                Intent chooser = Intent.createChooser(shareIntent, safeName);
                chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(chooser);

                JSObject ret = new JSObject();
                ret.put("saved", true);
                ret.put("openedShareSheet", true);
                ret.put("fileName", outFile.getName());
                ret.put("location", outFile.getAbsolutePath());
                ret.put("uri", contentUri.toString());
                call.resolve(ret);
            } catch (Exception err) {
                call.reject(
                    err.getMessage() != null ? err.getMessage() : "Failed to save file on device.",
                    err
                );
            }
        });
    }

    private static File createUniqueFile(File dir, String fileName) {
        File candidate = new File(dir, fileName);
        if (!candidate.exists()) return candidate;
        int dot = fileName.lastIndexOf('.');
        String base = dot > 0 ? fileName.substring(0, dot) : fileName;
        String ext = dot > 0 ? fileName.substring(dot) : "";
        for (int i = 1; i < 1000; i++) {
            File next = new File(dir, base + " (" + i + ")" + ext);
            if (!next.exists()) return next;
        }
        return new File(dir, base + "_" + System.currentTimeMillis() + ext);
    }

    @PluginMethod
    public void downloadFromUrl(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String rawName = call.getString("fileName", "sila-download");
        String rawMime = call.getString("mimeType", "");

        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Missing download URL.");
            return;
        }

        String trimmedUrl = rawUrl.trim();
        String lower = trimmedUrl.toLowerCase();
        if (!lower.startsWith("https://") && !lower.startsWith("http://")) {
            call.reject("Only http/https URLs can be downloaded.");
            return;
        }

        String safeName = sanitizeFileName(rawName, "sila-download");
        String mimeType = resolveMimeType(safeName, rawMime);
        Context context = getContext();

        try {
            DownloadManager dm = (DownloadManager) context.getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm != null) {
                DownloadManager.Request req = new DownloadManager.Request(Uri.parse(trimmedUrl));
                req.setTitle(safeName);
                req.setDescription("Sila edu");
                req.setMimeType(mimeType);
                req.setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                );
                req.allowScanningByMediaScanner();
                req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName);

                long downloadId = dm.enqueue(req);
                JSObject ret = new JSObject();
                ret.put("enqueued", true);
                ret.put("openedExternal", false);
                ret.put("downloadId", downloadId);
                ret.put("fileName", safeName);
                ret.put("location", "Downloads/" + safeName);
                call.resolve(ret);
                return;
            }
        } catch (Exception ignored) {
            // Fall through to opening external browser without blocking
        }

        try {
            openUrlInExternalBrowser(context, trimmedUrl);
            JSObject ret = new JSObject();
            ret.put("enqueued", false);
            ret.put("openedExternal", true);
            ret.put("fileName", safeName);
            call.resolve(ret);
        } catch (Exception err) {
            call.reject("Could not start download or open external browser.", err);
        }
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String rawUrl = call.getString("url", "");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Missing URL.");
            return;
        }
        String trimmedUrl = rawUrl.trim();
        String lower = trimmedUrl.toLowerCase();
        if (!lower.startsWith("https://") && !lower.startsWith("http://")) {
            call.reject("Invalid external URL.");
            return;
        }
        try {
            openUrlInExternalBrowser(getContext(), trimmedUrl);
            JSObject ret = new JSObject();
            ret.put("opened", true);
            call.resolve(ret);
        } catch (Exception err) {
            call.reject("Could not open external browser.", err);
        }
    }

    public static void openUrlInExternalBrowser(Context context, String url) {
        Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        intent.addCategory(Intent.CATEGORY_BROWSABLE);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(intent);
    }
}
