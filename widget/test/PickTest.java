import kr.jejucj.todo.quote.Pick;
import java.util.List;

// 실행: widget/test.sh  (앱의 quoteFor와 같은 문구인지, 줄바꿈이 낱말을 안 쪼개는지)
public class PickTest {
    static void check(boolean ok, String what) { if (!ok) throw new AssertionError(what); }

    static Pick.Measure atSize(final Pick.Sized m, final int size) {
        return new Pick.Measure() { public float width(String s) { return m.width(s, size); } };
    }

    public static void main(String[] args) {
        // args: "년 월 일 앱이고른순번 눌렀을때순번" 여러 개, 첫 값은 문구 수
        int size = Integer.parseInt(args[0]);
        for (int i = 1; i < args.length; i++) {
            String[] p = args[i].split(",");
            long day = Pick.day(Integer.parseInt(p[0]), Integer.parseInt(p[1]), Integer.parseInt(p[2]));
            check(Pick.index(day, 0, size) == Integer.parseInt(p[3]), "날짜 " + args[i]);
            check(Pick.index(day, ((i - 1) * 7) % 13, size) == Integer.parseInt(p[4]), "다음 문구 " + args[i]);
        }
        Pick.Measure chars = new Pick.Measure() { public float width(String s) { return s.length(); } };
        check(Pick.wrap("천천히 가도 괜찮아. 멈추지만 않으면.", 12, chars).equals("천천히 가도 괜찮아.\n멈추지만 않으면."), "낱말 단위");
        check(Pick.wrap("가나다라마바사", 3, chars).equals("가나다\n라마바\n사"), "긴 낱말은 잘라서");

        // 줄바꿈: 문장 끝에서, 아니면 줄 길이가 고르게 (마지막 낱말 하나만 넘어가지 않게)
        String ad = "아무것도 더하지 않는다. 아무것도 빼지 않는다.";
        check(Pick.wrap(ad, 22, chars).equals("아무것도 더하지 않는다.\n아무것도 빼지 않는다."), "문장 끝에서");
        check(Pick.wrap("하나 둘 셋 넷 다섯 여섯", 13, chars).equals("하나 둘 셋\n넷 다섯 여섯"), "고르게");
        check(Pick.wrap("가 나. 다라마바 사아 자차", 14, chars).split("\n").length == 2, "줄 수는 늘리지 않음");

        // 말이 끊기는 자리에서: 꾸미는 말과 꾸밈받는 말은 붙여 둔다
        check(Pick.wrap("미룬 일 하나를 끝낸 날은 저녁이 더 맛있어요.", 16, chars).equals("미룬 일 하나를 끝낸 날은\n저녁이 더 맛있어요."), "끝낸/날은을 안 끊음");
        check(Pick.grade("끝낸", "날은") == 3 && Pick.grade("날은", "저녁이") == 1 && Pick.grade("않는다.", "아무") == 0, "자리 점수");
        check(Pick.grade("할", "수") == 3 && Pick.grade("접어", "두기") == 3 && Pick.grade("나를", "위한") == 1, "붙여야 하는 말");
        check(Pick.grade("남은", "건") == 3 && Pick.grade("몇", "시간이나") == 3, "건·몇도 붙임");
        check(Pick.grade("오늘", "하루") == 2, "ㄹ받침 명사는 꾸미는 말이 아님");

        // 글자 폭 = 글자 수 x 크기, 줄 높이 = 크기
        Pick.Sized sized = new Pick.Sized() { public float width(String s, int px) { return s.length() * px; } };
        String two = "가나다 라마바";
        check(Pick.fit(two, 70, 20, 1.0f, 8, 100, sized) == 10, "한 줄에 꽉 차게");
        check(Pick.fit(two, 60, 40, 1.0f, 8, 100, sized) == 20, "두 줄이 되면 더 크게");
        check(Pick.fit(two, 600, 400, 1.0f, 8, 100, sized) == 100, "가장 큰 크기에서 멈춤");
        check(Pick.fit("가나다라마바사아", 40, 400, 1.0f, 4, 100, sized) == 5, "낱말을 쪼개지 않는 크기로");
        check(Pick.fit("가나다라마바사아자차", 20, 20, 1.0f, 8, 100, sized) == 8, "아무리 좁아도 최소 크기");

        check(Pick.scale(100, 100, 9) == 100, "자동은 꽉 차게");
        check(Pick.scale(100, 60, 9) == 60, "고른 비율로 줄임");
        check(Pick.scale(20, 40, 9) == 9, "최소 크기 아래로는 안 줄임");
        check(Pick.scale(100, 250, 9) == 100 && Pick.scale(100, 0, 9) == 40, "범위를 벗어난 값");

        StringBuilder ok = new StringBuilder();
        for (int i = 0; i < 60; i++) ok.append("문구 ").append(i).append('\n');
        List<String> list = Pick.parse(ok.toString());
        check(list != null && list.size() == 60, "목록 읽기");
        check(Pick.parse("<!DOCTYPE html>\n<p>오류</p>") == null, "엉뚱한 응답은 버림");
        check(Pick.parse("") == null, "빈 응답은 버림");
        // 좋은 자리에서 끊기 위해서라면 글자를 조금(15% 안에서) 줄인다
        Pick.Sized px = new Pick.Sized() { public float width(String s, int size) { return s.length() * size; } };
        String later = "지난주에 미룬 일 하나를 끝낸 날은 저녁이 더 맛있어요.";
        // 가장 큰 18에서는 '끝낸 / 날은'뿐이고, 17이면 조사 뒤에서 끊을 수 있다
        int picked = Pick.fit(later, 300, 40, 1f, 5, 100, px);
        check(picked == 17 && Pick.wrap(later, 300, atSize(px, picked)).startsWith("지난주에 미룬 일 하나를\n"), "조금 줄여서 " + picked);
        System.out.println("PickTest OK " + (args.length - 1) + " dates");
    }
}
