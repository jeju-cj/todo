package kr.jejucj.todo.lang;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/** 피클이 todo-data 저장소에 올린 english.json·chinese.json을 읽어 기기에 담아 둔다. */
final class Data {
    static final String REPO = "jeju-cj/todo-data";
    static final String[] LANGS = {"en", "zh"};
    private Data() {}

    static String file(String lang) { return "zh".equals(lang) ? "chinese.json" : "english.json"; }
    static String title(String lang) { return "zh".equals(lang) ? "오늘의 중국어" : "오늘의 영어"; }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("lang", Context.MODE_PRIVATE); }
    static String token(Context c) { return prefs(c).getString("token", ""); }
    static void setToken(Context c, String t) { prefs(c).edit().putString("token", t == null ? "" : t.trim()).apply(); }

    static String today() {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("Asia/Seoul"));
        return f.format(new Date());
    }

    /** 오늘 항목, 없으면 오늘 이전 가운데 가장 최근 것. 같은 날짜가 여럿이면 updatedAt이 큰 것. */
    static JSONObject pick(String json, String today) {
        if (json == null || json.isEmpty()) return null;
        try {
            JSONArray days = new JSONObject(json).optJSONArray("days");
            if (days == null) return null;
            JSONObject best = null;
            for (int i = 0; i < days.length(); i++) {
                JSONObject x = days.optJSONObject(i);
                if (x == null || x.optBoolean("deleted") || x.optString("phrase").trim().isEmpty()) continue;
                String d = x.optString("date");
                if (!d.matches("\\d{4}-\\d{2}-\\d{2}") || d.compareTo(today) > 0) continue;
                if (best == null) { best = x; continue; }
                int cmp = d.compareTo(best.optString("date"));
                if (cmp > 0 || (cmp == 0 && x.optLong("updatedAt") >= best.optLong("updatedAt"))) best = x;
            }
            return best;
        } catch (Exception e) {
            return null;
        }
    }

    static JSONObject current(Context c, String lang) { return pick(prefs(c).getString("json_" + lang, ""), today()); }

    /** 네트워크로 새로 읽는다(메인 스레드에서 부르지 않는다). 결과 글을 돌려준다. */
    static String fetchAll(Context c) {
        String token = token(c);
        if (token.isEmpty()) return "토큰을 넣어 주세요";
        StringBuilder msg = new StringBuilder();
        for (String lang : LANGS) {
            try {
                String body = get("https://api.github.com/repos/" + REPO + "/contents/" + file(lang), token);
                if (body == null) { msg.append(title(lang)).append(": 아직 파일 없음  "); continue; }
                if (new JSONObject(body).optInt("schema") != 1) throw new Exception("형식");
                prefs(c).edit().putString("json_" + lang, body).putLong("at_" + lang, System.currentTimeMillis()).apply();
                msg.append(title(lang)).append(": 받음  ");
            } catch (Exception e) {
                msg.append(title(lang)).append(": ").append(e.getMessage() == null ? "실패" : e.getMessage()).append("  ");
            }
        }
        prefs(c).edit().putLong("fetched", System.currentTimeMillis()).putString("status", msg.toString().trim()).apply();
        return msg.toString().trim();
    }

    private static String get(String url, String token) throws Exception {
        HttpURLConnection con = (HttpURLConnection) new URL(url).openConnection();
        try {
            con.setConnectTimeout(10000);
            con.setReadTimeout(15000);
            con.setRequestProperty("Authorization", "Bearer " + token);
            con.setRequestProperty("Accept", "application/vnd.github.raw+json");
            con.setRequestProperty("X-GitHub-Api-Version", "2022-11-28");
            con.setRequestProperty("User-Agent", "todo-lang-widget");
            int code = con.getResponseCode();
            if (code == 404) return null;
            if (code == 401 || code == 403) throw new Exception("토큰 확인 필요(" + code + ")");
            if (code != 200) throw new Exception("오류 " + code);
            InputStream in = con.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } finally {
            con.disconnect();
        }
    }
}
