package reader;

import android.content.ContentResolver;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.util.Log;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.FileNotFoundException;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/** Answers the page's requests from the files inside the app. The page can't reach the internet itself: only this class, Languages and Update can. */
final class Assets {
    static final String HOST = "reader.localhost", HOME = "https://" + HOST + "/";
    private static final String RULES = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; "
            + "img-src 'self' blob: data:; font-src 'self' blob: data:; connect-src 'self' blob: data:; worker-src 'self' blob:; "
            + "base-uri 'none'; form-action 'none'";
    private final MainActivity app;

    Assets(MainActivity app) {
        this.app = app;
    }

    static boolean ours(Uri u) {
        return "https".equals(u.getScheme()) && HOST.equals(u.getHost());
    }

    private static WebResourceResponse make(int code, String kind, InputStream body, String name) {
        Map<String, String> h = new HashMap<>();
        h.put("Content-Security-Policy", RULES);
        h.put("Cache-Control", "no-store");
        if (name != null) h.put("x-name", Uri.encode(name));
        return new WebResourceResponse(kind, kind.startsWith("text/") || kind.endsWith("json") ? "utf-8" : null, code, code == 200 ? "OK" : "Not found", h, body);
    }

    private static InputStream bytes(String s) {
        return new ByteArrayInputStream(s.getBytes(StandardCharsets.UTF_8));
    }

    private static String kind(String name) {
        switch (name.substring(name.lastIndexOf('.') + 1)) {
            case "html": return "text/html";
            case "js": return "text/javascript";
            case "css": return "text/css";
            case "json": return "application/json";
            case "woff2": return "font/woff2";
            case "txt": return "text/plain";
            default: return "application/octet-stream";
        }
    }

    WebResourceResponse answer(WebResourceRequest q) {
        if (!ours(q.getUrl())) return make(404, "text/plain", bytes(""), null);
        String name = q.getUrl().getPath().substring(1);
        try {
            if (name.isEmpty()) name = "index.html";
            if (name.equals("phone-info.js")) return make(200, "text/javascript", bytes(info()), null);
            if (name.equals("open-file")) return file();
            if (name.startsWith("lang/")) {
                try {
                    return make(200, "application/octet-stream", new ByteArrayInputStream(Languages.get(name.substring(5))), null);
                } catch (Net.Trouble e) {
                    return make(502, "text/plain", bytes(e.getMessage()), null);
                }
            }
            return make(200, kind(name), app.getAssets().open("web/" + name), null);
        } catch (IOException e) {
            return make(404, "text/plain", bytes(""), null);
        }
    }

    /** what the page needs to know before it starts */
    private String info() {
        return "self.APP=" + JSONObject.quote(Built.VERSION) + "; self.PHONE=true;self.PHONE_SDK=" + android.os.Build.VERSION.SDK_INT + ";self.APP_FILE=" + (app.incoming != null) + ";self.PHONE_DARK=" + app.dark() + ";self.PHONE_EDGES=[" + app.edges() + "];self.PHONE_VOICES=" + app.speech.voices() + ";";
    }

    /** a PDF opened with, or shared to, this app */
    private WebResourceResponse file() throws IOException {
        Uri u = app.incoming;
        app.incoming = null;
        if (u == null) return make(404, "text/plain", bytes(""), null);
        ContentResolver r = app.getContentResolver();
        String name = "Newspaper.pdf";
        try (Cursor c = r.query(u, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst() && c.getString(0) != null) name = c.getString(0);
        } catch (RuntimeException e) {
            Log.w(MainActivity.TAG, "no name", e);
        }
        try {
            InputStream in = r.openInputStream(u);
            if (in == null) throw new FileNotFoundException();
            return make(200, "application/pdf", in, name);
        } catch (SecurityException e) {
            Log.w(MainActivity.TAG, "not allowed to read", e);
            return make(404, "text/plain", bytes(""), null);
        }
    }
}
