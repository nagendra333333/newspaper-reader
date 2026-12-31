package reader;

import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ActivityInfo;
import android.net.Uri;
import android.util.Base64;
import android.util.Log;
import android.webkit.JavascriptInterface;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** What the page may ask the phone to do. In the page this is the object `Phone`; android/page/bridge.js wraps it. */
final class Bridge {
    private final MainActivity app;
    private final Update update;
    private final Ai ai;
    private boolean playing;
    private final ExecutorService work = Executors.newCachedThreadPool();
    private final Map<Integer, ByteArrayOutputStream> parcels = new HashMap<>();      // files on their way from the page, in pieces

    Bridge(MainActivity app) {
        this.app = app;
        update = new Update(app);
        ai = new Ai(app.getApplicationContext());
    }

    /* ---------- small things that need no answer ---------- */

    @JavascriptInterface
    public void canGoBack(boolean yes) {
        app.runOnUiThread(() -> app.canGoBack(yes));
    }

    @JavascriptInterface
    public void bars(boolean onDark) {
        app.runOnUiThread(() -> app.bars(onDark));
    }

    /** a story on a phone that lies on its side fills the whole screen */
    @JavascriptInterface
    public void whole(boolean on) {
        app.runOnUiThread(() -> app.whole(on));
    }

    /** "side" turns the screen for a wide photo, also when the phone's own turning is locked; "free" leaves it to the phone again */
    @JavascriptInterface
    public void turn(String how) {
        app.runOnUiThread(() -> app.setRequestedOrientation(how.equals("side") ? ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE : ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED));
    }

    @JavascriptInterface
    public void typing(boolean on) {
        app.typing = on;
    }

    @JavascriptInterface
    public void say(int id, String text, String voice, String lang, float rate) {
        app.speech.say(id, text, voice, lang, rate);
    }

    @JavascriptInterface
    public void hush() {
        app.speech.hush();
    }

    /** what is being read aloud, for the lock screen: play, pause or stop */
    @JavascriptInterface
    public void listening(String how, String title, String paper) {
        app.runOnUiThread(() -> {
            app.speech.keep(!how.equals("stop"));
            if (how.equals("stop")) Listening.stop(app);
            else {
                if (how.equals("play") && !playing) app.speech.claimButtons();
                Listening.show(app, title, paper, how.equals("play"));
            }
            playing = how.equals("play");
        });
    }

    /* ---------- files from the page ---------- */

    @JavascriptInterface
    public void add(int parcel, String base64) {
        byte[] b = Base64.decode(base64, Base64.DEFAULT);
        synchronized (parcels) {
            ByteArrayOutputStream o = parcels.get(parcel);
            if (o == null) parcels.put(parcel, o = new ByteArrayOutputStream());
            o.write(b, 0, b.length);
        }
    }

    private byte[] parcel(JSONObject q) {
        synchronized (parcels) {
            ByteArrayOutputStream o = parcels.remove(q.optInt("parcel", -1));
            return o == null ? new byte[0] : o.toByteArray();
        }
    }

    /* ---------- questions: the answer comes back through phoneAnswer(id, ...) ---------- */

    @JavascriptInterface
    public void ask(int id, String what, String body) {
        work.execute(() -> {
            JSONObject r;
            try {
                r = answer(what, new JSONObject(body.isEmpty() ? "{}" : body));
            } catch (Exception e) {
                Log.e(MainActivity.TAG, what, e);
                r = fail("disk");
            }
            app.js("phoneAnswer(" + id + "," + r + ")");
        });
    }

    static JSONObject fail(String word) {
        try {
            return new JSONObject().put("error", word);
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private JSONObject answer(String what, JSONObject q) throws Exception {
        switch (what) {
            case "copy": {
                ClipData c = ClipData.newPlainText("Newspaper Reader", q.getString("text"));
                return clip(c);
            }
            case "copy-picture": {
                File f = Shared.file(app, "Story.png", parcel(q));
                ClipData c = new ClipData("Newspaper Reader", new String[]{"image/png", "text/plain"}, new ClipData.Item(q.optString("text"), null, Shared.uri(f)));
                return clip(c);
            }
            case "share": {
                Intent i = new Intent(Intent.ACTION_SEND).putExtra(Intent.EXTRA_TEXT, q.optString("text"));
                if (!q.optString("title").isEmpty()) i.putExtra(Intent.EXTRA_SUBJECT, q.getString("title"));
                if (q.has("parcel")) {
                    String name = q.getString("name");
                    Uri u = Shared.uri(Shared.file(app, name, parcel(q)));
                    i.setType(Shared.kind(name)).putExtra(Intent.EXTRA_STREAM, u).setClipData(ClipData.newRawUri(null, u));
                    i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                } else i.setType("text/plain");
                return start(Intent.createChooser(i, null));
            }
            case "files/save":
                return SaveFiles.save(app, q.getString("name"), q.optBoolean("over"), parcel(q));
            case "files/open":
                return new JSONObject().put("opened", SaveFiles.open(app));
            case "storage":
                return SaveFiles.storage(app);
            case "voices":
                return start(new Intent("com.android.settings.TTS_SETTINGS"));
            case "ai/models":
                return ai.models(q);
            case "ai/start":
                return ai.start(q);
            case "ai/progress":
                return ai.progress();
            case "ai/stop":
                return ai.stop();
            case "ai/key":
                return ai.key(q);
            case "ai/has-key":
                return ai.hasKey(q);
            case "browse": {      // a link that was pressed opens in the phone's browser
                Uri u = Uri.parse(q.optString("url"));
                return "https".equals(u.getScheme()) && u.getHost() != null ? start(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)) : fail("address");
            }
            case "update/check":
                return update.check();
            case "update/download":
                update.download();
                return update.progress();
            case "update/progress":
                return update.progress();
            case "update/allow":
                return update.allow();
            case "update/install":
                return update.install();
            default:
                return fail("unknown");
        }
    }

    private JSONObject clip(ClipData c) throws JSONException {
        ((ClipboardManager) app.getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(c);
        return new JSONObject().put("ok", true);
    }

    private JSONObject start(Intent i) throws JSONException {
        try {
            app.startActivity(i);
            return new JSONObject().put("ok", true);
        } catch (ActivityNotFoundException e) {
            return fail("no app");
        }
    }
}
