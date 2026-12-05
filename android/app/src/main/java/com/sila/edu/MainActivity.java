package com.sila.edu;

import android.app.DownloadManager;
import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.webkit.CookieManager;
import android.webkit.URLUtil;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import com.google.firebase.FirebaseApp;
import com.google.firebase.appcheck.FirebaseAppCheck;
import com.google.firebase.appcheck.AppCheckProviderFactory;
import com.google.firebase.appcheck.playintegrity.PlayIntegrityAppCheckProviderFactory;

public class MainActivity extends BridgeActivity {
    private void initFirebaseAppCheckMonitorMode() {
        try {
            if (FirebaseApp.getApps(this).isEmpty()) {
                FirebaseApp.initializeApp(this);
            }
            if (FirebaseApp.getApps(this).isEmpty()) {
                return;
            }
            FirebaseAppCheck appCheck = FirebaseAppCheck.getInstance();
            AppCheckProviderFactory factory = null;
            if (BuildConfig.DEBUG) {
                try {
                    Class<?> debugCls = Class.forName("com.google.firebase.appcheck.debug.DebugAppCheckProviderFactory");
                    factory = (AppCheckProviderFactory) debugCls.getMethod("getInstance").invoke(null);
                } catch (Exception ignored) {
                    factory = null;
                }
            }
            if (factory == null) {
                factory = PlayIntegrityAppCheckProviderFactory.getInstance();
            }
            appCheck.installAppCheckProviderFactory(factory);
        } catch (Exception ignored) {
            // Do not crash if google-services.json is absent in local/unsigned builds
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        initFirebaseAppCheckMonitorMode();
        SilaDeltaUpdatePlugin.verifyPendingBootBeforeBridgeInit(this);
        registerPlugin(SilaNotificationsPlugin.class);
        registerPlugin(SilaDeltaUpdatePlugin.class);
        registerPlugin(SilaFileDownloaderPlugin.class);
        super.onCreate(savedInstanceState);

        if (getBridge() != null && getBridge().getWebView() != null) {
            WebView webView = getBridge().getWebView();
            webView.setDownloadListener((url, userAgent, contentDisposition, mimetype, contentLength) -> {
                if (url == null || url.trim().isEmpty()) return;
                String lower = url.trim().toLowerCase();
                if (!lower.startsWith("http://") && !lower.startsWith("https://")) {
                    return;
                }
                String fileName = URLUtil.guessFileName(url, contentDisposition, mimetype);
                try {
                    DownloadManager dm = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
                    if (dm != null) {
                        DownloadManager.Request req = new DownloadManager.Request(Uri.parse(url));
                        if (mimetype != null && !mimetype.isEmpty()) {
                            req.setMimeType(mimetype);
                        }
                        String cookies = CookieManager.getInstance().getCookie(url);
                        if (cookies != null && !cookies.isEmpty()) {
                            req.addRequestHeader("Cookie", cookies);
                        }
                        if (userAgent != null && !userAgent.isEmpty()) {
                            req.addRequestHeader("User-Agent", userAgent);
                        }
                        req.setTitle(fileName);
                        req.setDescription("Sila edu");
                        req.setNotificationVisibility(
                            DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                        );
                        req.allowScanningByMediaScanner();
                        req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fileName);
                        dm.enqueue(req);
                        return;
                    }
                } catch (Exception ignored) {
                    // Fallback to external browser below
                }
                try {
                    SilaFileDownloaderPlugin.openUrlInExternalBrowser(this, url);
                } catch (Exception ignored) {
                    // Ignore if no browser available
                }
            });
        }
    }
}
