package reader;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.FileOutputStream;
import java.io.IOException;

/** Lets another app read one file that this app hands to it: a shared picture, or an update for Android's installer. Nothing else can be reached. */
public final class Shared extends ContentProvider {
    static final String AUTHORITY = "io.github.nagendra333333.newspaperreader.shared";

    static File folder(Context c) {
        return new File(c.getCacheDir(), "shared");
    }

    static File file(Context c, String name, byte[] data) throws IOException {
        File d = folder(c), f = new File(d, SaveFiles.clean(name));
        if (!d.isDirectory() && !d.mkdirs()) throw new IOException("no folder");
        try (FileOutputStream o = new FileOutputStream(f)) {
            o.write(data);
        }
        return f;
    }

    static Uri uri(File f) {
        return new Uri.Builder().scheme("content").authority(AUTHORITY).appendPath(f.getName()).build();
    }

    static String kind(String name) {
        return name.endsWith(".png") ? "image/png" : name.endsWith(".apk") ? "application/vnd.android.package-archive" : "application/octet-stream";
    }

    private File find(Uri u) throws FileNotFoundException {
        String name = u.getLastPathSegment();
        if (name == null || u.getPathSegments().size() != 1 || name.contains("/") || name.startsWith(".")) throw new FileNotFoundException();
        File f = new File(folder(getContext()), name);
        if (!f.isFile()) throw new FileNotFoundException();
        return f;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri u, String mode) throws FileNotFoundException {
        if (!"r".equals(mode)) throw new FileNotFoundException("read only");
        return ParcelFileDescriptor.open(find(u), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public String getType(Uri u) {
        return kind(String.valueOf(u.getLastPathSegment()));
    }

    @Override
    public Cursor query(Uri u, String[] want, String where, String[] args, String order) {
        try {
            File f = find(u);
            MatrixCursor c = new MatrixCursor(new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE});
            c.addRow(new Object[]{f.getName(), f.length()});
            return c;
        } catch (FileNotFoundException e) {
            return null;
        }
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public Uri insert(Uri u, ContentValues v) {
        return null;
    }

    @Override
    public int delete(Uri u, String s, String[] a) {
        return 0;
    }

    @Override
    public int update(Uri u, ContentValues v, String s, String[] a) {
        return 0;
    }
}
