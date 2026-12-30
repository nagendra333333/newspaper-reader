package reader;

import android.content.Context;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Asks an AI service on the internet, such as Groq or NVIDIA NIM, for a summary, only when the reader presses the button.
 * All of them speak the same language: OpenAI's /models and /chat/completions. The Windows app has the same in ai.rs. */
final class Ai {
    private static final Pattern PLACE = Pattern.compile("https://([A-Za-z0-9][A-Za-z0-9.-]{0,248})(?::(\\d{1,5}))?((?:/[A-Za-z0-9/._-]*)?)");

    /** one question and its answer so far */
    private static final class Talk {
        final StringBuilder text = new StringBuilder();
        final JSONArray links = new JSONArray();
        final List<String> seen = new ArrayList<>();
        volatile HttpURLConnection line;
        boolean done, thinking, cut, stopped;
        String error;
        int status;
    }

    private static final class Trouble extends Exception {
        final int status;

        Trouble(String said, int status) {
            super(said);
            this.status = status;
        }
    }

    private final Context app;
    private Talk now = new Talk();

    Ai(Context app) {
        this.app = app;
    }

    /** the host and port a key belongs to, or null if this isn't the address of a service */
    private static String place(String url) {
        Matcher m = PLACE.matcher(url.trim());
        if (!m.matches()) return null;
        int port = m.group(2) == null ? 443 : Integer.parseInt(m.group(2));
        return port < 1 || port > 65535 ? null : m.group(1).toLowerCase() + ":" + port;
    }

    private static String clean(String url) {
        return url.trim().replaceAll("/+$", "");
    }

    /* ---------- keys ---------- */

    JSONObject key(JSONObject q) throws JSONException {
        String at = place(q.optString("url"));
        return at == null ? Bridge.fail("address") : Keys.save(app, at, q.optString("key"));
    }

    JSONObject hasKey(JSONObject q) throws JSONException {
        String at = place(q.optString("url")), key = at == null ? "" : Keys.get(app, at);
        return new JSONObject().put("saved", !key.isEmpty()).put("end", Keys.end(key));
    }

    /* ---------- one request ---------- */

    private HttpURLConnection open(String base, String what, byte[] body) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(clean(base) + what).openConnection();
        c.setInstanceFollowRedirects(false);      // the key goes only to the address it was saved for
        c.setConnectTimeout(20000);
        c.setReadTimeout(300000);                 // a big model can think for minutes before its first word
        c.setUseCaches(false);
        c.setRequestProperty("Content-Type", "application/json");
        c.setRequestProperty("Accept", "application/json, text/event-stream");
        c.setRequestProperty("Accept-Encoding", "identity");
        c.setRequestProperty("User-Agent", "NewspaperReader");
        String key = Keys.get(app, place(base));
        if (!key.isEmpty()) c.setRequestProperty("Authorization", "Bearer " + key);
        if (body != null) {
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(body.length);
            try (OutputStream o = c.getOutputStream()) {
                o.write(body);
            }
        }
        return c;
    }

    private static String all(InputStream in) throws IOException {
        if (in == null) return "";
        StringBuilder s = new StringBuilder();
        try (BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8))) {
            char[] part = new char[8192];
            for (int n; (n = r.read(part)) > 0 && s.length() < 8 << 20; ) s.append(part, 0, n);
        }
        return s.toString();
    }

    /** the service's own words about what went wrong; they are worded a little differently everywhere */
    private static Trouble trouble(HttpURLConnection c, int status) {
        String said = "";
        try {
            String t = all(c.getErrorStream()).trim();
            JSONObject v = t.startsWith("[") ? new JSONArray(t).getJSONObject(0) : new JSONObject(t);
            Object e = v.opt("error");
            said = e instanceof JSONObject ? ((JSONObject) e).optString("message") : e instanceof String ? (String) e : "";
            for (String k : new String[]{"detail", "message", "title"}) if (said.isEmpty() && v.opt(k) instanceof String) said = v.optString(k);
        } catch (IOException | JSONException e) {
            Log.w(MainActivity.TAG, "answer " + status);
        }
        return new Trouble(said.trim().isEmpty() ? "error " + status : said.trim(), status);
    }

    JSONObject models(JSONObject q) throws JSONException {
        String base = q.optString("url");
        if (place(base) == null) return Bridge.fail("address");
        HttpURLConnection c = null;
        try {
            c = open(base, "/models", null);
            int code = c.getResponseCode();
            if (code != 200) {
                Trouble t = trouble(c, code);
                return Bridge.fail(t.getMessage()).put("status", code);
            }
            String t = all(c.getInputStream()).trim();
            JSONArray list = t.startsWith("[") ? new JSONArray(t) : new JSONObject(t).optJSONArray("data"), out = new JSONArray();
            for (int i = 0; list != null && i < list.length(); i++) if (list.optJSONObject(i) != null && !list.getJSONObject(i).optString("id").isEmpty()) out.put(list.getJSONObject(i).getString("id"));
            return new JSONObject().put("models", out);
        } catch (IOException | JSONException e) {
            Log.w(MainActivity.TAG, "models: " + e);
            return Bridge.fail("off");
        } finally {
            if (c != null) c.disconnect();
        }
    }

    /* ---------- a summary, word by word ---------- */

    JSONObject start(JSONObject q) throws JSONException {
        String base = q.optString("url"), model = q.optString("model");
        if (place(base) == null) return Bridge.fail("address");
        if (model.isEmpty()) return Bridge.fail("model");
        stop();
        JSONObject body = new JSONObject().put("model", model).put("stream", true).put("messages", new JSONArray().put(new JSONObject().put("role", "user").put("content", q.optString("prompt")))), more = q.optJSONObject("more");
        if (more != null) for (String k : new String[]{"tools", "tool_choice", "max_tokens"}) if (more.has(k)) body.put(k, more.get(k));
        Talk t = new Talk();
        synchronized (this) {
            now = t;
        }
        new Thread(() -> {
            String error = null;
            int status = 0;
            try {
                write(t, base, body.toString().getBytes(StandardCharsets.UTF_8));
            } catch (Trouble e) {
                error = e.getMessage();
                status = e.status;
            } catch (IOException | RuntimeException e) {
                Log.w(MainActivity.TAG, "summary: " + e);
                error = "off";
            }
            synchronized (this) {
                if (!t.stopped) {
                    t.done = true;
                    if (error != null) {
                        t.error = error;
                        t.status = status;
                    }
                }
            }
        }).start();
        return progress();
    }

    private void write(Talk t, String base, byte[] body) throws IOException, Trouble {
        HttpURLConnection c = open(base, "/chat/completions", body);
        t.line = c;
        try {
            synchronized (this) {
                if (t.stopped) return;
            }
            int code = c.getResponseCode();
            if (code != 200) throw trouble(c, code);
            try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
                for (String l; (l = r.readLine()) != null; ) {
                    synchronized (this) {
                        if (t.stopped) return;
                    }
                    l = l.trim();
                    if (l.startsWith("data:")) l = l.substring(5).trim();
                    if (l.startsWith("{")) line(t, l);
                }
            }
        } finally {
            c.disconnect();
        }
    }

    private synchronized void line(Talk t, String l) {
        try {
            JSONObject v = new JSONObject(l), e = v.optJSONObject("error"), c = v.optJSONArray("choices") == null ? null : v.getJSONArray("choices").optJSONObject(0);
            if (e != null) t.error = e.optString("message", "error");
            if (c == null) return;
            JSONObject said = c.optJSONObject("delta") != null ? c.getJSONObject("delta") : c.optJSONObject("message");
            if ("length".equals(c.opt("finish_reason"))) t.cut = true;
            if (said == null) return;
            if (said.opt("content") instanceof String) t.text.append(said.getString("content"));
            if (said.opt("reasoning") instanceof String || said.opt("reasoning_content") instanceof String) t.thinking = true;
            JSONArray notes = said.optJSONArray("annotations");
            for (int i = 0; notes != null && i < notes.length(); i++) {
                JSONObject u = notes.optJSONObject(i) == null ? null : notes.getJSONObject(i).optJSONObject("url_citation");
                String url = u == null ? "" : u.optString("url");
                if (url.isEmpty() || t.seen.contains(url) || t.seen.size() >= 30) continue;
                t.seen.add(url);
                t.links.put(new JSONObject().put("url", url).put("title", u.optString("title")));
            }
        } catch (JSONException e) {
            Log.w(MainActivity.TAG, "a line that isn't JSON");
        }
    }

    synchronized JSONObject progress() throws JSONException {
        return new JSONObject().put("text", now.text.toString()).put("done", now.done).put("error", now.error == null ? JSONObject.NULL : now.error).put("status", now.status)
                .put("thinking", now.thinking).put("cut", now.cut).put("links", new JSONArray(now.links.toString()));
    }

    JSONObject stop() throws JSONException {
        HttpURLConnection c = null;
        synchronized (this) {
            if (!now.done) {
                now.stopped = now.done = true;
                now.error = "stopped";
                c = now.line;
            }
        }
        if (c != null) c.disconnect();
        return new JSONObject().put("stopped", true);
    }
}
