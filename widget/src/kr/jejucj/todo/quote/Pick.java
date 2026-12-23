package kr.jejucj.todo.quote;

import java.util.ArrayList;
import java.util.List;

// 안드로이드에 기대지 않는 규칙: 그날의 문구, 줄바꿈, 받은 목록 검사.
public final class Pick {
    public interface Measure { float width(String text); }
    public interface Sized { float width(String text, int px); }

    private static final int STEP = 37; // src/core/quotes.js의 STEP과 같아야 한다

    public static long day(int year, int month, int date) {
        java.util.Calendar c = java.util.Calendar.getInstance(java.util.TimeZone.getTimeZone("UTC"));
        c.clear();
        c.set(year, month - 1, date);
        return c.getTimeInMillis() / 86400000L;
    }

    // src/core/quotes.js의 pickIndex와 같은 계산: 한 바퀴마다 새로 섞는다
    public static int index(long day, int offset, int size) {
        int[] order = new int[size];
        for (int i = 0; i < size; i++) order[i] = i;
        int x = ((int) (day / size) + 1) * 0x9E3779B1 | 1;
        for (int i = 0; i < 8; i++) x = next(x);
        for (int i = size - 1; i > 0; i--) {
            x = next(x);
            int j = (int) ((x & 0xffffffffL) % (i + 1));
            int keep = order[i];
            order[i] = order[j];
            order[j] = keep;
        }
        return order[(int) ((day + (long) offset * STEP) % size)];
    }

    private static int next(int x) {
        x ^= x << 13;
        x ^= x >>> 17;
        x ^= x << 5;
        return x;
    }

    // 줄 수는 가장 적게 두고, 그 안에서 문장 끝에서 나누거나 줄 길이를 고르게 한다
    public static String wrap(String text, float max, Measure m) {
        String packed = pack(text, max, m);
        int lines = packed.split("\n").length;
        String[] words = text.split(" ");
        if (lines < 2) return packed;
        for (String word : words) if (m.width(word) > max) return packed; // 낱말을 잘라야 하면 채우는 대로
        int n = words.length;
        double[][] best = new double[lines + 1][n + 1];
        int[][] cut = new int[lines + 1][n + 1];
        for (double[] row : best) java.util.Arrays.fill(row, Double.MAX_VALUE);
        best[0][n] = 0;
        for (int k = 1; k <= lines; k++) {
            for (int i = n - 1; i >= 0; i--) {
                String line = "";
                for (int j = i + 1; j <= n; j++) {
                    line = line.isEmpty() ? words[j - 1] : line + " " + words[j - 1];
                    float width = m.width(line);
                    if (width > max) break;
                    if (best[k - 1][j] == Double.MAX_VALUE) continue;
                    double cost = (max - width) * (max - width) + best[k - 1][j];
                    // 문장 중간에서 끊으면 불리하게
                    if (j < n && ".!?,".indexOf(line.charAt(line.length() - 1)) < 0) cost += max * max / 4.0;
                    if (cost < best[k][i]) {
                        best[k][i] = cost;
                        cut[k][i] = j;
                    }
                }
            }
        }
        if (best[lines][0] == Double.MAX_VALUE) return packed;
        StringBuilder out = new StringBuilder();
        for (int k = lines, i = 0; k > 0; k--) {
            int j = cut[k][i];
            for (int w = i; w < j; w++) out.append(w > i ? " " : "").append(words[w]);
            if (k > 1) out.append('\n');
            i = j;
        }
        return out.toString();
    }

    // 앞에서부터 채우는 줄바꿈 (줄 수를 세는 데에도 쓴다)
    private static String pack(String text, float max, Measure m) {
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

    // 낱말을 쪼개지 않고 width x height 안에 들어가는 가장 큰 글자 크기. 없으면 min.
    public static int fit(String text, float width, float height, float lineHeight, int min, int max, final Sized m) {
        int low = min;
        int high = max;
        while (low < high) {
            final int px = (low + high + 1) / 2;
            boolean ok = true;
            for (String word : text.split(" ")) ok &= m.width(word, px) <= width;
            if (ok) {
                String wrapped = pack(text, width, new Measure() { public float width(String s) { return m.width(s, px); } });
                ok = wrapped.split("\n").length * px * lineHeight <= height;
            }
            if (ok) low = px; else high = px - 1;
        }
        return low;
    }

    // 꽉 차는 크기에서 고른 비율(40~100%)만큼 줄인다
    public static int scale(int fit, int percent, int min) {
        return Math.max(min, fit * Math.max(40, Math.min(100, percent)) / 100);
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
