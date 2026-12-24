package net.watchlocal.app;

import android.annotation.SuppressLint;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.DocumentsContract;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.text.DateFormat;
import java.util.Date;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

/**
 * One sync: Gadgetbridge reads the watch and exports its database, then the export is
 * uploaded. Gadgetbridge's intents are off until the user allows them, and its
 * "finished" broadcasts are optional, so every wait has a limit and a fallback.
 */
final class Sync {
    private static final String GB = "nodomain.freeyourgadget.gadgetbridge";
    private static final String[] PACKAGES = {GB, GB + ".nightly", GB + ".nightly_nopebble"};
    private static final String SYNC = GB + ".command.ACTIVITY_SYNC";
    private static final String EXPORT = GB + ".command.TRIGGER_EXPORT";
    private static final String SYNC_DONE = GB + ".action.ACTIVITY_SYNC_FINISH";
    private static final String EXPORT_DONE = GB + ".action.DATABASE_EXPORT_SUCCESS";
    private static final String EXPORT_FAILED = GB + ".action.DATABASE_EXPORT_FAIL";
    private static final long SYNC_WAIT_MS = 90_000, EXPORT_WAIT_MS = 60_000, POLL_MS = 2_000;

    private static final class Failure extends Exception {
        Failure(String message) { super(message); }
    }

    private final Context context;
    private final Settings settings;
    private final BlockingQueue<String> events = new LinkedBlockingQueue<>();

    Sync(Context context) {
        this.context = context;
        this.settings = new Settings(context);
    }

    @SuppressLint("UnspecifiedRegisterReceiverFlag") // the flag exists only from Android 13
    void run() {
        BroadcastReceiver receiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context c, Intent intent) { events.add(String.valueOf(intent.getAction())); }
        };
        IntentFilter filter = new IntentFilter(SYNC_DONE);
        filter.addAction(EXPORT_DONE);
        filter.addAction(EXPORT_FAILED);
        // Exported because Gadgetbridge is another app. A forged event can only end a wait early.
        if (Build.VERSION.SDK_INT >= 33) {
            context.registerReceiver(receiver, filter, Context.RECEIVER_EXPORTED);
        } else {
            context.registerReceiver(receiver, filter);
        }
        try {
            boolean fresh = sync();
            settings.status(context.getString(fresh ? R.string.done : R.string.done_old, now()));
        } catch (Failure e) {
            fail(e.getMessage());
        } catch (SecurityException e) {
            fail(context.getString(R.string.file_unreadable));
        } catch (IOException e) {
            fail(context.getString(R.string.unreachable));
        } catch (InterruptedException e) {
            fail("");
        } finally {
            context.unregisterReceiver(receiver);
        }
    }

    private boolean sync() throws Failure, IOException, InterruptedException {
        if (!settings.hasServer()) throw new Failure(context.getString(R.string.need_settings));
        Uri file = settings.file();
        if (file == null) throw new Failure(context.getString(R.string.need_file));
        String gadgetbridge = installedGadgetbridge();

        settings.status(context.getString(R.string.reading_watch));
        send(gadgetbridge, SYNC);
        waitFor(SYNC_DONE, SYNC_WAIT_MS);

        settings.status(context.getString(R.string.exporting));
        String before = stamp(file);
        events.clear();
        send(gadgetbridge, EXPORT);
        boolean fresh = waitForExport(file, before);

        settings.status(context.getString(R.string.uploading));
        File copy = File.createTempFile("export", null, context.getCacheDir());
        try {
            copy(file, copy);
            upload(copy);
        } finally {
            copy.delete();
        }
        return fresh;
    }

    private String installedGadgetbridge() throws Failure {
        for (String name : PACKAGES) {
            try {
                context.getPackageManager().getPackageInfo(name, 0);
                return name;
            } catch (PackageManager.NameNotFoundException e) {
                // try the next one
            }
        }
        throw new Failure(context.getString(R.string.no_gadgetbridge));
    }

    private void send(String gadgetbridge, String action) {
        context.sendBroadcast(new Intent(action).setPackage(gadgetbridge));
    }

    private void waitFor(String wanted, long limit) throws InterruptedException {
        long end = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(limit);
        for (long left; (left = end - System.nanoTime()) > 0; ) {
            if (wanted.equals(events.poll(left, TimeUnit.NANOSECONDS))) return;
        }
    }

    /** True once Gadgetbridge reports success, or the file has changed and then held still. */
    private boolean waitForExport(Uri file, String before) throws Failure, InterruptedException {
        String last = before;
        long end = System.nanoTime() + TimeUnit.MILLISECONDS.toNanos(EXPORT_WAIT_MS);
        while (System.nanoTime() < end) {
            String event = events.poll(POLL_MS, TimeUnit.MILLISECONDS);
            if (EXPORT_DONE.equals(event)) return true;
            if (EXPORT_FAILED.equals(event)) throw new Failure(context.getString(R.string.export_failed));
            String stamp = stamp(file);
            if (!stamp.equals(before) && stamp.equals(last)) return true;
            last = stamp;
        }
        return false;
    }

    /** Size and modification time as one comparable string. */
    private String stamp(Uri file) {
        String[] columns = {DocumentsContract.Document.COLUMN_SIZE, DocumentsContract.Document.COLUMN_LAST_MODIFIED};
        try (Cursor c = context.getContentResolver().query(file, columns, null, null, null)) {
            return c != null && c.moveToFirst() ? c.getString(0) + "/" + c.getString(1) : "";
        }
    }

    private void copy(Uri from, File to) throws Failure {
        try (InputStream in = context.getContentResolver().openInputStream(from);
             OutputStream out = new FileOutputStream(to)) {
            if (in == null) throw new IOException("no stream");
            byte[] buffer = new byte[65536];
            for (int n; (n = in.read(buffer)) != -1; ) out.write(buffer, 0, n);
        } catch (IOException e) {
            throw new Failure(context.getString(R.string.file_unreadable));
        }
    }

    private void upload(File file) throws Failure, IOException {
        if (!ServerAddress.isSafe(settings.server())) throw new Failure(context.getString(R.string.not_private));
        int code = Uploader.upload(settings.server(), settings.password(), file);
        if (code == 200) return;
        throw new Failure(code == 401 ? context.getString(R.string.wrong_password)
                : code == 403 ? context.getString(R.string.server_no_password)
                : context.getString(R.string.server_error, code));
    }

    private void fail(String why) { settings.status(context.getString(R.string.failed, now(), why).trim()); }

    private static String now() {
        return DateFormat.getDateTimeInstance(DateFormat.MEDIUM, DateFormat.SHORT).format(new Date());
    }
}
