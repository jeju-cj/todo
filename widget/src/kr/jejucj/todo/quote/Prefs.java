package kr.jejucj.todo.quote;

import android.content.Context;
import android.content.SharedPreferences;

final class Prefs implements Config.Bag {
    private final SharedPreferences p;

    Prefs(Context c) { p = c.getSharedPreferences("widget", Context.MODE_PRIVATE); }

    SharedPreferences raw() { return p; }
    public boolean has(String key) { return p.contains(key); }
    public int getInt(String key, int fallback) { return p.getInt(key, fallback); }
    public String getString(String key, String fallback) { return p.getString(key, fallback); }
    public void putInt(String key, int value) { p.edit().putInt(key, value).apply(); }
    public void putString(String key, String value) { p.edit().putString(key, value).apply(); }
    public void remove(String key) { p.edit().remove(key).apply(); }
}
