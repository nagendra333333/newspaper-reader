package reader;

import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;

/** Check for updates: asks GitHub for the newest release, downloads its APK, checks it and hands it to Android's installer.
 * Nothing here runs until the button in the app is pressed. Android itself refuses an update that isn't signed with this app's key. */
final class Update {
    private static final String FROM = "https://github.com/" + Built.REPO + "/releases/";
    private final MainActivity app;
    private String version, file, sum, error;
    private int size, got;
    private boolean busy;
    private File ready;

    Update(MainActivity app) {
        this.app = app;
    }

    private static boolean newer(String a, String b) {
        String[] x = a.split("\\."), y = b.split("\\.");
        for (int i = 0; i < Math.max(x.length, y.length); i++) {
            int p = i < x.length ? MainActivity.major(x[i]) : 0, q = i < y.length ? MainActivity.major(y[i]) : 0;
            if (p != q) return p > q;
        }
        return false;
    }

    JSONObject check() throws JSONException {
        JSONObject out = new JSONObject().put("current", Built.VERSION);
        try {
            JSONObject v = new JSONObject(new String(Net.get(FROM + "latest/download/latest-android.json", 256 << 10, null), java.nio.charset.StandardCharsets.UTF_8));
            String ver = v.getString("version"), name = v.getString("file"), sha = v.getString("sha256").toLowerCase();
            int bytes = v.getInt("size");
            if (!ver.matches("[0-9.]{1,20}") || !name.matches("[A-Za-z0-9._-]{1,80}\\.apk") || !sha.matches("[0-9a-f]{64}") || bytes <= 0) return out.put("error", "offline");
            synchronized (this) {
                version = ver;
                file = name;
                sum = sha;
                size = bytes;
            }
            return out.put("latest", ver).put("newer", newer(ver, Built.VERSION)).put("size", bytes).put("notes", v.optString("notes"));
        } catch (Net.Trouble e) {
            return out.put("error", e.getMessage());
        } catch (JSONException e) {
            return out.put("error", "offline");
        }
    }

    synchronized void download() {
        if (busy || version == null || !newer(version, Built.VERSION)) return;
        busy = true;
        got = 0;
        ready = null;
        error = null;
        String url = FROM + "download/v" + version + "/" + file, want = sum;
        int bytes = size;
        new Thread(() -> {
            File f = null;
            String bad = null;
            try {
                byte[] b = Net.get(url, 200 << 20, n -> got = n);
                if (b.length != bytes || !Net.sha256(b).equals(want)) bad = "damaged";
                else f = Shared.file(app, "Newspaper-Reader.apk", b);
            } catch (Net.Trouble e) {
                bad = e.getMessage();
            } catch (IOException e) {
                bad = "disk";
            }
            synchronized (this) {
                busy = false;
                ready = f;
                error = bad;
            }
        }).start();
    }

    synchronized JSONObject progress() throws JSONException {
        JSONObject o = new JSONObject().put("got", got).put("size", size).put("ready", ready != null);
        return error == null ? o : o.put("error", error);
    }

    /** the switch in Android's settings that lets this app install its updates; the page explains it first */
    JSONObject allow() throws JSONException {
        app.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + app.getPackageName())));
        return new JSONObject().put("ok", true);
    }

    /** Android asks the reader to confirm. The first time it also has to allow this app to install updates. */
    synchronized JSONObject install() throws JSONException {
        if (ready == null) return Bridge.fail("disk");
        if (!app.getPackageManager().canRequestPackageInstalls()) return Bridge.fail("allow");
        app.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(Shared.uri(ready), "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK));
        return new JSONObject().put("started", true);
    }
}
