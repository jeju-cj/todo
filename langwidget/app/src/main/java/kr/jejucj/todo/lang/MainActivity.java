package kr.jejucj.todo.lang;

import android.app.Activity;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.text.InputType;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

/** 오늘의 영어·중국어 전체 보기와 연동 토큰 넣기. 위젯을 누르면 이 화면이 열린다. */
public class MainActivity extends Activity {
    private static final int BG = 0xFFF8F1E2, BG2 = 0xFFEFE5D0, INK = 0xFF3B2B1A, INK2 = 0xFF6C5A45, INK3 = 0xFF9E8D75, LINE = 0xFFE6DAC2;
    private LinearLayout list;
    private TextView status;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        ScrollView scroll = new ScrollView(this);
        scroll.setBackgroundColor(BG);
        list = new LinearLayout(this);
        list.setOrientation(LinearLayout.VERTICAL);
        int p = dp(20);
        list.setPadding(p, dp(28), p, dp(40));
        scroll.addView(list);
        setContentView(scroll);
        Refresh.schedule(this);
        render();
        if (!Data.token(this).isEmpty()) refresh();
    }

    private void render() {
        list.removeAllViews();
        for (String lang : Data.LANGS) list.addView(card(lang));
        list.addView(settings());
    }

    private View card(String lang) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(BG2);
        bg.setCornerRadius(dp(18));
        box.setBackground(bg);
        box.setPadding(dp(18), dp(16), dp(18), dp(18));
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-1, -2);
        lp.bottomMargin = dp(14);
        box.setLayoutParams(lp);
        JSONObject x = Data.current(this, lang);
        String label = Data.title(lang);
        if (x != null && !x.optString("date").equals(Data.today())) label += " · " + x.optString("date").substring(5).replace('-', '/') + " 표현";
        box.addView(text(label, 12, INK3, false));
        if (x == null) {
            box.addView(text(Data.token(this).isEmpty() ? "아래에 토큰을 넣으면 보여요" : "아직 올라온 표현이 없어요", 15, INK2, false));
            return box;
        }
        TextView ph = text(x.optString("phrase"), "zh".equals(lang) ? 26 : 22, INK, true);
        ph.setPadding(0, dp(6), 0, dp(2));
        box.addView(ph);
        add(box, x.optString("pinyin"), 14, INK2);
        add(box, x.optString("pron"), 13, INK3);
        TextView me = add(box, x.optString("meaning"), 15, INK2);
        if (me != null) me.setPadding(0, dp(6), 0, 0);
        TextView ex = add(box, x.optString("example"), 15, INK);
        if (ex != null) ex.setPadding(0, dp(12), 0, 0);
        add(box, x.optString("examplePinyin"), 13, INK3);
        add(box, x.optString("exampleKo"), 13, INK3);
        TextView tip = add(box, x.optString("tip"), 13, INK3);
        if (tip != null) tip.setPadding(0, dp(10), 0, 0);
        return box;
    }

    private View settings() {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(0, dp(10), 0, 0);
        box.addView(text("연동 토큰", 13, INK2, true));
        box.addView(text("할 일 앱에 넣은 GitHub 토큰을 이 기기에 한 번 넣어 주세요. 이 앱 안에만 저장돼요.", 12, INK3, false));
        final EditText in = new EditText(this);
        in.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        in.setHint(Data.token(this).isEmpty() ? "토큰 붙여넣기" : "저장됨 · 바꿀 때만 입력");
        in.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        in.setSingleLine(true);
        box.addView(in);
        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        Button save = button("토큰 저장");
        save.setOnClickListener(v -> {
            String t = in.getText().toString().trim();
            if (!t.matches("[A-Za-z0-9_]{10,255}")) { status.setText("토큰 모양이 달라요"); return; }
            Data.setToken(this, t);
            in.setText("");
            refresh();
        });
        Button now = button("지금 새로 읽기");
        now.setOnClickListener(v -> refresh());
        row.addView(save);
        row.addView(now);
        box.addView(row);
        status = text(statusText(), 12, INK3, false);
        box.addView(status);
        TextView how = text("홈 화면을 길게 눌러 위젯 > 오늘의 외국어에서 영어·중국어 위젯을 따로 놓을 수 있어요. 매일 아침 7시 10분쯤, 그리고 이 화면을 열 때 새로 읽어요.", 12, INK3, false);
        how.setPadding(0, dp(14), 0, 0);
        box.addView(how);
        return box;
    }

    private String statusText() {
        long at = Data.prefs(this).getLong("fetched", 0);
        if (at == 0) return "";
        return new SimpleDateFormat("M/d HH:mm", Locale.KOREA).format(new Date(at)) + " · " + Data.prefs(this).getString("status", "");
    }

    private void refresh() {
        status.setText("읽는 중…");
        new Thread(() -> {
            Data.fetchAll(getApplicationContext());
            runOnUiThread(() -> {
                LangWidget.drawAll(getApplicationContext());
                render();
            });
        }).start();
    }

    private TextView add(LinearLayout box, String s, int sp, int color) {
        if (s == null || s.trim().isEmpty()) return null;
        TextView t = text(s.trim(), sp, color, false);
        box.addView(t);
        return t;
    }
    private TextView text(String s, int sp, int color, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        t.setTextColor(color);
        t.setLineSpacing(0, 1.15f);
        if (bold) t.setTypeface(Typeface.DEFAULT_BOLD);
        return t;
    }
    private Button button(String s) {
        Button btn = new Button(this);
        btn.setText(s);
        btn.setAllCaps(false);
        btn.setTextColor(INK);
        btn.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(0, -2, 1);
        lp.rightMargin = dp(8);
        btn.setLayoutParams(lp);
        return btn;
    }
    private int dp(int v) { return Math.round(v * getResources().getDisplayMetrics().density); }
}
