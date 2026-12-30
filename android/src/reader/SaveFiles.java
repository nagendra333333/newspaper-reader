package reader;

import android.content.ActivityNotFoundException;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.app.DownloadManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.webkit.MimeTypeMap;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.IOException;
import java.io.OutputStream;

/** Clippings and backups: ordinary files in Documents/Newspaper Clippings, where the Files app and other apps can find them. */
final class SaveFiles {
    private static final String FOLDER = "Documents/Newspaper Clippings/";

    /** a plain file name, never a path */
    static String clean(String name) {
        String n = name.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]+", " ").trim().replaceAll("^\\.+", "");
        return n.length() > 150 ? n.substring(n.length() - 150).trim() : n.isEmpty() ? "File" : n;
    }

    static JSONObject save(Context c, String wanted, boolean over, byte[] data) throws JSONException {
        String name = clean(wanted), ext = name.substring(name.lastIndexOf('.') + 1).toLowerCase();
        if (!ext.matches("md|html|png|json")) return Bridge.fail("name");
        if (data.length == 0) return Bridge.fail("empty");
        ContentResolver r = c.getContentResolver();
        Uri all = MediaStore.Files.getContentUri(MediaStore.VOLUME_EXTERNAL_PRIMARY), to = null;
        if (over) try (Cursor q = r.query(all, new String[]{MediaStore.MediaColumns._ID}, MediaStore.MediaColumns.RELATIVE_PATH + "=? AND " + MediaStore.MediaColumns.DISPLAY_NAME + "=?", new String[]{FOLDER, name}, null)) {
            if (q != null && q.moveToFirst()) to = ContentUris.withAppendedId(all, q.getLong(0));
        }
        try {
            if (to == null) {
                String kind = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                ContentValues v = new ContentValues();
                v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                v.put(MediaStore.MediaColumns.MIME_TYPE, kind == null ? "application/octet-stream" : kind);
                v.put(MediaStore.MediaColumns.RELATIVE_PATH, FOLDER);
                to = r.insert(all, v);      // a taken name gets a number
            }
            if (to == null) return Bridge.fail("disk");
            try (OutputStream o = r.openOutputStream(to, "wt")) {
                if (o == null) return Bridge.fail("disk");
                o.write(data);
            }
        } catch (IOException | RuntimeException e) {
            android.util.Log.e(MainActivity.TAG, "save", e);
            return Bridge.fail("disk");
        }
        try (Cursor q = r.query(to, new String[]{MediaStore.MediaColumns.DISPLAY_NAME}, null, null, null)) {
            if (q != null && q.moveToFirst()) name = q.getString(0);
        }
        return new JSONObject().put("name", name).put("path", FOLDER + name);
    }

    static boolean open(Context c) {
        Uri u = DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:" + FOLDER.substring(0, FOLDER.length() - 1));
        try {
            c.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, DocumentsContract.Document.MIME_TYPE_DIR));
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            try {
                c.startActivity(new Intent(DownloadManager.ACTION_VIEW_DOWNLOADS));
                return true;
            } catch (ActivityNotFoundException x) {
                return false;
            }
        }
    }

    private static long weigh(File f) {
        File[] in = f.listFiles();
        if (in == null) return f.length();
        long n = 0;
        for (File x : in) n += weigh(x);
        return n;
    }

    /** everything the app keeps; "engine" is what isn't the reader's own data */
    static JSONObject storage(Context c) throws JSONException {
        long all = weigh(c.getDataDir()), own = weigh(new File(c.getDataDir(), "app_webview/Default/IndexedDB"));
        return new JSONObject().put("folder", "its own space on this phone").put("bytes", all).put("engine", Math.max(0, all - own));
    }
}
