package kr.jejucj.todo.quote;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.widget.RemoteViews;

public class QuoteWidget extends AppWidgetProvider {
    private static final String NEXT = "kr.jejucj.todo.quote.NEXT";

    static void renderAll(Context c) {
        AppWidgetManager manager = AppWidgetManager.getInstance(c);
        for (int id : manager.getAppWidgetIds(new ComponentName(c, QuoteWidget.class))) render(c, manager, id);
    }

    static void render(Context c, AppWidgetManager manager, int id) {
        Bundle size = manager.getAppWidgetOptions(id);
        float density = c.getResources().getDisplayMetrics().density;
        // 세로 화면의 위젯 크기(dp). 런처가 알려 주지 않으면 4x2쯤으로 본다.
        int w = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0);
        int h = size.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        w = Math.min(w > 0 ? w : 320, 420);
        h = Math.min(h > 0 ? h : 110, 400);
        String text = Quotes.current(c);
        RemoteViews views = new RemoteViews(c.getPackageName(), R.layout.widget);
        views.setImageViewBitmap(R.id.text, Style.load(c).draw(c, (int) (w * density), (int) (h * density), text));
        views.setContentDescription(R.id.text, text);
        Intent next = new Intent(c, QuoteWidget.class).setAction(NEXT);
        views.setOnClickPendingIntent(R.id.text, PendingIntent.getBroadcast(c, 0, next,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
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
    public void onAppWidgetOptionsChanged(Context context, AppWidgetManager manager, int id, Bundle options) {
        render(context, manager, id);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (NEXT.equals(intent.getAction())) {
            Quotes.next(context);
            renderAll(context);
        } else {
            super.onReceive(context, intent);
        }
    }
}
