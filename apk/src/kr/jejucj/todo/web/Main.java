package kr.jejucj.todo.web;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.widget.Toast;

// 앱 주소를 브라우저의 맞춤 탭으로 연다. 앱 안 웹화면(WebView)은 구글 로그인이 막혀 쓰지 않는다.
public class Main extends Activity {
    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Intent open = new Intent(Intent.ACTION_VIEW, Uri.parse("https://jeju-cj.github.io/todo/"));
        Bundle tab = new Bundle();
        tab.putBinder("android.support.customtabs.extra.SESSION", null);
        open.putExtras(tab);
        try {
            startActivity(open);
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, "크롬이나 삼성 인터넷이 필요해요", Toast.LENGTH_LONG).show();
        }
        finish();
    }
}
