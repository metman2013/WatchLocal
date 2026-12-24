package net.watchlocal.app;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;

/** Runs a sync in the background, either once now or about every hour. */
public class SyncJob extends JobService {
    private static final int NOW = 1, HOURLY = 2;
    private Thread worker;

    static void runNow(Context context) {
        schedule(context, builder(context, NOW).setOverrideDeadline(0));
    }

    static void setAutomatic(Context context, boolean on) {
        if (on) {
            schedule(context, builder(context, HOURLY).setPeriodic(60 * 60 * 1000L)
                    .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true));
        } else {
            context.getSystemService(JobScheduler.class).cancel(HOURLY);
        }
    }

    private static JobInfo.Builder builder(Context context, int id) {
        return new JobInfo.Builder(id, new ComponentName(context, SyncJob.class));
    }

    private static void schedule(Context context, JobInfo.Builder job) {
        context.getSystemService(JobScheduler.class).schedule(job.build());
    }

    @Override
    public boolean onStartJob(JobParameters params) {
        if (worker != null && worker.isAlive()) return false; // one sync at a time
        worker = new Thread(() -> {
            new Sync(getApplicationContext()).run();
            jobFinished(params, false);
        }, "sync");
        worker.start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        if (worker != null) worker.interrupt();
        return params.getJobId() == HOURLY;
    }
}
