package net.watchlocal.app;

import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Base64;

/** Sends an export to WatchLocal's import endpoint. */
final class Uploader {
    static final String USER = "phone"; // WatchLocal checks only the password

    private Uploader() {}

    /** Returns the HTTP status code: 200 once the server has imported the file. */
    static int upload(String server, String password, File file) throws IOException {
        // Ask first: a server that refuses the password hangs up in the middle of an
        // upload, which looks just like a network failure.
        HttpURLConnection check = open(server + "/api/status", password);
        try {
            if (check.getResponseCode() != 200) return check.getResponseCode();
        } finally {
            check.disconnect();
        }

        HttpURLConnection c = open(server + "/api/import", password);
        try {
            c.setRequestMethod("PUT");
            c.setReadTimeout(180_000); // the server imports before it answers
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(file.length());
            c.setRequestProperty("Content-Type", "application/octet-stream");
            try (InputStream in = new FileInputStream(file); OutputStream out = c.getOutputStream()) {
                byte[] buffer = new byte[65536];
                for (int n; (n = in.read(buffer)) != -1; ) out.write(buffer, 0, n);
            }
            return c.getResponseCode();
        } finally {
            c.disconnect();
        }
    }

    private static HttpURLConnection open(String url, String password) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setInstanceFollowRedirects(false); // never carry the password elsewhere
        c.setConnectTimeout(15_000);
        c.setReadTimeout(30_000);
        c.setRequestProperty("Authorization", "Basic " + Base64.getEncoder()
                .encodeToString((USER + ":" + password).getBytes(StandardCharsets.UTF_8)));
        return c;
    }
}
