package net.watchlocal.app;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

public class NetworkTest {
    @Test
    public void addressesAreCompleted() {
        assertEquals("http://192.168.1.20:8080", ServerAddress.normalize(" 192.168.1.20 "));
        assertEquals("http://mypc.local:9000", ServerAddress.normalize("mypc.local:9000"));
        assertEquals("https://watch.example", ServerAddress.normalize("HTTPS://watch.example/"));
        assertEquals("http://[fd00::1]:8080", ServerAddress.normalize("[fd00::1]"));
        for (String bad : new String[]{"", "two words", "ftp://a", "http://u:p@a", "http://a/path", "http://a?x"}) {
            assertNull(bad, ServerAddress.normalize(bad));
        }
    }

    @Test
    public void plainHttpOnlyToPrivateAddresses() throws Exception {
        for (String ip : new String[]{"127.0.0.1", "10.0.0.1", "172.20.1.1", "192.168.1.1", "100.100.1.1", "fd12::1", "fe80::1"}) {
            assertTrue(ip, ServerAddress.isPrivate(InetAddress.getByName(ip)));
        }
        for (String ip : new String[]{"8.8.8.8", "172.32.0.1", "100.128.0.1", "2001:4860:4860::8888"}) {
            assertFalse(ip, ServerAddress.isPrivate(InetAddress.getByName(ip)));
        }
        assertFalse(ServerAddress.isSafe("http://8.8.8.8"));
        assertTrue(ServerAddress.isSafe("https://8.8.8.8"));
    }

    @Test
    public void uploadChecksPasswordThenSendsFileAndDoesNotFollowRedirects() throws Exception {
        List<String> seen = Collections.synchronizedList(new ArrayList<>());
        File file = File.createTempFile("export", null);
        try (ServerSocket socket = new ServerSocket(0, 5, InetAddress.getLoopbackAddress())) {
            Thread server = new Thread(() -> {
                try {
                    while (true) answer(socket, seen);
                } catch (IOException e) {
                    // the test closed the socket
                }
            });
            server.start();
            Files.write(file.toPath(), "data".getBytes());
            String url = "http://127.0.0.1:" + socket.getLocalPort();
            assertEquals(401, Uploader.upload(url, "wrong", file));
            assertEquals(302, Uploader.upload(url, "pw", file));
            assertEquals(Arrays.asList("GET /api/status refused", "GET /api/status ok", "PUT /api/import ok data"), seen);
        } finally {
            file.delete();
        }
    }

    /** Status answers 200, import answers with a redirect; both need the password "pw". */
    private static void answer(ServerSocket socket, List<String> seen) throws IOException {
        try (Socket s = socket.accept()) {
            BufferedReader in = new BufferedReader(new InputStreamReader(s.getInputStream()));
            String request = in.readLine().replace(" HTTP/1.1", "");
            boolean ok = false;
            int length = 0;
            for (String line; !(line = in.readLine()).isEmpty(); ) {
                if (line.equals("Authorization: Basic cGhvbmU6cHc=")) ok = true;
                if (line.startsWith("Content-Length: ")) length = Integer.parseInt(line.substring(16));
            }
            StringBuilder body = new StringBuilder();
            while (body.length() < length) body.append((char) in.read());
            seen.add((request + (ok ? " ok " : " refused ") + body).trim());
            String status = !ok ? "401 No" : request.startsWith("PUT") ? "302 Found\r\nLocation: /elsewhere" : "200 OK";
            s.getOutputStream().write(("HTTP/1.1 " + status + "\r\nContent-Length: 0\r\nConnection: close\r\n\r\n").getBytes());
        }
    }
}
