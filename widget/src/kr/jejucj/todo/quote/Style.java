package kr.jejucj.todo.quote;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Typeface;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;

// 고른 색·크기·글씨체와, 그대로 글자를 그림으로 그리기.
final class Style {
    static final String[] COLOR_NAMES = {"흰색", "검정", "크림", "귤", "바다", "초록", "분홍", "남색"};
    static final int[] COLORS = {0xFFFFFFFF, 0xFF17181A, 0xFFF6E7C8, 0xFFFF9F43, 0xFF7FD6E8, 0xFF9FD8A8, 0xFFFFB3C1, 0xFF24306B};
    static final String[] FONT_NAMES = {"고딕", "명조", "손글씨", "붓글씨", "둥근"};
    private static final String[] FONT_FILES = {null, "myeongjo.ttf", "pen.ttf", "brush.ttf", "round.ttf"};
    static final int MIN_SP = 12;
    static final int MAX_SP = 36;

    int color = 0xFFFFFFFF;
    int font = 0;
    int size = 18;

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("widget", Context.MODE_PRIVATE); }

    static Style load(Context c) {
        Style s = new Style();
        SharedPreferences p = prefs(c);
        s.color = p.getInt("color", s.color);
        s.font = Math.max(0, Math.min(FONT_FILES.length - 1, p.getInt("font", s.font)));
        s.size = Math.max(MIN_SP, Math.min(MAX_SP, p.getInt("size", s.size)));
        return s;
    }

    void save(Context c) { prefs(c).edit().putInt("color", color).putInt("font", font).putInt("size", size).apply(); }

    static Typeface face(Context c, int font) {
        return FONT_FILES[font] == null ? Typeface.DEFAULT_BOLD : Typeface.createFromAsset(c.getAssets(), FONT_FILES[font]);
    }

    Bitmap draw(Context c, int width, int height, String text) {
        float density = c.getResources().getDisplayMetrics().density;
        float scaled = c.getResources().getDisplayMetrics().scaledDensity;
        TextPaint paint = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
        paint.setTypeface(face(c, font));
        paint.setColor(color);
        // 밝은 글자에는 어두운 그림자, 어두운 글자에는 밝은 그림자
        boolean light = Color.red(color) * 0.299 + Color.green(color) * 0.587 + Color.blue(color) * 0.114 > 140;
        paint.setShadowLayer(4 * density, 0, density, light ? 0xB0000000 : 0xD0FFFFFF);
        int pad = (int) (8 * density);
        int room = Math.max(1, width - pad * 2);
        float sp = size;
        StaticLayout layout;
        while (true) {
            paint.setTextSize(sp * scaled);
            final TextPaint measured = paint;
            String wrapped = Pick.wrap(text, room, new Pick.Measure() {
                public float width(String s) { return measured.measureText(s); }
            });
            layout = new StaticLayout(wrapped, paint, room, Layout.Alignment.ALIGN_CENTER, 1.15f, 0, false);
            // 위젯보다 길면 다 보일 때까지 글자를 줄인다
            if (layout.getHeight() <= height - pad || sp <= 9) break;
            sp -= 1;
        }
        Bitmap bitmap = Bitmap.createBitmap(Math.max(1, width), Math.max(1, height), Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        canvas.translate(pad, Math.max(0, (height - layout.getHeight()) / 2));
        layout.draw(canvas);
        return bitmap;
    }
}
