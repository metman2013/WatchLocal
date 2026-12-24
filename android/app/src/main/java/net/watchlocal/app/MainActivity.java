package net.watchlocal.app;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.text.method.PasswordTransformationMethod;
import android.widget.CheckBox;
import android.widget.EditText;
import android.widget.TextView;

/** Status, the two main actions, and settings. */
public class MainActivity extends Activity implements SharedPreferences.OnSharedPreferenceChangeListener {
    private static final int PICK_FILE = 1;
    private Settings settings;
    private TextView status;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.main);
        settings = new Settings(this);
        status = findViewById(R.id.status);

        EditText server = findViewById(R.id.server), password = findViewById(R.id.password);
        if (state == null) {
            server.setText(settings.server());
            password.setText(settings.password());
        }
        CheckBox show = findViewById(R.id.show_password);
        show.setOnCheckedChangeListener((v, on) -> {
            password.setTransformationMethod(on ? null : PasswordTransformationMethod.getInstance());
            password.setSelection(password.length());
        });
        findViewById(R.id.save).setOnClickListener(v -> save(server, password));
        findViewById(R.id.choose_file).setOnClickListener(v -> startActivityForResult(
                new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), PICK_FILE));

        CheckBox auto = findViewById(R.id.auto);
        auto.setChecked(settings.auto());
        auto.setOnCheckedChangeListener((v, on) -> {
            settings.prefs.edit().putBoolean("auto", on).apply();
            SyncJob.setAutomatic(this, on);
        });

        findViewById(R.id.sync).setOnClickListener(v -> {
            if (!settings.hasServer()) settings.status(getString(R.string.need_settings));
            else if (settings.file() == null) settings.status(getString(R.string.need_file));
            else {
                settings.status(getString(R.string.starting));
                SyncJob.runNow(this);
            }
        });
        findViewById(R.id.dashboard).setOnClickListener(v -> {
            if (settings.hasServer()) startActivity(new Intent(this, DashboardActivity.class));
            else settings.status(getString(R.string.need_settings));
        });
        showFile();
    }

    @Override
    protected void onStart() {
        super.onStart();
        settings.prefs.registerOnSharedPreferenceChangeListener(this);
        showStatus();
    }

    @Override
    protected void onStop() {
        settings.prefs.unregisterOnSharedPreferenceChangeListener(this);
        super.onStop();
    }

    @Override
    public void onSharedPreferenceChanged(SharedPreferences prefs, String key) {
        if (Settings.STATUS.equals(key)) runOnUiThread(this::showStatus);
    }

    private void showStatus() {
        status.setText(settings.prefs.getString(Settings.STATUS, getString(R.string.never_synced)));
    }

    private void save(EditText server, EditText password) {
        String address = ServerAddress.normalize(server.getText().toString());
        if (address == null) {
            server.setError(getString(R.string.bad_address));
            server.requestFocus();
        } else if (password.length() == 0) {
            password.setError(getString(R.string.need_password));
            password.requestFocus();
        } else {
            server.setText(address);
            settings.prefs.edit().putString("server", address)
                    .putString("password", password.getText().toString()).apply();
            settings.status(getString(R.string.saved));
            android.widget.Toast.makeText(this, R.string.saved, android.widget.Toast.LENGTH_SHORT).show();
        }
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK_FILE || result != RESULT_OK || data == null || data.getData() == null) return;
        Uri uri = data.getData();
        // Keeps read access to this one file after a restart.
        getContentResolver().takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
        settings.prefs.edit().putString("file", uri.toString()).putString("file_name", nameOf(uri)).apply();
        showFile();
    }

    private void showFile() {
        String name = settings.prefs.getString("file_name", null);
        ((TextView) findViewById(R.id.file)).setText(
                name == null ? getString(R.string.file_none) : getString(R.string.file_chosen, name));
    }

    private String nameOf(Uri uri) {
        try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) return c.getString(0);
        }
        return String.valueOf(uri.getLastPathSegment());
    }
}
