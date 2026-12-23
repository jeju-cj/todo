package kr.jejucj.todo.quote;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.appwidget.AppWidgetProviderInfo;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.widget.RemoteViews;
import java.util.ArrayList;
import java.util.List;

public class QuoteWidget extends AppWidgetProvider {
    static final String NEXT = "kr.jejucj.todo.quote.NEXT";

    // 크기별 위젯: 이름, 종류, 처음 크기(dp)
    static final String[] SIZE_NAMES = {"2×2", "4×1", "4×2", "4×4"};
    static final Class<?>[] SIZE_CLASSES = {Small.class, Strip.class, QuoteWidget.class, Large.class};
    static final int[][] SIZE_DP = {{150, 150}, {320, 70}, {320, 150}, {320, 320}};

    public static class Small extends QuoteWidget {}
    public static class Strip extends QuoteWidget {}
    public static class Large extends QuoteWidget {}

    // 홈 화면에 놓인 위젯 번호들
    static List<Integer> placed(Context c) {
        AppWidgetManager manager = AppWidgetManager.getInstance(c);
        List<Integer> ids = new ArrayList<Integer>();
        for (Class<?> kind : SIZE_CLASSES) {
            for (int id : manager.getAppWidgetIds(new ComponentName(c, kind))) ids.add(id);
        }
        return ids;
    }

    static int sizeOf(AppWidgetManager manager, int id) {
        AppWidgetProviderInfo info = manager.getAppWidgetInfo(id);
        for (int i = 0; info != null && i < SIZE_CLASSES.length; i++) {
            if (info.provider.getClassName().equals(SIZE_CLASSES[i].getName())) return i;
        }
        return 2;
    }

    static void renderAll(Context c) {
        AppWidgetManager manager = AppWidgetManager.getInstance(c);
        for (int id : placed(c)) render(c, manager, id);
    }

    static void render(Context c, AppWidgetManager manager, int id) {
        int[] base = SIZE_DP[sizeOf(manager, id)];
        Prefs prefs = new Prefs(c);
        Config.adopt(prefs, id);
        Config config = Config.load(prefs, id);
        Bundle size = manager.getAppWidgetOptions(id);
        float density = c.getResources().getDisplayMetrics().density;
        // 세로 화면의 위젯 크기(dp). 런처가 알려 주지 않으면 종류별 처음 크기로 본다.
        int w = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int h = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        w = Math.min(w > 0 ? w : base[0], 420);
        h = Math.min(h > 0 ? h : base[1], 420);
        String text = Quotes.current(c, id);
        RemoteViews views = new RemoteViews(c.getPackageName(), R.layout.widget);
        views.setImageViewBitmap(R.id.text, new Style(config).draw(c, (int) (w * density), (int) (h * density), text));
        views.setContentDescription(R.id.text, text);
        views.setOnClickPendingIntent(R.id.text, Tap.intent(c, id, config));
        manager.updateAppWidget(id, views);
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        for (int id : ids) render(context, manager, id);
        if (!Quotes.stale(context)) return;
        final Context app = context.getApplicationContext();
        final BroadcastReceiver.PendingResult pending = goAsync();
        new Thread() {
            @Override
            public void run() {
                try {
                    if (Quotes.refresh(app)) renderAll(app);
                } finally {
                    if (pending != null) pending.finish();
                }
            }
        }.start();
    }

    @Override
    public void onDeleted(Context context, int[] ids) {
        for (int id : ids) Config.remove(new Prefs(context), id);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        render(context, manager, id);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (NEXT.equals(intent.getAction())) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            if (id == AppWidgetManager.INVALID_APPWIDGET_ID) return;
            Config.advance(new Prefs(context), id, Quotes.today());
            render(context, AppWidgetManager.getInstance(context), id);
        } else {
            super.onReceive(context, intent);
        }
    }
}
