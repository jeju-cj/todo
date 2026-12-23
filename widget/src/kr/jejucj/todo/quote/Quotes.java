package kr.jejucj.todo.quote;

import android.content.Context;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Calendar;
import java.util.List;

// 문구 목록: 받아 둔 것이 있으면 그것, 없으면 앱에 넣어 둔 것. 하루 한 번 새로 받는다.
final class Quotes {
    private static final String URL_TEXT = "https://jeju-cj.github.io/todo/quotes.txt";

    static long today() {
        Calendar now = Calendar.getInstance();
        return Pick.day(now.get(Calendar.YEAR), now.get(Calendar.MONTH) + 1, now.get(Calendar.DAY_OF_MONTH));
    }

    private static String read(InputStream in) throws IOException {
        try {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            for (int n; (n = in.read(buffer)) > 0; ) {
                out.write(buffer, 0, n);
                if (out.size() > 200000) throw new IOException("too large");
            }
            return out.toString("UTF-8");
        } finally {
            in.close();
        }
    }

    static List<String> all(Context c) {
        try {
            File saved = new File(c.getFilesDir(), "quotes.txt");
            if (saved.exists()) {
                List<String> list = Pick.parse(read(new FileInputStream(saved)));
                if (list != null) return list;
            }
        } catch (IOException ignored) {
            // 받아 둔 파일을 못 읽으면 넣어 둔 것을 쓴다
        }
        try {
            return Pick.parse(read(c.getAssets().open("quotes.txt")));
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    static String current(Context c) {
        List<String> list = all(c);
        long day = today();
        int offset = Style.prefs(c).getLong("offsetDay", 0) == day ? Style.prefs(c).getInt("offset", 0) : 0;
        return list.get(Pick.index(day, offset, list.size()));
    }

    static void next(Context c) {
        long day = today();
        int offset = Style.prefs(c).getLong("offsetDay", 0) == day ? Style.prefs(c).getInt("offset", 0) : 0;
        Style.prefs(c).edit().putLong("offsetDay", day).putInt("offset", offset + 1).apply();
    }

    static boolean stale(Context c) { return Style.prefs(c).getLong("fetched", 0) != today(); }

    // 네트워크를 쓰므로 화면 스레드 밖에서 부른다. 새 목록을 저장했으면 true.
    static boolean refresh(Context c) {
        HttpURLConnection http = null;
        try {
            http = (HttpURLConnection) new URL(URL_TEXT).openConnection();
            http.setConnectTimeout(5000);
            http.setReadTimeout(5000);
            if (http.getResponseCode() != 200) return false;
            String body = read(http.getInputStream());
            if (Pick.parse(body) == null) return false;
            File temp = new File(c.getFilesDir(), "quotes.tmp");
            FileOutputStream out = new FileOutputStream(temp);
            try { out.write(body.getBytes("UTF-8")); } finally { out.close(); }
            if (!temp.renameTo(new File(c.getFilesDir(), "quotes.txt"))) return false;
            Style.prefs(c).edit().putLong("fetched", today()).apply();
            return true;
        } catch (IOException e) {
            return false; // 인터넷이 없으면 있는 목록을 쓰고 다음 갱신 때 다시 받는다
        } finally {
            if (http != null) http.disconnect();
        }
    }
}
