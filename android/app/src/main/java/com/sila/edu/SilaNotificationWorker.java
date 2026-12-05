package com.sila.edu;

import android.content.Context;
import androidx.annotation.NonNull;
import androidx.work.BackoffPolicy;
import androidx.work.Constraints;
import androidx.work.ExistingPeriodicWorkPolicy;
import androidx.work.ExistingWorkPolicy;
import androidx.work.NetworkType;
import androidx.work.OneTimeWorkRequest;
import androidx.work.PeriodicWorkRequest;
import androidx.work.WorkManager;
import androidx.work.Worker;
import androidx.work.WorkerParameters;
import java.util.concurrent.TimeUnit;

public class SilaNotificationWorker extends Worker {

    private static final String WORK_NAME_PERIODIC = "sila_notif_periodic_sync";
    private static final String WORK_NAME_IMMEDIATE = "sila_notif_immediate_sync";

    public SilaNotificationWorker(
        @NonNull Context context,
        @NonNull WorkerParameters workerParams
    ) {
        super(context, workerParams);
    }

    public static void schedulePeriodic(Context context) {
        if (context == null) return;
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();

        PeriodicWorkRequest periodicWork = new PeriodicWorkRequest.Builder(
            SilaNotificationWorker.class,
            15,
            TimeUnit.MINUTES
        )
            .setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 30, TimeUnit.SECONDS)
            .build();

        WorkManager.getInstance(context.getApplicationContext()).enqueueUniquePeriodicWork(
            WORK_NAME_PERIODIC,
            ExistingPeriodicWorkPolicy.KEEP,
            periodicWork
        );
    }

    public static void scheduleImmediate(Context context) {
        if (context == null) return;
        Constraints constraints = new Constraints.Builder()
            .setRequiredNetworkType(NetworkType.CONNECTED)
            .build();

        OneTimeWorkRequest immediateWork = new OneTimeWorkRequest.Builder(SilaNotificationWorker.class)
            .setConstraints(constraints)
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL, 15, TimeUnit.SECONDS)
            .build();

        WorkManager.getInstance(context.getApplicationContext()).enqueueUniqueWork(
            WORK_NAME_IMMEDIATE,
            ExistingWorkPolicy.REPLACE,
            immediateWork
        );
    }

    public static void cancelAll(Context context) {
        if (context == null) return;
        WorkManager wm = WorkManager.getInstance(context.getApplicationContext());
        wm.cancelUniqueWork(WORK_NAME_PERIODIC);
        wm.cancelUniqueWork(WORK_NAME_IMMEDIATE);
    }

    @NonNull
    @Override
    public Result doWork() {
        try {
            SilaNotificationHelper.fetchAndNotifyUnread(getApplicationContext());
            return Result.success();
        } catch (Exception e) {
            return Result.retry();
        }
    }
}
