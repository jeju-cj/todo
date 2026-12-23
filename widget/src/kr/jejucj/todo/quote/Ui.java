package kr.jejucj.todo.quote;

import android.content.Context;
import android.graphics.Canvas;
import android.graphics.ColorFilter;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.view.Gravity;
import android.view.View;
import android.widget.LinearLayout;
import android.widget.TextView;

// 할 일 앱과 같은 색과 모양(styles.css의 기본 테마)
final class Ui {
    static final int BG = 0xFFFFFFFF;
    static final int INK = 0xFF17181A;
    static final int INK2 = 0xFF6B6F76;
    static final int INK3 = 0xFF9A9EA5;
    static final int LINE = 0xFFECECEF;

    final Context c;
    Ui(Context c) { this.c = c; }

    int dp(float value) { return (int) (value * c.getResources().getDisplayMetrics().density + 0.5f); }

    static GradientDrawable box(int fill, float radius) {
        GradientDrawable d = new GradientDrawable();
        d.setColor(fill);
        d.setCornerRadius(radius);
        return d;
    }

    TextView text(String value, float sp, int color, boolean bold) {
        TextView view = new TextView(c);
        view.setText(value);
        view.setTextSize(sp);
        view.setTextColor(color);
        view.setIncludeFontPadding(false);
        if (bold) view.setTypeface(Typeface.DEFAULT_BOLD);
        return view;
    }

    LinearLayout column() {
        LinearLayout box = new LinearLayout(c);
        box.setOrientation(LinearLayout.VERTICAL);
        return box;
    }

    // 작은 제목이 붙은 한 칸. 아래에 얇은 줄.
    LinearLayout section(LinearLayout page, View head) {
        LinearLayout box = column();
        box.setPadding(dp(20), dp(12), dp(20), dp(12));
        box.addView(head);
        page.addView(box);
        View line = new View(c);
        line.setBackgroundColor(LINE);
        page.addView(line, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(1)));
        return box;
    }

    TextView label(String value) {
        TextView view = text(value, 12, INK2, false);
        view.setPadding(dp(4), 0, 0, dp(8));
        return view;
    }

    // 고른 것은 검은 바탕
    void select(View cell, boolean on) {
        cell.setBackground(box(on ? INK : 0, dp(12)));
        cell.setSelected(on);
        paint(cell, on ? BG : INK2);
    }

    private void paint(View view, int color) {
        if (view instanceof TextView) {
            ((TextView) view).setTextColor(color);
        } else if (view instanceof LinearLayout) {
            LinearLayout group = (LinearLayout) view;
            for (int i = 0; i < group.getChildCount(); i++) paint(group.getChildAt(i), color);
        } else if (view.getTag() instanceof GradientDrawable) {
            ((GradientDrawable) view.getTag()).setStroke(Math.max(1, dp(1.5f)), color);
        }
    }

    LinearLayout cell() {
        LinearLayout box = column();
        box.setGravity(Gravity.CENTER);
        box.setMinimumHeight(dp(40));
        return box;
    }

    // 색 동그라미. 고르면 바깥에 검은 테. 투명은 바둑판.
    static final class Dot extends Drawable {
        private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final int color;
        private final boolean on;
        private final float density;

        Dot(int color, boolean on, float density) {
            this.color = color;
            this.on = on;
            this.density = density;
        }

        @Override
        public void draw(Canvas canvas) {
            float x = getBounds().exactCenterX();
            float y = getBounds().exactCenterY();
            float r = Math.min(getBounds().width(), getBounds().height()) / 2f - 4 * density;
            paint.setStyle(Paint.Style.FILL);
            if ((color >>> 24) == 0) {
                canvas.save();
                Path circle = new Path();
                circle.addCircle(x, y, r, Path.Direction.CW);
                canvas.clipPath(circle);
                float step = 5 * density;
                for (int i = 0; y - r + i * step < y + r; i++) {
                    for (int j = 0; x - r + j * step < x + r; j++) {
                        paint.setColor((i + j) % 2 == 0 ? 0xFFD5D7DC : 0xFFFFFFFF);
                        canvas.drawRect(x - r + j * step, y - r + i * step, x - r + (j + 1) * step, y - r + (i + 1) * step, paint);
                    }
                }
                canvas.restore();
            } else {
                paint.setColor(color);
                canvas.drawCircle(x, y, r, paint);
            }
            paint.setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(density);
            paint.setColor(0x22000000);
            canvas.drawCircle(x, y, r, paint);
            if (on) {
                paint.setStrokeWidth(1.8f * density);
                paint.setColor(INK);
                canvas.drawCircle(x, y, r + 3 * density, paint);
            }
        }

        @Override public void setAlpha(int alpha) { paint.setAlpha(alpha); }
        @Override public void setColorFilter(ColorFilter filter) { paint.setColorFilter(filter); }
        @Override public int getOpacity() { return PixelFormat.TRANSLUCENT; }
    }
}
