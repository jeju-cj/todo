package kr.jejucj.todo.quote;

import java.util.ArrayList;
import java.util.List;

// 안드로이드에 기대지 않는 규칙: 그날의 문구, 줄바꿈, 받은 목록 검사.
public final class Pick {
    public interface Measure { float width(String text); }

    private static final int STRIDE = 37; // src/core/quotes.js의 STRIDE와 같아야 한다

    public static long day(int year, int month, int date) {
        java.util.Calendar c = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC"));
        c.clear();
        c.set(year, month - 1, date);
        return c.getTimeInMillis() / 86400000L;
    }

    public static int index(long day, int offset, int size) {
        return (int) ((day * STRIDE + offset) % size);
    }

    public static String wrap(String text, float max, Measure m) {
        StringBuilder out = new StringBuilder();
        String line = "";
        for (String word : text.split(" ")) {
            String next = line.isEmpty() ? word : line + " " + word;
            if (m.width(next) <= max) { line = next; continue; }
            if (!line.isEmpty()) out.append(line).append('\n');
            line = word;
            while (line.length() > 1 && m.width(line) > max) {
                int n = line.length() - 1;
                while (n > 1 && m.width(line.substring(0, n)) > max) n--;
                out.append(line, 0, n).append('\n');
                line = line.substring(n);
            }
        }
        return out.append(line).toString();
    }

    // 문구 목록이 아니면 null
    public static List<String> parse(String body) {
        List<String> list = new ArrayList<String>();
        for (String line : body.split("\n")) {
            String text = line.trim();
            if (text.isEmpty()) continue;
            if (text.startsWith("<") || text.length() > 200) return null;
            list.add(text);
        }
        return list.size() >= 50 ? list : null;
    }
}
