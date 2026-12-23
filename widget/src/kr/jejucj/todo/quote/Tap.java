package kr.jejucj.todo.quote;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;

// 위젯을 눌렀을 때 할 일. 위젯마다 주소(data)를 달리해 서로 덮어쓰지 않게 한다.
final class Tap {
    static final String EDIT = "kr.jejucj.todo.quote.EDIT";
    static final String[] NAMES = {"다음 문구", "위젯 설정", "앱 열기"}; // Config.NEXT, SETUP, APP 순서

    static PendingIntent intent(Context c, int id, Config config) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        Uri which = Uri.parse("hanmadi://widget/" + id);
        if (config.action == Config.NEXT) {
            Intent next = new Intent(c, QuoteWidget.class).setAction(QuoteWidget.NEXT).setData(which)
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id);
            return PendingIntent.getBroadcast(c, id, next, flags);
        }
        Intent open = config.action == Config.APP ? c.getPackageManager().getLaunchIntentForPackage(config.app) : null;
        // 설정, 또는 고른 앱이 지워졌으면 이 위젯의 설정을 연다
        if (open == null) {
            open = new Intent(c, Settings.class).setAction(EDIT).setData(which)
                    .putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, id).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK);
        }
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, id, open, flags);
    }
}
