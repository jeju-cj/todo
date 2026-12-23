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

    // 줄바꿈 규칙. 새 낱말은 아래 목록에 더하면 된다.
    private static final double[] PENALTY = {0, 0.1, 0.25, 1.5}; // grade 0~3
    // 뒤에 오는 말을 꾸며서 줄 끝에 두면 어색한 말
    private static final String MODIFIERS = " 더 안 못 잘 한 두 세 네 그 이 저 내 제 또 꼭 딱 좀 작은 좋은 같은 많은 적은 높은 깊은 맑은 흐린 짧은 쉬운 몇 첫 새 ";
    // ㄴ·ㄹ 받침이지만 꾸미는 말이 아닌 것
    private static final String NOUNS = " 오늘 내일 일 길 말 물 불 눈 문 달 날 글 칸 손 산 하늘 계절 겨울 가을 퇴근 시간 순간 당신 마당 ";
    // 앞말에 붙어야 해서 줄 처음에 두면 어색한 말
    private static final String LEANING = " 수 수도 수는 것 것도 것은 거예요 것까지가 만큼 만큼만 때 때에 줄 뿐 데 두기 주기 보기 놓기 있어요 않아요 않는다 않아도 않으면 건 게 걸 거 중 ";
    private static final String[] NATURAL = {"은", "는", "이", "가", "을", "를", "면", "고", "서", "도", "에", "며", "만", "엔", "게", "까", "지", "럼", "터", "요", "다"};

    // before 뒤에서 줄을 바꿀 때: 0 문장부호, 1 조사·어미, 2 보통, 3 붙여야 하는 자리
    public static int grade(String before, String after) {
        char last = before.charAt(before.length() - 1);
        if (".!?,".indexOf(last) >= 0) return 0;
        if (MODIFIERS.contains(" " + before + " ") || LEANING.contains(" " + after.replaceAll("[.!?,]", "") + " ") || last == '의') return 3;
        if (NOUNS.contains(" " + before + " ")) return 2;
        for (String end : NATURAL) if (before.endsWith(end)) return 1;
        if (last >= '가' && last <= '힣') {
            int coda = (last - '가') % 28;
            if (coda == 4 || coda == 8) return 3; // ㄴ·ㄹ 받침: 끝낸, 미룬, 할
        }
        return 2;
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
                    // 말이 안 끊기는 자리일수록 불리하게
                    if (j < n) cost += max * max * PENALTY[grade(words[j - 1], words[j])];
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
    // 낱말을 안 쪼개는 가장 큰 크기. 말이 끊기는 자리가 나아지면 15%까지 줄인다.
    public static int fit(String text, float width, float height, float lineHeight, int min, int max, Sized m) {
        int largest = largest(text, width, height, lineHeight, min, max, m);
        int best = largest;
        int worst = worstBreak(text, width, largest, m);
        for (int px = largest - 1; px >= min && px * 100 >= largest * 85 && worst > 1; px--) {
            int here = worstBreak(text, width, px, m);
            if (here < worst) {
                best = px;
                worst = here;
            }
        }
        return best;
    }

    private static int worstBreak(String text, float width, final int px, final Sized m) {
        String[] lines = wrap(text, width, new Measure() {
            public float width(String s) { return m.width(s, px); }
        }).split("\n");
        int worst = 0;
        for (int i = 0; i + 1 < lines.length; i++) {
            worst = Math.max(worst, grade(lines[i].substring(lines[i].lastIndexOf(' ') + 1), lines[i + 1].split(" ")[0]));
        }
        return worst;
    }

    private static int largest(String text, float width, float height, float lineHeight, int min, int max, final Sized m) {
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
