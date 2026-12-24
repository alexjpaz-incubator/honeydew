package com.agentjpaz.honeydew;

import android.webkit.CookieManager;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/** Reads the web app with the sign-in from the app's own browser view. */
class Api {
    /** Cloudflare Access wants a sign-in. */
    static final class SignedOut extends Exception {}

    private final String base;

    Api(String base) {
        this.base = base;
    }

    String cookie() {
        return CookieManager.getInstance().getCookie(base);
    }

    String get(String path) throws IOException, SignedOut {
        return send("GET", path, null);
    }

    /** {@code json} is the body, or null for none. */
    String send(String method, String path, String json) throws IOException, SignedOut {
        String cookie = cookie();
        if (cookie == null || cookie.isEmpty()) throw new SignedOut();
        HttpURLConnection connection = (HttpURLConnection) new URL(base + path).openConnection();
        try {
            // Never follow a redirect: it is the sign-in page, and the cookie must stay with this address.
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(15_000);
            connection.setReadTimeout(15_000);
            connection.setUseCaches(false);
            connection.setRequestProperty("Cookie", cookie);
            connection.setRequestProperty("Accept", "application/json");
            connection.setRequestMethod(method);
            if (json != null) {
                connection.setRequestProperty("Content-Type", "application/json");
                connection.setDoOutput(true);
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(json.getBytes(StandardCharsets.UTF_8));
                }
            }
            int status = connection.getResponseCode();
            if (status == 401 || status == 403 || (status >= 300 && status < 400)) throw new SignedOut();
            if (status != 200) throw new IOException(path + " answered " + status);
            try (InputStream in = connection.getInputStream()) {
                ByteArrayOutputStream body = new ByteArrayOutputStream();
                byte[] part = new byte[8192];
                for (int n; (n = in.read(part)) > 0; ) body.write(part, 0, n);
                return new String(body.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            connection.disconnect();
        }
    }
}
