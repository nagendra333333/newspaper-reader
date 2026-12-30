package reader;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/** Downloads over HTTPS, with a size limit. */
final class Net {
    /** the message is one word the page understands: offline, none, damaged, unknown */
    static final class Trouble extends Exception {
        Trouble(String word) {
            super(word);
        }
    }

    interface Step {
        void got(int bytes);
    }

    static byte[] get(String url, int limit, Step step) throws Trouble {
        try {
            for (int hop = 0; hop < 6; hop++) {
                if (!url.startsWith("https://")) throw new Trouble("offline");
                HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
                c.setConnectTimeout(15000);
                c.setReadTimeout(30000);
                c.setInstanceFollowRedirects(false);
                c.setUseCaches(false);
                c.setRequestProperty("User-Agent", "NewspaperReader");
                try {
                    int code = c.getResponseCode();
                    if (code >= 300 && code < 400 && c.getHeaderField("Location") != null) {
                        url = new URL(new URL(url), c.getHeaderField("Location")).toString();
                        continue;
                    }
                    if (code == 404) throw new Trouble("none");
                    if (code != 200) throw new Trouble("offline");
                    ByteArrayOutputStream all = new ByteArrayOutputStream(1 << 16);
                    byte[] part = new byte[1 << 16];
                    try (InputStream in = c.getInputStream()) {
                        for (int n; (n = in.read(part)) > 0; ) {
                            all.write(part, 0, n);
                            if (all.size() > limit) throw new Trouble("damaged");
                            if (step != null) step.got(all.size());
                        }
                    }
                    return all.toByteArray();
                } finally {
                    c.disconnect();
                }
            }
        } catch (IOException e) {
            android.util.Log.w(MainActivity.TAG, "download: " + e);
        }
        throw new Trouble("offline");
    }

    static String sha256(byte[] data) {
        try {
            StringBuilder s = new StringBuilder();
            for (byte b : MessageDigest.getInstance("SHA-256").digest(data)) s.append(String.format("%02x", b));
            return s.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }
}
