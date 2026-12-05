package com.sila.edu;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class SilaBootReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String action = intent.getAction();
        if (
            Intent.ACTION_BOOT_COMPLETED.equals(action) ||
            Intent.ACTION_MY_PACKAGE_REPLACED.equals(action) ||
            "android.intent.action.QUICKBOOT_POWERON".equals(action)
        ) {
            if (SilaNotificationHelper.hasSavedSession(context)) {
                SilaNotificationHelper.ensureNotificationChannel(context);
                SilaNotificationWorker.schedulePeriodic(context);
                SilaNotificationWorker.scheduleImmediate(context);
            }
        }
    }
}
