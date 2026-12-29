package kr.jejucj.todo.lang;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import java.util.Calendar;
import java.util.TimeZone;

/** 매일 아침 7시 10분(피클이 7시까지 올림)에 새로 읽고 위젯을 다시 그린다. */
public class Refresh extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        final PendingResult done = goAsync();
        final Context app = c.getApplicationContext();
        new Thread(() -> {
            try {
                Data.fetchAll(app);
                LangWidget.drawAll(app);
            } finally {
                schedule(app);
                done.finish();
            }
        }).start();
    }

    static void runNow(Context c) { c.sendBroadcast(new Intent(c, Refresh.class)); }

    static void schedule(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        Calendar at = Calendar.getInstance(TimeZone.getTimeZone("Asia/Seoul"));
        at.set(Calendar.HOUR_OF_DAY, 7);
        at.set(Calendar.MINUTE, 10);
        at.set(Calendar.SECOND, 0);
        at.set(Calendar.MILLISECOND, 0);
        if (at.getTimeInMillis() <= System.currentTimeMillis()) at.add(Calendar.DAY_OF_MONTH, 1);
        PendingIntent pi = PendingIntent.getBroadcast(c, 7, new Intent(c, Refresh.class), PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        am.setWindow(AlarmManager.RTC, at.getTimeInMillis(), 20 * 60 * 1000L, pi); // 정확한 알람 권한 없이, 20분 안에
    }
}
