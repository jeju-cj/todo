package kr.jejucj.todo.quote;

// 위젯 하나의 설정. id 0은 새 위젯에 쓸 값이다(예전 판의 공통 설정도 여기).
public final class Config {
    public static final int NEXT = 0;
    public static final int SETUP = 1;
    public static final int APP = 2;

    // 저장소(SharedPreferences)에 기대지 않고 시험하려고 둔 면
    public interface Bag {
        boolean has(String key);
        int getInt(String key, int fallback);
        String getString(String key, String fallback);
        void putInt(String key, int value);
        void putString(String key, String value);
        void remove(String key);
    }

    private static final String[] KEYS = {"color", "back", "font", "scale", "action", "app", "turn", "turnDay"};

    public int color = 0xFFFFFFFF;
    public int back = 0;
    public int font = 0;
    public int scale = 100; // 글자 크기: 꽉 차는 크기의 %
    public int action = SETUP;
    public String app = "";

    private static String key(int id, String name) { return id == 0 ? name : "w" + id + "." + name; }

    public static boolean saved(Bag bag, int id) { return bag.has(key(id, "color")); }

    public static Config load(Bag bag, int id) {
        Config c = new Config();
        c.color = bag.getInt(key(id, "color"), c.color);
        c.back = bag.getInt(key(id, "back"), c.back);
        c.font = bag.getInt(key(id, "font"), c.font);
        c.scale = bag.getInt(key(id, "scale"), c.scale);
        c.action = bag.getInt(key(id, "action"), c.action);
        c.app = bag.getString(key(id, "app"), c.app);
        return c;
    }

    public void save(Bag bag, int id) {
        bag.putInt(key(id, "color"), color);
        bag.putInt(key(id, "back"), back);
        bag.putInt(key(id, "font"), font);
        bag.putInt(key(id, "scale"), scale);
        bag.putInt(key(id, "action"), action);
        bag.putString(key(id, "app"), app);
    }

    // 처음 보는 위젯은 지금의 새 위젯 설정을 자기 것으로 가진다
    public static void adopt(Bag bag, int id) {
        if (!saved(bag, id)) load(bag, 0).save(bag, id);
    }

    public static void remove(Bag bag, int id) {
        if (id == 0) return;
        for (String name : KEYS) bag.remove(key(id, name));
    }

    // '다음 문구'를 누른 횟수. 날이 바뀌면 0. (예전 판의 offsetDay는 long이라 다른 이름을 쓴다)
    public static int offset(Bag bag, int id, long day) {
        return bag.getInt(key(id, "turnDay"), 0) == (int) day ? bag.getInt(key(id, "turn"), 0) : 0;
    }

    public static void advance(Bag bag, int id, long day) {
        int next = offset(bag, id, day) + 1;
        bag.putInt(key(id, "turnDay"), (int) day);
        bag.putInt(key(id, "turn"), next);
    }
}
