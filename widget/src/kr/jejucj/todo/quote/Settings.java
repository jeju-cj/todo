package kr.jejucj.todo.quote;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;

// 위젯을 놓을 때와 앱 아이콘을 눌렀을 때 뜨는 화면. 설정은 모든 위젯에 같이 적용한다.
public class Settings extends Activity {
    private Style style;
    private ImageView preview;
    private final View[] swatches = new View[Style.COLORS.length];
    private final Button[] fonts = new Button[Style.FONT_NAMES.length];
    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;

    private int dp(int value) { return (int) (value * getResources().getDisplayMetrics().density); }

    private TextView title(LinearLayout into, String text) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(15);
        view.setTextColor(0xFF17181A);
        view.setPadding(0, dp(18), 0, dp(10));
        into.addView(view);
        return view;
    }

    private static GradientDrawable box(int fill, int stroke, int strokeColor, float radius) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setStroke(stroke, strokeColor);
        d.setCornerRadius(radius);
        return d;
    }

    private void show() {
        preview.setImageBitmap(style.draw(this, getResources().getDisplayMetrics().widthPixels - dp(40), dp(150), Quotes.current(this)));
        // 글자가 잘 보이게 미리보기 바탕을 글자색의 반대로
        int c = style.color;
        boolean light = ((c >> 16) & 255) * 0.299 + ((c >> 8) & 255) * 0.587 + (c & 255) * 0.114 > 140;
        preview.setBackground(box(light ? 0xFF5B6B7E : 0xFFEDEBE6, 0, 0, dp(18)));
        for (int i = 0; i < swatches.length; i++) {
            boolean on = Style.COLORS[i] == style.color;
            swatches[i].setBackground(box(Style.COLORS[i], dp(on ? 4 : 1), on ? 0xFF5257D9 : 0xFFC9CCD2, dp(30)));
        }
        for (int i = 0; i < fonts.length; i++) {
            boolean on = i == style.font;
            fonts[i].setBackground(box(on ? 0xFF17181A : 0xFFF1F2F4, 0, 0, dp(10)));
            fonts[i].setTextColor(on ? 0xFFFFFFFF : 0xFF17181A);
        }
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        widgetId = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        setResult(RESULT_CANCELED, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        style = Style.load(this);

        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setPadding(dp(20), dp(20), dp(20), dp(20));
        page.setBackgroundColor(0xFFFFFFFF);

        preview = new ImageView(this);
        page.addView(preview, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(150)));

        title(page, "글자색");
        LinearLayout row = null;
        for (int i = 0; i < Style.COLORS.length; i++) {
            if (i % 4 == 0) {
                row = new LinearLayout(this);
                page.addView(row);
            }
            final int color = Style.COLORS[i];
            LinearLayout cell = new LinearLayout(this);
            cell.setOrientation(LinearLayout.VERTICAL);
            cell.setGravity(Gravity.CENTER_HORIZONTAL);
            cell.setPadding(0, 0, 0, dp(10));
            swatches[i] = new View(this);
            cell.addView(swatches[i], new LinearLayout.LayoutParams(dp(44), dp(44)));
            TextView name = new TextView(this);
            name.setText(Style.COLOR_NAMES[i]);
            name.setTextSize(12);
            name.setTextColor(0xFF777B83);
            cell.addView(name);
            cell.setContentDescription(Style.COLOR_NAMES[i]);
            cell.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { style.color = color; show(); }
            });
            row.addView(cell, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        }

        title(page, "글씨체");
        LinearLayout faces = new LinearLayout(this);
        for (int i = 0; i < Style.FONT_NAMES.length; i++) {
            final int font = i;
            fonts[i] = new Button(this);
            fonts[i].setText(Style.FONT_NAMES[i]);
            fonts[i].setTypeface(Style.face(this, i));
            fonts[i].setPadding(0, 0, 0, 0);
            fonts[i].setMinWidth(0);
            fonts[i].setMinimumWidth(0);
            fonts[i].setStateListAnimator(null);
            fonts[i].setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { style.font = font; show(); }
            });
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, dp(48), 1);
            params.setMargins(dp(2), 0, dp(2), 0);
            faces.addView(fonts[i], params);
        }
        page.addView(faces);

        final TextView sizeTitle = title(page, "글자 크기 " + style.size);
        SeekBar size = new SeekBar(this);
        size.setMax(Style.MAX_SP - Style.MIN_SP);
        size.setProgress(style.size - Style.MIN_SP);
        size.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar bar, int value, boolean user) {
                style.size = Style.MIN_SP + value;
                sizeTitle.setText("글자 크기 " + style.size);
                show();
            }
            public void onStartTrackingTouch(SeekBar bar) {}
            public void onStopTrackingTouch(SeekBar bar) {}
        });
        page.addView(size);

        Button done = new Button(this);
        done.setText("저장");
        done.setTextColor(0xFFFFFFFF);
        done.setBackground(box(0xFF17181A, 0, 0, dp(12)));
        done.setStateListAnimator(null);
        done.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { save(); }
        });
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(50));
        params.setMargins(0, dp(22), 0, 0);
        page.addView(done, params);

        ScrollView scroll = new ScrollView(this);
        scroll.setFitsSystemWindows(true);
        scroll.setBackgroundColor(0xFFFFFFFF);
        scroll.addView(page);
        setContentView(scroll);
        show();
        // 앱만 연 경우에도 새 문구를 받아 둔다
        if (Quotes.stale(this)) {
            new Thread() {
                @Override
                public void run() { if (Quotes.refresh(getApplicationContext())) QuoteWidget.renderAll(getApplicationContext()); }
            }.start();
        }
    }

    private void save() {
        style.save(this);
        QuoteWidget.renderAll(this);
        if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
            QuoteWidget.render(this, AppWidgetManager.getInstance(this), widgetId);
            setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        } else {
            Toast.makeText(this, "저장했어요. 홈 화면을 길게 눌러 '한마디' 위젯을 놓으세요.", Toast.LENGTH_LONG).show();
        }
        finish();
    }
}
