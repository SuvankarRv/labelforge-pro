package com.suvankar.cropmate;

import android.app.job.JobParameters;
import android.app.job.JobService;

public class UpdateCheckJobService extends JobService {
    @Override
    public boolean onStartJob(final JobParameters params) {
        new Thread(() -> {
            try {
                UpdateHelper.checkForUpdates(getApplicationContext(), true);
            } finally {
                jobFinished(params, false);
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }
}
