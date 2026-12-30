package reader;

/** Extra languages for page photos: downloaded once when the reader asks for one, and checked against these fingerprints.
 * They are Tesseract's own language files, from the npm package @tesseract.js-data. The Windows app has the same list (lang.rs). */
final class Languages {
    private static final String[][] PACKS = {
            {"hin", "1389692", "f3b6a0d320df38d886178cdd727b90dbf9df3db053adb32bd9cf73f0463cda07"},
            {"tam", "1446167", "2c4b255ede87931cb56c20a5b2b8e2cda4913e34fb3e4957f9b9e04ea069ff21"},
            {"tel", "1735518", "8b478895dfc1f5d6baee6f8e6cf84a873793dd8948124315437ff2dc38d49fe4"},
            {"kan", "1914250", "3ce2f873f3a8371e82a85c204fcfae1635e01b5796be26df0610e6916cb54cf0"},
            {"mal", "2794667", "a4a5b24474889dbbe9943bb3cb7b24819c1cd594f2f371340bba83c30fd81bf0"},
            {"ben", "1373429", "a7c1fd170b796d6b8d01b401d4bfcc54409f47b313a200e9e3756ce20d742725"},
            {"mar", "1966154", "e4c20d649ab646e1d46da35f45d357eea25b7f28af4b0a7af3e205abaf6be788"},
            {"guj", "1219824", "f23bec3f02feca371fb37fe1733fca94881af376dc06ede6168ca54068f20efc"},
            {"pan", "1396216", "10624ae040eb967316fcb1a1843421786a48542b22ef2fdd50afc00de58d27b5"},
            {"ori", "1058704", "b42f60e0460daf814952ed1b239723f9a4c4c694a29ab016d772a02c68ef5ddc"},
    };

    static byte[] get(String code) throws Net.Trouble {
        for (String[] p : PACKS) {
            if (!p[0].equals(code)) continue;
            byte[] b = Net.get("https://cdn.jsdelivr.net/npm/@tesseract.js-data/" + code + "@1.0.0/4.0.0_best_int/" + code + ".traineddata.gz", 8 << 20, null);
            if (b.length != Integer.parseInt(p[1]) || !Net.sha256(b).equals(p[2])) throw new Net.Trouble("damaged");
            return b;
        }
        throw new Net.Trouble("unknown");
    }
}
