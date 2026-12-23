package kr.jejucj.todo.quote;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;

// 위젯을 눌렀을 때 할 일.
final class Tap {
    static final int NEXT = 0;
    static final int SETUP = 1;
    static final int PHONE = 2;
    static final int APP = 3;
    static final String[] NAMES = {"다음 문구", "한마디 설정", "휴대폰 설정", "앱 열기"};

    static PendingIntent intent(Context c) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        int tap = Style.prefs(c).getInt("tap", NEXT);
        if (tap == NEXT) {
            return PendingIntent.getBroadcast(c, 0, new Intent(c, QuoteWidget.class).setAction(QuoteWidget.NEXT), flags);
        }
        Intent open = null;
        if (tap == PHONE) open = new Intent(android.provider.Settings.ACTION_SETTINGS);
        if (tap == APP) open = c.getPackageManager().getLaunchIntentForPackage(Style.prefs(c).getString("app", ""));
        // 고른 앱이 지워졌으면 다시 고를 수 있게 설정을 연다
        if (open == null) open = new Intent(c, Settings.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TASK);
        open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, tap, open, flags);
    }
}
