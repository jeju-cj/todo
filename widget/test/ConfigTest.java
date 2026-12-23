import kr.jejucj.todo.quote.Config;
import java.util.HashMap;

// 위젯마다 설정이 따로 가는지
public class ConfigTest {
    static void check(boolean ok, String what) { if (!ok) throw new AssertionError(what); }

    static final class Memory implements Config.Bag {
        final HashMap<String, Object> map = new HashMap<String, Object>();
        public boolean has(String k) { return map.containsKey(k); }
        public int getInt(String k, int d) { return has(k) ? (Integer) map.get(k) : d; }
        public String getString(String k, String d) { return has(k) ? (String) map.get(k) : d; }
        public void putInt(String k, int v) { map.put(k, v); }
        public void putString(String k, String v) { map.put(k, v); }
        public void remove(String k) { map.remove(k); }
    }

    public static void main(String[] args) {
        Memory bag = new Memory();
        // 예전 판에서 저장한 공통 설정
        bag.putInt("color", 0xFF24306B);
        bag.putInt("font", 1);
        Config.adopt(bag, 7);
        check(Config.load(bag, 7).color == 0xFF24306B && Config.load(bag, 7).font == 1, "기존 위젯은 지금 모양을 이어받음");
        check(Config.load(bag, 7).scale == 100 && Config.load(bag, 7).action == Config.SETUP, "기본값");

        Config one = Config.load(bag, 7);
        one.back = 0xFF17181A;
        one.action = Config.APP;
        one.app = "a.b";
        one.save(bag, 7);
        Config.adopt(bag, 8);
        check(Config.load(bag, 8).back == 0 && Config.load(bag, 8).action == Config.SETUP, "다른 위젯은 그대로");
        check(Config.load(bag, 0).back == 0, "새 위젯용 설정도 그대로");

        Config fresh = Config.load(bag, 0);
        fresh.color = -1;
        fresh.save(bag, 0);
        Config.adopt(bag, 7);
        check(Config.load(bag, 7).color == 0xFF24306B && Config.load(bag, 7).app.equals("a.b"), "이미 저장된 위젯은 덮지 않음");

        Config.advance(bag, 7, 100);
        Config.advance(bag, 7, 100);
        check(Config.offset(bag, 7, 100) == 2 && Config.offset(bag, 8, 100) == 0, "다음 문구는 누른 위젯만");
        check(Config.offset(bag, 7, 101) == 0, "다음 날은 처음부터");

        Config.remove(bag, 7);
        check(!Config.saved(bag, 7) && Config.saved(bag, 8), "지운 위젯만 정리");
        // 예전 판은 같은 저장소에 offsetDay를 long으로 남겼다. 읽다가 죽으면 안 된다.
        Memory old = new Memory();
        old.map.put("offsetDay", Long.valueOf(100));
        old.map.put("offset", Integer.valueOf(3));
        check(Config.offset(old, 0, 100) == 0, "예전 기록은 무시");
        System.out.println("ConfigTest OK");
    }
}
