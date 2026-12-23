package kr.jejucj.todo.quote;

import android.app.Activity;
import android.app.Dialog;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProviderInfo;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.BaseAdapter;
import android.widget.HorizontalScrollView;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ListView;
import android.widget.ScrollView;
import android.widget.SeekBar;
import android.widget.TextView;
import android.widget.Toast;
import java.util.Calendar;
import java.util.Collections;
import java.util.List;

// 위젯을 놓을 때, 위젯을 눌렀을 때, 앱 아이콘을 눌렀을 때 뜨는 화면. 설정은 모든 위젯에 같이 적용한다.
public class Settings extends Activity {
    private static final String[] DAYS = {"일요일", "월요일", "화요일", "수요일", "목요일", "금요일", "토요일"};

    private Ui ui;
    private Style style;
    private ImageView preview;
    private int widgetId = AppWidgetManager.INVALID_APPWIDGET_ID;
    private int sizeChoice = 2;
    private int tap;
    private String app = "";
    private boolean backTab; // 색 줄이 지금 배경색을 고르는 중인지
    private final LinearLayout[] sizes = new LinearLayout[QuoteWidget.SIZE_NAMES.length];
    private final View[] dots = new View[8];
    private final TextView[] colorTabs = new TextView[2];
    private final LinearLayout[] fonts = new LinearLayout[Style.FONT_NAMES.length];
    private final LinearLayout[] taps = new LinearLayout[Tap.NAMES.length];
    private HorizontalScrollView fontScroll;
    private TextView scaleValue;

    private boolean adding() { return widgetId != AppWidgetManager.INVALID_APPWIDGET_ID; }

    private void show() {
        int[] size = QuoteWidget.SIZE_DP[sizeChoice];
        int width = ui.dp(size[0]);
        int height = ui.dp(size[1]);
        Bitmap drawn = style.draw(this, width, height, Quotes.current(this));
        float scale = Math.min(1f, Math.min((getResources().getDisplayMetrics().widthPixels - ui.dp(56)) / (float) width, ui.dp(164) / (float) height));
        preview.setImageBitmap(Bitmap.createScaledBitmap(drawn, Math.max(1, (int) (width * scale)), Math.max(1, (int) (height * scale)), true));

        for (int i = 0; i < sizes.length; i++) if (sizes[i] != null) ui.select(sizes[i], i == sizeChoice);
        ui_tab(colorTabs[0], !backTab);
        ui_tab(colorTabs[1], backTab);
        int[] colors = backTab ? Style.BACKS : Style.COLORS;
        String[] names = backTab ? Style.BACK_NAMES : Style.COLOR_NAMES;
        int picked = backTab ? style.back : style.color;
        for (int i = 0; i < dots.length; i++) {
            dots[i].setBackground(new Ui.Dot(colors[i], colors[i] == picked, getResources().getDisplayMetrics().density));
            dots[i].setContentDescription((backTab ? "배경 " : "글자 ") + names[i]);
        }
        for (int i = 0; i < fonts.length; i++) ui.select(fonts[i], i == style.font);
        scaleValue.setText(style.scale >= 100 ? "자동" : style.scale + "%");
        for (int i = 0; i < taps.length; i++) {
            ((TextView) taps[i].getChildAt(0)).setText(i == Tap.APP && tap == Tap.APP && !app.isEmpty() ? label(app) + " 열기" : Tap.NAMES[i]);
            ui.select(taps[i], i == tap);
        }
    }

    private void ui_tab(TextView tab, boolean on) {
        tab.setTextColor(on ? Ui.INK : Ui.INK3);
        tab.setPaintFlags(on ? tab.getPaintFlags() | android.graphics.Paint.UNDERLINE_TEXT_FLAG : tab.getPaintFlags() & ~android.graphics.Paint.UNDERLINE_TEXT_FLAG);
    }

    private String label(String name) {
        try {
            PackageManager pm = getPackageManager();
            return pm.getApplicationLabel(pm.getApplicationInfo(name, 0)).toString();
        } catch (PackageManager.NameNotFoundException e) {
            return "(지워진 앱)";
        }
    }

    private LinearLayout.LayoutParams weighted() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1);
        params.setMargins(ui.dp(2), 0, ui.dp(2), 0);
        return params;
    }

    // '한마디'를 큰 글자 자리에, 옆에 날짜와 요일
    private View header() {
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(ui.dp(22), ui.dp(16), ui.dp(12), ui.dp(12));
        TextView name = ui.text("한마디", 40, Ui.INK, false);
        name.setTypeface(Typeface.create("sans-serif-light", Typeface.NORMAL));
        row.addView(name);
        Calendar now = Calendar.getInstance();
        LinearLayout date = ui.column();
        date.setPadding(ui.dp(14), 0, 0, 0);
        date.addView(ui.text((now.get(Calendar.MONTH) + 1) + "월 " + now.get(Calendar.DAY_OF_MONTH) + "일", 17, Ui.INK, true));
        TextView day = ui.text(DAYS[now.get(Calendar.DAY_OF_WEEK) - 1], 13, Ui.INK2, false);
        day.setPadding(0, ui.dp(3), 0, 0);
        date.addView(day);
        row.addView(date, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        TextView save = ui.text(adding() ? "취소" : "저장", 15, Ui.INK, true);
        save.setPadding(ui.dp(12), ui.dp(14), ui.dp(12), ui.dp(14));
        save.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                if (adding()) finish(); else save();
            }
        });
        row.addView(save);
        return row;
    }

    private void buildSizes(LinearLayout page) {
        LinearLayout box = ui.section(page, ui.label("크기"));
        LinearLayout row = new LinearLayout(this);
        int[][] shapes = {{16, 16}, {30, 9}, {30, 17}, {24, 24}};
        for (int i = 0; i < sizes.length; i++) {
            final int index = i;
            sizes[i] = ui.cell();
            sizes[i].setPadding(0, ui.dp(6), 0, ui.dp(8));
            LinearLayout frame = ui.cell();
            frame.setMinimumHeight(0);
            View shape = new View(this);
            GradientDrawable outline = Ui.box(0, ui.dp(4));
            shape.setBackground(outline);
            shape.setTag(outline);
            frame.addView(shape, new LinearLayout.LayoutParams(ui.dp(shapes[i][0]), ui.dp(shapes[i][1])));
            sizes[i].addView(frame, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, ui.dp(26)));
            sizes[i].addView(ui.text(QuoteWidget.SIZE_NAMES[i], 13, Ui.INK2, false));
            sizes[i].setContentDescription("크기 " + QuoteWidget.SIZE_NAMES[i]);
            sizes[i].setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { sizeChoice = index; show(); }
            });
            row.addView(sizes[i], weighted());
        }
        box.addView(row);
    }

    private void buildColors(LinearLayout page) {
        LinearLayout head = new LinearLayout(this);
        head.addView(ui.label("색"), new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        for (int i = 0; i < 2; i++) {
            final boolean back = i == 1;
            colorTabs[i] = ui.text(back ? "배경" : "글자", 14, Ui.INK, true);
            colorTabs[i].setPadding(ui.dp(10), 0, ui.dp(4), ui.dp(10));
            colorTabs[i].setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { backTab = back; show(); }
            });
            head.addView(colorTabs[i]);
        }
        LinearLayout box = ui.section(page, head);
        LinearLayout row = new LinearLayout(this);
        for (int i = 0; i < dots.length; i++) {
            final int index = i;
            dots[i] = new View(this);
            dots[i].setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    if (backTab) style.back = Style.BACKS[index]; else style.color = Style.COLORS[index];
                    show();
                }
            });
            row.addView(dots[i], new LinearLayout.LayoutParams(0, ui.dp(40), 1));
        }
        box.addView(row);
    }

    private void buildFonts(LinearLayout page) {
        LinearLayout box = ui.section(page, ui.label("글씨체 " + Style.FONT_NAMES.length + "가지, 옆으로 밀어 보세요"));
        fontScroll = new HorizontalScrollView(this);
        fontScroll.setHorizontalScrollBarEnabled(false);
        LinearLayout row = new LinearLayout(this);
        for (int i = 0; i < fonts.length; i++) {
            final int index = i;
            fonts[i] = ui.cell();
            fonts[i].setPadding(0, ui.dp(5), 0, ui.dp(7));
            TextView sample = ui.text("한글", 21, Ui.INK2, false);
            sample.setTypeface(Style.face(this, i));
            sample.setIncludeFontPadding(true);
            fonts[i].addView(sample);
            fonts[i].addView(ui.text(Style.FONT_NAMES[i], 11, Ui.INK2, false));
            fonts[i].setContentDescription("글씨체 " + Style.FONT_NAMES[i]);
            fonts[i].setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { style.font = index; show(); }
            });
            row.addView(fonts[i], new LinearLayout.LayoutParams(ui.dp(64), LinearLayout.LayoutParams.WRAP_CONTENT));
        }
        fontScroll.addView(row);
        box.addView(fontScroll);
    }

    private void buildScale(LinearLayout page) {
        LinearLayout head = new LinearLayout(this);
        head.addView(ui.label("글자 크기"), new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        scaleValue = ui.text("", 14, Ui.INK, true);
        scaleValue.setPadding(0, 0, ui.dp(4), ui.dp(8));
        head.addView(scaleValue);
        LinearLayout box = ui.section(page, head);
        LinearLayout row = new LinearLayout(this);
        row.setGravity(Gravity.CENTER_VERTICAL);
        row.setPadding(ui.dp(4), 0, ui.dp(4), 0);
        row.addView(ui.text("가", 12, Ui.INK, false));
        SeekBar bar = new SeekBar(this);
        bar.setMax(60); // 40% ~ 100%
        bar.setProgress(Math.max(0, Math.min(60, style.scale - 40)));
        bar.setProgressTintList(android.content.res.ColorStateList.valueOf(Ui.INK));
        bar.setThumbTintList(android.content.res.ColorStateList.valueOf(Ui.INK));
        bar.setContentDescription("글자 크기");
        bar.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            public void onProgressChanged(SeekBar b, int value, boolean user) {
                style.scale = 40 + value;
                show();
            }
            public void onStartTrackingTouch(SeekBar b) {}
            public void onStopTrackingTouch(SeekBar b) {}
        });
        row.addView(bar, new LinearLayout.LayoutParams(0, ui.dp(36), 1));
        row.addView(ui.text("가", 22, Ui.INK, false));
        box.addView(row);
    }

    private void buildTaps(LinearLayout page) {
        LinearLayout box = ui.section(page, ui.label("위젯을 누르면"));
        LinearLayout row = new LinearLayout(this);
        for (int i = 0; i < taps.length; i++) {
            final int index = i;
            taps[i] = ui.cell();
            TextView name = ui.text(Tap.NAMES[i], 14, Ui.INK2, false);
            name.setSingleLine(true);
            name.setEllipsize(android.text.TextUtils.TruncateAt.END);
            name.setPadding(ui.dp(4), 0, ui.dp(4), 0);
            taps[i].addView(name);
            taps[i].setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    if (index == Tap.APP) { pickApp(); return; }
                    tap = index;
                    show();
                }
            });
            row.addView(taps[i], weighted());
        }
        box.addView(row);
    }

    private void pickApp() {
        final PackageManager pm = getPackageManager();
        final List<ResolveInfo> found = pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0);
        Collections.sort(found, new ResolveInfo.DisplayNameComparator(pm));
        final Dialog dialog = new Dialog(this, android.R.style.Theme_Material_Light_NoActionBar);

        LinearLayout page = ui.column();
        page.setBackgroundColor(Ui.BG);
        page.setFitsSystemWindows(true);
        LinearLayout head = new LinearLayout(this);
        head.setGravity(Gravity.CENTER_VERTICAL);
        head.setPadding(ui.dp(22), ui.dp(16), ui.dp(12), ui.dp(12));
        LinearLayout titles = ui.column();
        titles.addView(ui.text("열 앱 고르기", 19, Ui.INK, true));
        TextView sub = ui.text("위젯을 누르면 열립니다", 13, Ui.INK2, false);
        sub.setPadding(0, ui.dp(4), 0, 0);
        titles.addView(sub);
        head.addView(titles, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        TextView close = ui.text("닫기", 15, Ui.INK, true);
        close.setPadding(ui.dp(12), ui.dp(14), ui.dp(12), ui.dp(14));
        close.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) { dialog.dismiss(); }
        });
        head.addView(close);
        page.addView(head);

        ListView list = new ListView(this);
        list.setDivider(new android.graphics.drawable.ColorDrawable(Ui.LINE));
        list.setDividerHeight(ui.dp(1));
        list.setAdapter(new BaseAdapter() {
            public int getCount() { return found.size(); }
            public Object getItem(int position) { return found.get(position); }
            public long getItemId(int position) { return position; }
            public View getView(int position, View reuse, ViewGroup parent) {
                LinearLayout row = (LinearLayout) reuse;
                if (row == null) {
                    row = new LinearLayout(Settings.this);
                    row.setGravity(Gravity.CENTER_VERTICAL);
                    row.setPadding(ui.dp(22), ui.dp(12), ui.dp(22), ui.dp(12));
                    row.addView(new ImageView(Settings.this), new LinearLayout.LayoutParams(ui.dp(36), ui.dp(36)));
                    TextView name = ui.text("", 15, Ui.INK, false);
                    name.setPadding(ui.dp(14), 0, 0, 0);
                    row.addView(name);
                }
                ((ImageView) row.getChildAt(0)).setImageDrawable(found.get(position).loadIcon(pm));
                ((TextView) row.getChildAt(1)).setText(found.get(position).loadLabel(pm));
                return row;
            }
        });
        list.setOnItemClickListener(new AdapterView.OnItemClickListener() {
            public void onItemClick(AdapterView<?> parent, View view, int position, long id) {
                app = found.get(position).activityInfo.packageName;
                tap = Tap.APP;
                dialog.dismiss();
                show();
            }
        });
        page.addView(list, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));
        dialog.setContentView(page);
        lightBars(dialog.getWindow());
        dialog.show();
    }

    private static void lightBars(android.view.Window window) {
        window.setStatusBarColor(Ui.BG);
        window.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR);
    }

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        ui = new Ui(this);
        widgetId = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        setResult(RESULT_CANCELED, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        style = Style.load(this);
        tap = Math.max(0, Math.min(Tap.NAMES.length - 1, Style.prefs(this).getInt("action", Tap.SETUP)));
        app = Style.prefs(this).getString("app", "");
        sizeChoice = Math.max(0, Math.min(sizes.length - 1, Style.prefs(this).getInt("sizeChoice", 2)));
        // 놓여 있는 위젯에서 열었으면 그 크기로 미리 보여 준다
        AppWidgetProviderInfo placed = adding() ? AppWidgetManager.getInstance(this).getAppWidgetInfo(widgetId) : null;
        for (int i = 0; placed != null && i < sizes.length; i++) {
            if (placed.provider.getClassName().equals(QuoteWidget.SIZE_CLASSES[i].getName())) sizeChoice = i;
        }

        LinearLayout screen = ui.column();
        screen.setBackgroundColor(Ui.BG);
        screen.setFitsSystemWindows(true);
        LinearLayout page = ui.column();
        page.addView(header());

        preview = new ImageView(this);
        preview.setScaleType(ImageView.ScaleType.CENTER);
        GradientDrawable wall = new GradientDrawable(GradientDrawable.Orientation.TL_BR, new int[] {0xFF6F8FB0, 0xFFD9A58A, 0xFF40505F});
        wall.setCornerRadius(ui.dp(24));
        preview.setBackground(wall);
        LinearLayout.LayoutParams stage = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, ui.dp(184));
        stage.setMargins(ui.dp(16), 0, ui.dp(16), 0);
        page.addView(preview, stage);

        // 이미 놓는 중인 위젯의 크기는 앱이 바꾸지 못하므로, 새로 놓을 때만 보인다
        if (!adding()) buildSizes(page);
        buildColors(page);
        buildFonts(page);
        buildScale(page);
        buildTaps(page);

        ScrollView scroll = new ScrollView(this);
        scroll.addView(page);
        screen.addView(scroll, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));

        TextView main = ui.text(adding() ? "저장" : "홈 화면에 놓기", 15, Ui.BG, true);
        main.setGravity(Gravity.CENTER);
        main.setBackground(Ui.box(Ui.INK, ui.dp(16)));
        main.setOnClickListener(new View.OnClickListener() {
            public void onClick(View v) {
                if (adding()) save(); else pin();
            }
        });
        LinearLayout.LayoutParams bottom = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, ui.dp(52));
        bottom.setMargins(ui.dp(16), ui.dp(8), ui.dp(16), ui.dp(14));
        screen.addView(main, bottom);

        setContentView(screen);
        lightBars(getWindow());
        show();
        // 고른 글씨체가 보이게 옆으로 밀어 둔다
        fontScroll.post(new Runnable() {
            public void run() { fontScroll.scrollTo(Math.max(0, (style.font - 2) * ui.dp(64)), 0); }
        });
        // 앱만 연 경우에도 새 문구를 받아 둔다
        if (Quotes.stale(this)) {
            new Thread() {
                @Override
                public void run() { if (Quotes.refresh(getApplicationContext())) QuoteWidget.renderAll(getApplicationContext()); }
            }.start();
        }
    }

    // '홈 화면에 놓기'는 안드로이드 8부터. 빌드에 쓰는 SDK에 없어 이름으로 부른다.
    private void pin() {
        store();
        try {
            AppWidgetManager manager = AppWidgetManager.getInstance(this);
            Object ok = AppWidgetManager.class.getMethod("requestPinAppWidget", ComponentName.class, Bundle.class, android.app.PendingIntent.class)
                    .invoke(manager, new ComponentName(this, QuoteWidget.SIZE_CLASSES[sizeChoice]), null, null);
            if (Boolean.TRUE.equals(ok)) return;
        } catch (ReflectiveOperationException ignored) {
            // 지원하지 않는 기기는 아래 안내로
        }
        Toast.makeText(this, "홈 화면을 길게 눌러 위젯 목록에서 '한마디 " + QuoteWidget.SIZE_NAMES[sizeChoice] + "'를 놓으세요.", Toast.LENGTH_LONG).show();
    }

    private void store() {
        style.save(this);
        Style.prefs(this).edit().putInt("action", tap).putString("app", app).putInt("sizeChoice", sizeChoice).apply();
        QuoteWidget.renderAll(this);
    }

    private void save() {
        store();
        if (adding()) {
            QuoteWidget.render(this, AppWidgetManager.getInstance(this), widgetId);
            setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        } else {
            Toast.makeText(this, "저장했어요", Toast.LENGTH_SHORT).show();
        }
        finish();
    }
}
