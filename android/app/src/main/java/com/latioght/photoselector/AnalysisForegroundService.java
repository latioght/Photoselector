package com.latioght.photoselector;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * 포토 셀렉터 v8 — 분석 진행 Foreground Service (foregroundServiceType="dataSync").
 *
 * - JS 브리지 window.PSAndroid.startAnalysisProgress / updateAnalysisProgress /
 *   finishAnalysisProgress / cancelAnalysisProgress 가 보낸 진행률을 상단 알림바에
 *   진행률 바 + "포토 셀렉터 분석 중 · 142 / 2,000장" 으로 표시한다.
 * - 알림을 탭하면 singleTask 인 MainActivity 로 복귀한다.
 * - 서비스가 살아 있는 동안 PARTIAL_WAKE_LOCK 을 잡아 화면이 꺼지거나 앱이
 *   백그라운드로 내려가도 WebView 분석 루프가 계속 돌게 한다.
 * - 완료(finish) 시 진행률 100% 완료 알림을 남기고 즉시 WakeLock 해제 + stopSelf(),
 *   취소(cancel) 시 알림 제거 + 즉시 해제 + stopSelf().
 */
public class AnalysisForegroundService extends Service {

    public static final String CHANNEL_ID = "ps_analysis_progress";
    public static final int NOTIF_ID = 8801;

    public static final String ACTION_START = "com.latioght.photoselector.action.ANALYSIS_START";
    public static final String ACTION_UPDATE = "com.latioght.photoselector.action.ANALYSIS_UPDATE";
    public static final String ACTION_FINISH = "com.latioght.photoselector.action.ANALYSIS_FINISH";
    public static final String ACTION_CANCEL = "com.latioght.photoselector.action.ANALYSIS_CANCEL";
    public static final String EXTRA_DONE = "done";
    public static final String EXTRA_TOTAL = "total";

    private static final long WAKE_LOCK_TIMEOUT_MS = 30L * 60L * 1000L; // 안전 상한 30분

    private PowerManager.WakeLock wakeLock;
    private boolean running = false;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        createChannel();
    }

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null) return;
        if (nm.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel ch = new NotificationChannel(CHANNEL_ID, "Photoselector 분석 진행", NotificationManager.IMPORTANCE_LOW);
        ch.setDescription("사진 분석 진행률을 상단 알림바에 표시합니다");
        ch.setShowBadge(false);
        ch.setSound(null, null);
        ch.enableVibration(false);
        ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        nm.createNotificationChannel(ch);
    }

    private static String fmtCount(int n) {
        String s = String.valueOf(Math.max(0, n));
        StringBuilder out = new StringBuilder();
        int len = s.length();
        for (int i = 0; i < len; i++) {
            if (i > 0 && (len - i) % 3 == 0) out.append(',');
            out.append(s.charAt(i));
        }
        return out.toString();
    }

    private Notification buildNotification(int done, int total, boolean completed) {
        int max = Math.max(1, total);
        int cur = Math.max(0, Math.min(done, max));

        Intent open = new Intent(this, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) piFlags |= PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getActivity(this, 0, open, piFlags);

        String title = completed ? "Photoselector 분석 완료" : "Photoselector 분석 중";
        String text = fmtCount(done) + " / " + fmtCount(total) + "장" + (completed ? " 완료" : "");

        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) b = new Notification.Builder(this, CHANNEL_ID);
        else b = new Notification.Builder(this);

        b.setSmallIcon(R.drawable.ic_stat_analysis)
                .setContentTitle(title)
                .setContentText(text)
                .setContentIntent(pi)
                .setOngoing(!completed)
                .setAutoCancel(completed)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setCategory(Notification.CATEGORY_PROGRESS)
                .setVisibility(Notification.VISIBILITY_PUBLIC);
        if (completed) {
            b.setProgress(max, max, false);
        } else {
            b.setProgress(max, cur, total <= 0);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        }
        return b.build();
    }

    private void acquireWake() {
        try {
            if (wakeLock == null) {
                PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                if (pm != null) {
                    wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "PhotoSelector:AnalysisWake");
                    wakeLock.setReferenceCounted(false);
                }
            }
            if (wakeLock != null && !wakeLock.isHeld()) wakeLock.acquire(WAKE_LOCK_TIMEOUT_MS);
        } catch (Exception e) {
            // 권한/전원 정책 문제로 WakeLock 을 못 잡아도 분석 자체는 계속 시도한다
        }
    }

    private void releaseWake() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) wakeLock.release();
        } catch (Exception e) { }
        wakeLock = null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = (intent == null || intent.getAction() == null) ? ACTION_UPDATE : intent.getAction();
        int done = intent == null ? 0 : intent.getIntExtra(EXTRA_DONE, 0);
        int total = intent == null ? 0 : intent.getIntExtra(EXTRA_TOTAL, 0);

        if (ACTION_CANCEL.equals(action)) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) { try { nm.cancel(NOTIF_ID); } catch (Exception e) { } }
            stopProgress(true);
            return START_NOT_STICKY;
        }

        if (ACTION_FINISH.equals(action)) {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            Notification n = buildNotification(total > 0 ? total : done, total > 0 ? total : done, true);
            if (nm != null) { try { nm.notify(NOTIF_ID, n); } catch (Exception e) { } }
            stopProgress(false); // 진행 알림은 완료 알림으로 분리 유지
            return START_NOT_STICKY;
        }

        // START / UPDATE — 진행률 알림을 갱신하며 Foreground Service 유지
        Notification n = buildNotification(done, total, false);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            try {
                startForeground(NOTIF_ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
            } catch (Exception e) {
                try { startForeground(NOTIF_ID, n); } catch (Exception e2) { }
            }
        } else {
            startForeground(NOTIF_ID, n);
        }
        if (!running) {
            running = true;
            acquireWake();
        }
        return START_NOT_STICKY;
    }

    private void stopProgress(boolean removeNotification) {
        running = false;
        releaseWake();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(removeNotification ? STOP_FOREGROUND_REMOVE : STOP_FOREGROUND_DETACH);
            } else {
                stopForeground(removeNotification);
            }
        } catch (Exception e) { }
        stopSelf();
    }

    @Override
    public void onDestroy() {
        running = false;
        releaseWake();
        super.onDestroy();
    }
}
