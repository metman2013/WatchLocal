package net.watchlocal.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;

/** Settings and the last status line, in storage only this app can read. */
final class Settings {
    static final String STATUS = "status";
    final SharedPreferences prefs;

    Settings(Context context) {
        prefs = context.getSharedPreferences("settings", Context.MODE_PRIVATE);
    }

    String server() { return prefs.getString("server", ""); }
    String password() { return prefs.getString("password", ""); }
    boolean auto() { return prefs.getBoolean("auto", false); }
    boolean hasServer() { return !server().isEmpty() && !password().isEmpty(); }

    Uri file() {
        String uri = prefs.getString("file", null);
        return uri == null ? null : Uri.parse(uri);
    }

    void status(String text) { prefs.edit().putString(STATUS, text).apply(); }
}
