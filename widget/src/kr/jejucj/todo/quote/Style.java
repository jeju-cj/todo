package kr.jejucj.todo.quote;

import android.content.Context;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.RectF;
import android.graphics.Typeface;
import android.text.Layout;
import android.text.StaticLayout;
import android.text.TextPaint;

// 고른 색·크기·글씨체와, 그대로 글자를 그림으로 그리기.
final class Style {
    static final String[] COLOR_NAMES = {"흰색", "검정", "크림", "귤", "바다", "초록", "분홍", "남색"};
    static final int[] COLORS = {0xFFFFFFFF, 0xFF17181A, 0xFFF6E7C8, 0xFFFF9F43, 0xFF7FD6E8, 0xFF9FD8A8, 0xFFFFB3C1, 0xFF24306B};
    // 첫 번째는 투명
    static final String[] BACK_NAMES = {"투명", "흰색", "검정", "크림", "남색", "초록", "귤", "분홍"};
    static final int[] BACKS = {0x00000000, 0xFFFFFFFF, 0xFF17181A, 0xFFF6E7C8, 0xFF24306B, 0xFF1F6F5C, 0xFFFF9F43, 0xFFFFB3C1};
    static final String[] FONT_NAMES = {"고딕", "명조", "손글씨", "붓", "둥근", "개구", "주아", "도현", "굵은", "바탕", "돋움", "감자꽃", "멜로디"};
    // 고른 값은 순번으로 저장하므로 새 글씨체는 뒤에만 더한다
    private static final String[] FONT_FILES = {null, "myeongjo.ttf", "pen.ttf", "brush.ttf", "round.ttf", "gaegu.ttf", "jua.ttf",
            "dohyeon.ttf", "blackhan.ttf", "batang.ttf", "dodum.ttf", "gamja.ttf", "melody.ttf"};

    int color = 0xFFFFFFFF;
    int back = 0;
    int font = 0;
    int scale = 100; // 글자 크기: 꽉 차는 크기의 %

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("widget", Context.MODE_PRIVATE); }

    static Style load(Context c) {
        Style s = new Style();
        SharedPreferences p = prefs(c);
        s.color = p.getInt("color", s.color);
        s.back = p.getInt("back", s.back);
        s.font = Math.max(0, Math.min(FONT_FILES.length - 1, p.getInt("font", s.font)));
        s.scale = p.getInt("scale", s.scale);
        return s;
    }

    void save(Context c) { prefs(c).edit().putInt("color", color).putInt("back", back).putInt("font", font).putInt("scale", scale).apply(); }

    private static final Typeface[] LOADED = new Typeface[13];

    static Typeface face(Context c, int font) {
        if (FONT_FILES[font] == null) return Typeface.DEFAULT_BOLD;
        if (LOADED[font] == null) LOADED[font] = Typeface.createFromAsset(c.getAssets(), FONT_FILES[font]);
        return LOADED[font];
    }

    Bitmap draw(Context c, int width, int height, String text) {
        float density = c.getResources().getDisplayMetrics().density;
        width = Math.max(1, width);
        height = Math.max(1, height);
        Bitmap bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888);
        Canvas canvas = new Canvas(bitmap);
        boolean clear = Color.alpha(back) == 0;
        if (!clear) {
            Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);
            fill.setColor(back);
            canvas.drawRoundRect(new RectF(0, 0, width, height), 20 * density, 20 * density, fill);
        }
        final TextPaint paint = new TextPaint(Paint.ANTI_ALIAS_FLAG | Paint.SUBPIXEL_TEXT_FLAG);
        paint.setTypeface(face(c, font));
        paint.setColor(color);
        // 투명 배경에서만 그림자: 밝은 글자에는 어둡게, 어두운 글자에는 밝게
        if (clear) {
            boolean light = Color.red(color) * 0.299 + Color.green(color) * 0.587 + Color.blue(color) * 0.114 > 140;
            paint.setShadowLayer(4 * density, 0, density, light ? 0xB0000000 : 0xD0FFFFFF);
        }
        int padX = (int) (12 * density);
        int padY = (int) (8 * density);
        int room = Math.max(1, width - padX * 2);
        // 위젯 크기에 맞춰 가장 큰 글자로
        int px = Pick.fit(text, room, height - padY * 2, 1.3f, (int) (9 * density), (int) (72 * density), new Pick.Sized() {
            public float width(String s, int size) {
                paint.setTextSize(size);
                return paint.measureText(s);
            }
        });
        px = Pick.scale(px, scale, (int) (9 * density));
        paint.setTextSize(px);
        String wrapped = Pick.wrap(text, room, new Pick.Measure() {
            public float width(String s) { return paint.measureText(s); }
        });
        StaticLayout layout = new StaticLayout(wrapped, paint, room, Layout.Alignment.ALIGN_CENTER, 1.1f, 0, false);
        canvas.translate(padX, Math.max(0, (height - layout.getHeight()) / 2));
        layout.draw(canvas);
        return bitmap;
    }
}
