package kr.jejucj.todo.lang;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class Boot extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent intent) {
        Refresh.schedule(c);
        Refresh.runNow(c);
    }
}
