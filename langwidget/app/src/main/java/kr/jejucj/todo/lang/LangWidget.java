package kr.jejucj.todo.lang;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

/** 오늘의 영어·중국어 위젯 공통. 그릴 때는 기기에 담아 둔 값을 쓰고, 새로 읽기는 Refresh가 한다. */
abstract class LangWidget extends AppWidgetProvider {
    abstract String lang();

    @Override
    public void onUpdate(Context c, AppWidgetManager m, int[] ids) {
        drawAll(c);
        Refresh.schedule(c);
        Refresh.runNow(c); // 3시간마다 시스템이 부를 때 함께 새로 읽는다
    }

    @Override
    public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle options) {
        draw(c, m, id, lang());
    }

    static void drawAll(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (int id : m.getAppWidgetIds(new ComponentName(c, EnWidget.class))) draw(c, m, id, "en");
        for (int id : m.getAppWidgetIds(new ComponentName(c, ZhWidget.class))) draw(c, m, id, "zh");
    }

    static void draw(Context c, AppWidgetManager m, int id, String lang) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget_lang);
        JSONObject x = Data.current(c, lang);
        String today = Data.today();
        Bundle o = m.getAppWidgetOptions(id);
        int h = o == null ? 110 : o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 110);
        if (x == null) {
            v.setTextViewText(R.id.label, Data.title(lang));
            v.setTextViewText(R.id.phrase, Data.token(c).isEmpty() ? "눌러서 토큰을 넣어 주세요" : "아직 올라온 표현이 없어요");
            v.setViewVisibility(R.id.sub, View.GONE);
            v.setViewVisibility(R.id.meaning, View.GONE);
            v.setViewVisibility(R.id.example, View.GONE);
        } else {
            String date = x.optString("date");
            v.setTextViewText(R.id.label, date.equals(today) ? Data.title(lang) : Data.title(lang) + " · " + date.substring(5).replace('-', '/'));
            v.setTextViewText(R.id.phrase, x.optString("phrase"));
            String sub = join(x.optString("pinyin"), x.optString("pron"));
            text(v, R.id.sub, sub);
            text(v, R.id.meaning, x.optString("meaning"));
            String ex = join3(x.optString("example"), x.optString("examplePinyin"), x.optString("exampleKo"));
            text(v, R.id.example, h >= 150 ? ex : "");
        }
        Intent open = new Intent(c, MainActivity.class).putExtra("lang", lang).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        v.setOnClickPendingIntent(R.id.root, PendingIntent.getActivity(c, "zh".equals(lang) ? 2 : 1, open,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        m.updateAppWidget(id, v);
    }

    private static void text(RemoteViews v, int id, String s) {
        boolean has = s != null && !s.trim().isEmpty();
        v.setViewVisibility(id, has ? View.VISIBLE : View.GONE);
        if (has) v.setTextViewText(id, s);
    }
    private static String join(String a, String b) {
        a = a == null ? "" : a.trim();
        b = b == null ? "" : b.trim();
        if (a.isEmpty()) return b;
        return b.isEmpty() ? a : a + "  ·  " + b;
    }
    private static String join3(String a, String b, String c) {
        StringBuilder s = new StringBuilder();
        for (String x : new String[]{a, b, c}) if (x != null && !x.trim().isEmpty()) { if (s.length() > 0) s.append('\n'); s.append(x.trim()); }
        return s.toString();
    }
}
