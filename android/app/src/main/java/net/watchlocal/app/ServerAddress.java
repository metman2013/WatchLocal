package net.watchlocal.app;

import java.net.InetAddress;
import java.net.URI;
import java.net.URISyntaxException;
import java.net.UnknownHostException;

/** Parses what the user typed as the server address, and decides when plain HTTP is safe enough. */
final class ServerAddress {
    private ServerAddress() {}

    /** Returns "scheme://host[:port]" with no trailing slash, or null if it is not usable. */
    static String normalize(String typed) {
        String text = typed.trim();
        boolean bare = !text.contains("://");
        try {
            URI uri = new URI(bare ? "http://" + text : text);
            String scheme = uri.getScheme().toLowerCase(java.util.Locale.ROOT);
            String path = uri.getRawPath();
            if (uri.getHost() == null || uri.getUserInfo() != null || uri.getQuery() != null
                    || !(scheme.equals("http") || scheme.equals("https"))
                    || !(path == null || path.isEmpty() || path.equals("/"))) {
                return null;
            }
            int port = uri.getPort() == -1 && bare ? 8080 : uri.getPort();
            return scheme + "://" + uri.getHost() + (port == -1 ? "" : ":" + port);
        } catch (URISyntaxException e) {
            return null;
        }
    }

    /** True for HTTPS, or for HTTP when every address of the host is private. Does DNS. */
    static boolean isSafe(String server) throws UnknownHostException {
        URI uri = URI.create(server);
        if (uri.getScheme().equals("https")) return true;
        for (InetAddress address : InetAddress.getAllByName(uri.getHost())) {
            if (!isPrivate(address)) return false;
        }
        return true;
    }

    static boolean isPrivate(InetAddress address) {
        byte[] b = address.getAddress();
        return address.isLoopbackAddress() || address.isLinkLocalAddress() || address.isSiteLocalAddress()
                // 100.64.0.0/10: private VPNs such as Tailscale
                || (b.length == 4 && (b[0] & 0xff) == 100 && (b[1] & 0xc0) == 64)
                // fc00::/7: IPv6 private networks
                || (b.length == 16 && (b[0] & 0xfe) == 0xfc);
    }
}
