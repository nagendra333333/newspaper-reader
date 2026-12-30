package reader;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** API keys for AI services. Each belongs to the one address it was entered for and is only ever sent there.
 * They are encrypted with a key that never leaves Android's own key store. The page can save, replace or remove one, but never read it back. */
final class Keys {
    private static final String NAME = "ai-keys";

    private static SharedPreferences file(Context c) {
        return c.getSharedPreferences(NAME, Context.MODE_PRIVATE);
    }

    private static SecretKey lock() throws GeneralSecurityException, java.io.IOException {
        KeyStore s = KeyStore.getInstance("AndroidKeyStore");
        s.load(null);
        if (s.getKey(NAME, null) instanceof SecretKey) return (SecretKey) s.getKey(NAME, null);
        KeyGenerator g = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
        g.init(new KeyGenParameterSpec.Builder(NAME, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return g.generateKey();
    }

    /** place: the host and port, such as "api.groq.com:443" */
    static String get(Context c, String place) {
        String shut = file(c).getString(place, null);
        if (shut == null) return "";
        try {
            byte[] b = Base64.decode(shut, Base64.NO_WRAP);
            Cipher x = Cipher.getInstance("AES/GCM/NoPadding");
            x.init(Cipher.DECRYPT_MODE, lock(), new GCMParameterSpec(128, b, 0, 12));
            return new String(x.doFinal(b, 12, b.length - 12), StandardCharsets.UTF_8);
        } catch (Exception e) {      // the phone's key store was reset: the key has to be entered again
            Log.w(MainActivity.TAG, "key", e);
            return "";
        }
    }

    /** an empty key removes the saved one */
    static JSONObject save(Context c, String place, String typed) throws JSONException {
        String key = typed.trim();
        if (key.isEmpty()) {
            return file(c).edit().remove(place).commit() ? new JSONObject().put("end", "") : Bridge.fail("disk");
        }
        if (!key.matches("[\\x21-\\x7e]{1,1000}")) return Bridge.fail("key");
        try {
            Cipher x = Cipher.getInstance("AES/GCM/NoPadding");
            x.init(Cipher.ENCRYPT_MODE, lock());
            byte[] iv = x.getIV(), shut = x.doFinal(key.getBytes(StandardCharsets.UTF_8)), all = new byte[12 + shut.length];
            System.arraycopy(iv, 0, all, 0, 12);
            System.arraycopy(shut, 0, all, 12, shut.length);
            return file(c).edit().putString(place, Base64.encodeToString(all, Base64.NO_WRAP)).commit() ? new JSONObject().put("end", end(key)) : Bridge.fail("disk");
        } catch (Exception e) {
            Log.e(MainActivity.TAG, "key", e);
            return Bridge.fail("disk");
        }
    }

    /** the last four letters, to tell keys apart; nothing of a very short one */
    static String end(String key) {
        return key.length() < 12 ? "" : key.substring(key.length() - 4);
    }
}
