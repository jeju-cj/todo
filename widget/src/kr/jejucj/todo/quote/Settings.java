package kr.jejucj.todo.quote;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.ComponentName;
import android.content.DialogInterface;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.view.ViewGroup;
import android.widget.ArrayAdapter;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.drawable.GradientDrawable;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

// 위젯을 놓을 때와 앱 아이콘을 눌렀을 때 뜨는 화면. 설정은 모든 위젯에 같이 적용한다.
public class Settings extends Activity {
    private Style style;
    private ImageView preview;
    private final View[] swatches = new View[Style.COLORS.length];
    private final Button[] fonts = new Button[Style.FONT_NAMES.length];
    private final View[] backs = new View[Style.BACKS.length];
    private final Button[] sizes = new Button[QuoteWidget.SIZE_NAMES.length];
    private final Button[] taps = new Button[Tap.NAMES.length];
    private int sizeChoice = 2;
    private int tap;
    private String app = "";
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

    private static boolean isLight(int c) {
        return ((c >> 16) & 255) * 0.299 + ((c >> 8) & 255) * 0.587 + (c & 255) * 0.114 > 140;
    }

    private void chosen(Button button, boolean on) {
        button.setBackground(box(on ? 0xFF17181A : 0xFFF1F2F4, 0, 0, dp(10)));
        button.setTextColor(on ? 0xFFFFFFFF : 0xFF17181A);
    }

    private void show() {
        int[] size = QuoteWidget.SIZE_DP[sizeChoice];
        float scale = Math.min(1f, Math.min((getResources().getDisplayMetrics().widthPixels - dp(60)) / (float) dp(size[0]), dp(160) / (float) dp(size[1])));
        Bitmap drawn = style.draw(this, dp(size[0]), dp(size[1]), Quotes.current(this));
        preview.setImageBitmap(Bitmap.createScaledBitmap(drawn, Math.max(1, (int) (drawn.getWidth() * scale)), Math.max(1, (int) (drawn.getHeight() * scale)), true));
        // 투명 배경일 때 글자가 잘 보이게 미리보기 바탕을 글자색의 반대로
        preview.setBackground(box(isLight(style.color) ? 0xFF5B6B7E : 0xFFDDDBD5, 0, 0, dp(18)));
        for (int i = 0; i < swatches.length; i++) ring(swatches[i], Style.COLORS[i], Style.COLORS[i] == style.color);
        for (int i = 0; i < backs.length; i++) ring(backs[i], i == 0 ? 0xFFE4E5E9 : Style.BACKS[i], Style.BACKS[i] == style.back);
        for (int i = 0; i < fonts.length; i++) chosen(fonts[i], i == style.font);
        for (int i = 0; i < sizes.length; i++) chosen(sizes[i], i == sizeChoice);
        for (int i = 0; i < taps.length; i++) {
            chosen(taps[i], i == tap);
            taps[i].setText(i == Tap.APP && !app.isEmpty() ? Tap.NAMES[i] + ": " + label(app) : Tap.NAMES[i]);
        }
    }

    private void ring(View view, int fill, boolean on) {
        view.setBackground(box(fill, dp(on ? 4 : 1), on ? 0xFF5257D9 : 0xFFC9CCD2, dp(30)));
    }

    private String label(String name) {
        try {
            PackageManager pm = getPackageManager();
            return pm.getApplicationLabel(pm.getApplicationInfo(name, 0)).toString();
        } catch (PackageManager.NameNotFoundException e) {
            return "(지워진 앱)";
        }
    }

    private void pickApp() {
        final PackageManager pm = getPackageManager();
        final List<ResolveInfo> found = pm.queryIntentActivities(new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0);
        Collections.sort(found, new ResolveInfo.DisplayNameComparator(pm));
        List<String> names = new ArrayList<String>();
        for (ResolveInfo info : found) names.add(info.loadLabel(pm).toString());
        ArrayAdapter<String> rows = new ArrayAdapter<String>(this, android.R.layout.simple_list_item_1, names) {
            @Override
            public View getView(int position, View reuse, ViewGroup parent) {
                TextView row = (TextView) super.getView(position, reuse, parent);
                android.graphics.drawable.Drawable icon = found.get(position).loadIcon(pm);
                icon.setBounds(0, 0, dp(34), dp(34));
                row.setCompoundDrawables(icon, null, null, null);
                row.setCompoundDrawablePadding(dp(12));
                return row;
            }
        };
        new AlertDialog.Builder(this).setTitle("열 앱 고르기").setAdapter(rows, new DialogInterface.OnClickListener() {
            public void onClick(DialogInterface dialog, int which) {
                app = found.get(which).activityInfo.packageName;
                tap = Tap.APP;
                show();
            }
        }).show();
    }

    // 한 줄에 같은 너비로 놓는 선택 단추들
    private Button[] choices(LinearLayout into, Button[] buttons, String[] names, final Pickup pickup) {
        LinearLayout line = new LinearLayout(this);
        for (int i = 0; i < names.length; i++) {
            final int index = i;
            buttons[i] = plain(names[i]);
            buttons[i].setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { pickup.pick(index); }
            });
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, dp(48), 1);
            params.setMargins(dp(2), 0, dp(2), 0);
            line.addView(buttons[i], params);
        }
        into.addView(line);
        return buttons;
    }

    private interface Pickup { void pick(int index); }

    private Button plain(String text) {
        Button button = new Button(this);
        button.setText(text);
        button.setAllCaps(false);
        button.setPadding(0, 0, 0, 0);
        button.setMinWidth(0);
        button.setMinimumWidth(0);
        button.setStateListAnimator(null);
        return button;
    }

    private void circles(LinearLayout into, View[] views, String[] names, final Pickup pickup) {
        LinearLayout row = null;
        for (int i = 0; i < names.length; i++) {
            if (i % 4 == 0) {
                row = new LinearLayout(this);
                into.addView(row);
            }
            final int index = i;
            LinearLayout cell = new LinearLayout(this);
            cell.setOrientation(LinearLayout.VERTICAL);
            cell.setGravity(Gravity.CENTER_HORIZONTAL);
            cell.setPadding(0, 0, 0, dp(10));
            views[i] = new View(this);
            cell.addView(views[i], new LinearLayout.LayoutParams(dp(40), dp(40)));
            TextView name = new TextView(this);
            name.setText(names[i]);
            name.setTextSize(12);
            name.setTextColor(0xFF777B83);
            cell.addView(name);
            cell.setContentDescription(names[i]);
            cell.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { pickup.pick(index); }
            });
            row.addView(cell, new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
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

        tap = Style.prefs(this).getInt("action", Tap.SETUP);
        app = Style.prefs(this).getString("app", "");
        sizeChoice = Math.max(0, Math.min(sizes.length - 1, Style.prefs(this).getInt("sizeChoice", 2)));
        // 놓여 있는 위젯에서 열었으면 그 크기로 미리 보여 준다
        android.appwidget.AppWidgetProviderInfo placed = widgetId == AppWidgetManager.INVALID_APPWIDGET_ID
                ? null : AppWidgetManager.getInstance(this).getAppWidgetInfo(widgetId);
        for (int i = 0; placed != null && i < sizes.length; i++) {
            if (placed.provider.getClassName().equals(QuoteWidget.SIZE_CLASSES[i].getName())) sizeChoice = i;
        }

        preview = new ImageView(this);
        preview.setScaleType(ImageView.ScaleType.CENTER);
        page.addView(preview, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(176)));

        // 이미 놓은 위젯의 크기는 앱이 바꾸지 못하므로, 새로 놓을 때만 보인다
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            title(page, "위젯 크기");
            choices(page, sizes, QuoteWidget.SIZE_NAMES, new Pickup() {
                public void pick(int i) { sizeChoice = i; show(); }
            });
        } else {
            for (int i = 0; i < sizes.length; i++) sizes[i] = plain("");
        }

        title(page, "글자색");
        circles(page, swatches, Style.COLOR_NAMES, new Pickup() {
            public void pick(int i) { style.color = Style.COLORS[i]; show(); }
        });
        title(page, "배경색");
        circles(page, backs, Style.BACK_NAMES, new Pickup() {
            public void pick(int i) { style.back = Style.BACKS[i]; show(); }
        });

        title(page, "글씨체");
        choices(page, fonts, Style.FONT_NAMES, new Pickup() {
            public void pick(int i) { style.font = i; show(); }
        });
        for (int i = 0; i < fonts.length; i++) fonts[i].setTypeface(Style.face(this, i));

        title(page, "위젯을 누르면");
        for (int i = 0; i < taps.length; i++) {
            final int index = i;
            taps[i] = plain(Tap.NAMES[i]);
            taps[i].setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) {
                    if (index == Tap.APP) { pickApp(); return; }
                    tap = index;
                    show();
                }
            });
            LinearLayout.LayoutParams line = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(44));
            line.setMargins(0, 0, 0, dp(6));
            page.addView(taps[i], line);
        }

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

        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) {
            Button place = plain("홈 화면에 놓기");
            place.setBackground(box(0xFFFFFFFF, dp(1), 0xFF17181A, dp(12)));
            place.setTextColor(0xFF17181A);
            place.setOnClickListener(new View.OnClickListener() {
                public void onClick(View v) { pin(); }
            });
            LinearLayout.LayoutParams below = new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(50));
            below.setMargins(0, dp(8), 0, 0);
            page.addView(place, below);
        }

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
        store();
        if (widgetId != AppWidgetManager.INVALID_APPWIDGET_ID) {
            QuoteWidget.render(this, AppWidgetManager.getInstance(this), widgetId);
            setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        } else {
            Toast.makeText(this, "저장했어요", Toast.LENGTH_SHORT).show();
        }
        finish();
    }
}
