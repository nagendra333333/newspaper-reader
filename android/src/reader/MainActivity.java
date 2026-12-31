package reader;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.res.Configuration;
import android.graphics.Insets;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Log;
import android.view.ActionMode;
import android.view.Gravity;
import android.view.Menu;
import android.view.MenuItem;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.ConsoleMessage;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

/** The one window of the app. The reader itself is the same pages as in the Windows app (web/), shown by Android's WebView. */
public final class MainActivity extends Activity {
    static final String TAG = "NewspaperReader";
    private static final int PICK = 1, OLDEST = 111;      // OLDEST: the first WebView version with everything the pages use
    private static MainActivity now;                      // the open window, for the listening service

    WebView web;
    Speech speech;
    volatile Uri incoming;                                // a PDF handed over by another app, until the page has read it
    volatile boolean typing;                              // a text box has the focus: keep Android's own Cut, Copy and Paste
    private FrameLayout root;
    private ValueCallback<Uri[]> picking;
    private boolean canGoBack, dark;
    private String edges = "";
    private Object backCall;

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        now = this;
        edgeToEdge();
        PackageInfo engine = WebView.getCurrentWebViewPackage();
        if (engine == null || major(engine.versionName) < OLDEST) {
            tooOld();
            return;
        }
        if (saved == null) take(getIntent());
        dark = isDark(getResources().getConfiguration());
        speech = new Speech(this);
        root = new FrameLayout(this);
        root.setBackgroundColor(getColor(id("color", "surface")));
        setContentView(root);
        open();
        root.setOnApplyWindowInsetsListener((v, in) -> insets(in));
        if (Build.VERSION.SDK_INT >= 33) backCall = (OnBackInvokedCallback) this::back;
        bars(dark);
    }

    // resources by name: build.sh compiles without a generated R class
    int id(String kind, String name) {
        return getResources().getIdentifier(name, kind, getPackageName());
    }

    static int major(String v) {
        try {
            return Integer.parseInt(v.split("\\.")[0]);
        } catch (RuntimeException e) {
            return 0;
        }
    }

    static boolean isDark(Configuration c) {
        return (c.uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
    }

    /* ---------- the page ---------- */

    private void open() {
        web = new Page(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setGeolocationEnabled(false);
        s.setSupportMultipleWindows(false);
        s.setBuiltInZoomControls(false);
        s.setTextZoom(Math.round(100 * getResources().getConfiguration().fontScale));
        web.setBackgroundColor(getColor(id("color", "surface")));
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);      // keep reading aloud when the screen is off
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);      // only in the test build
        Assets assets = new Assets(this);
        web.addJavascriptInterface(new Bridge(this), "Phone");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest q) {
                return assets.answer(q);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest q) {
                return !Assets.ours(q.getUrl());      // never leave the reader's own pages
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                js("window.phoneEdges&&phoneEdges(" + edges + ")");
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                // Android stopped the page, usually to free memory: open it again
                Log.w(TAG, "page stopped, crash=" + d.didCrash());
                Listening.stop(MainActivity.this);
                speech.hush();
                root.removeView(v);
                v.destroy();
                open();
                return true;
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> done, FileChooserParams p) {
                if (picking != null) picking.onReceiveValue(null);
                picking = done;
                String[] kinds = p.getAcceptTypes();
                String kind = kinds.length > 0 ? kinds[0] : "";
                Intent i = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType(kind.contains("pdf") ? "application/pdf" : "*/*");
                try {
                    startActivityForResult(i, PICK);
                } catch (ActivityNotFoundException e) {
                    picking = null;
                    done.onReceiveValue(null);
                }
                return true;
            }

            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                Log.println(m.messageLevel() == ConsoleMessage.MessageLevel.ERROR ? Log.ERROR : Log.INFO, TAG, m.message() + " (" + m.sourceId().replaceAll(".*/", "") + ":" + m.lineNumber() + ")");
                return true;
            }
        });
        root.addView(web, 0, new FrameLayout.LayoutParams(-1, -1));
        web.loadUrl(Assets.HOME);
        web.requestFocus();
    }

    /** The WebView, without Android's floating Copy/Share bar over a story: the reader shows its own menu there. */
    private final class Page extends WebView {
        Page(Context c) {
            super(c);
        }

        @Override
        public ActionMode startActionMode(ActionMode.Callback cb, int type) {
            return super.startActionMode(typing ? cb : new Quiet(cb), type);
        }
    }

    private static final class Quiet extends ActionMode.Callback2 {
        private final ActionMode.Callback real;

        Quiet(ActionMode.Callback real) {
            this.real = real;
        }

        @Override
        public boolean onCreateActionMode(ActionMode m, Menu menu) {
            boolean ok = real.onCreateActionMode(m, menu);
            menu.clear();
            return ok;
        }

        @Override
        public boolean onPrepareActionMode(ActionMode m, Menu menu) {
            real.onPrepareActionMode(m, menu);
            menu.clear();
            return true;
        }

        @Override
        public boolean onActionItemClicked(ActionMode m, MenuItem i) {
            return real.onActionItemClicked(m, i);
        }

        @Override
        public void onDestroyActionMode(ActionMode m) {
            real.onDestroyActionMode(m);
        }

        @Override
        public void onGetContentRect(ActionMode m, View v, Rect r) {
            if (real instanceof ActionMode.Callback2) ((ActionMode.Callback2) real).onGetContentRect(m, v, r);
            else super.onGetContentRect(m, v, r);
        }
    }

    /** runs a line of script in the page */
    void js(String code) {
        runOnUiThread(() -> {
            if (web != null) web.evaluateJavascript(code, null);
        });
    }

    static void tell(String code) {
        if (now != null) now.js(code);
    }

    /* ---------- edges, colours, back ---------- */

    @SuppressWarnings("deprecation")
    private void edgeToEdge() {
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        else getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    /** The page is drawn behind the status and navigation bars and is told how wide they are. The keyboard makes the page shorter. */
    @SuppressWarnings("deprecation")
    private WindowInsets insets(WindowInsets in) {
        int t, r, b, l, keys;
        if (Build.VERSION.SDK_INT >= 30) {
            Insets i = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
            t = i.top; r = i.right; b = i.bottom; l = i.left;
            keys = in.getInsets(WindowInsets.Type.ime()).bottom;
        } else {
            t = in.getSystemWindowInsetTop(); r = in.getSystemWindowInsetRight(); l = in.getSystemWindowInsetLeft();
            b = in.getStableInsetBottom();
            keys = in.getSystemWindowInsetBottom() > b ? in.getSystemWindowInsetBottom() : 0;
        }
        root.setPadding(0, 0, 0, keys);
        if (keys > 0) b = 0;
        float d = getResources().getDisplayMetrics().density;
        edges = t / d + "," + r / d + "," + b / d + "," + l / d + "," + (keys > 0);
        js("window.phoneEdges&&phoneEdges(" + edges + ")");
        return Build.VERSION.SDK_INT >= 30 ? WindowInsets.CONSUMED : in.consumeSystemWindowInsets();      // a newer WebView would make room for them a second time
    }

    String edges() {
        return edges;
    }

    boolean dark() {
        return dark;
    }

    /** light or dark icons in the status bar, to suit what is under them */
    @SuppressWarnings("deprecation")
    void bars(boolean onDark) {
        View v = getWindow().getDecorView();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = v.getWindowInsetsController();
            int both = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            if (c != null) c.setSystemBarsAppearance(onDark ? 0 : both, both);
        } else {
            int light = View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR, f = v.getSystemUiVisibility();
            v.setSystemUiVisibility(onDark ? f & ~light : f | light);
        }
    }

    private boolean whole;

    /** hides the status and navigation bars; a swipe from the edge shows them for a moment */
    @SuppressWarnings("deprecation")
    void whole(boolean on) {
        if (on == whole) return;
        whole = on;
        View v = getWindow().getDecorView();
        if (Build.VERSION.SDK_INT >= 30) {
            WindowInsetsController c = v.getWindowInsetsController();
            if (c == null) return;
            c.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
            if (on) c.hide(WindowInsets.Type.systemBars());
            else c.show(WindowInsets.Type.systemBars());
        } else {
            int hide = View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY, f = v.getSystemUiVisibility();
            v.setSystemUiVisibility(on ? f | hide : f & ~hide);
        }
    }

    @Override
    public void onConfigurationChanged(Configuration c) {
        super.onConfigurationChanged(c);
        if (web == null) return;
        web.getSettings().setTextZoom(Math.round(100 * c.fontScale));
        dark = isDark(c);
        root.setBackgroundColor(getColor(id("color", "surface")));
        js("window.phoneTheme&&phoneTheme(" + dark + ")");
    }

    /** The page says whether there is something to go back from. If not, Android's own back applies. */
    void canGoBack(boolean yes) {
        if (yes == canGoBack) return;
        canGoBack = yes;
        if (Build.VERSION.SDK_INT < 33) return;
        if (yes) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, (OnBackInvokedCallback) backCall);
        else getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback((OnBackInvokedCallback) backCall);
    }

    private void back() {
        js("NR.back()");
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {      // before Android 13
        if (canGoBack) back();
        else if (speech != null && speech.busy()) moveTaskToBack(true);
        else super.onBackPressed();
    }

    /* ---------- files from other apps ---------- */

    private boolean take(Intent i) {
        if (i == null || (i.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return false;
        Uri u = null;
        if (Intent.ACTION_VIEW.equals(i.getAction())) u = i.getData();
        else if (Intent.ACTION_SEND.equals(i.getAction())) u = i.getParcelableExtra(Intent.EXTRA_STREAM);
        if (u == null || !"content".equals(u.getScheme()) || Shared.AUTHORITY.equals(u.getAuthority())) return false;
        incoming = u;
        return true;
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        setIntent(i);
        if (web != null && take(i)) js("window.NR&&NR.incoming&&NR.incoming()");
    }

    @Override
    protected void onActivityResult(int what, int result, Intent data) {
        super.onActivityResult(what, result, data);
        if (what != PICK || picking == null) return;
        picking.onReceiveValue(result == RESULT_OK && data != null && data.getData() != null ? new Uri[]{data.getData()} : null);
        picking = null;
    }

    /* ---------- coming and going ---------- */

    @Override
    protected void onPause() {
        super.onPause();
        if (web != null && !speech.busy()) web.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web == null) return;
        web.onResume();
        js("window.phoneBack&&phoneBack()");      // a permission or a voice may have been added meanwhile
    }

    @Override
    protected void onDestroy() {
        if (now == this) now = null;
        if (speech != null) speech.close();
        Listening.stop(this);
        if (web != null) {
            root.removeView(web);
            web.destroy();
            web = null;
        }
        super.onDestroy();
    }

    /* ---------- a phone whose WebView is too old ---------- */

    private void tooOld() {
        int p = Math.round(24 * getResources().getDisplayMetrics().density), ink = getColor(id("color", "ink"));
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setGravity(Gravity.CENTER_VERTICAL);
        l.setPadding(p, p, p, p);
        TextView h = new TextView(this), t = new TextView(this);
        h.setText(id("string", "old_title"));
        h.setTextSize(24);
        h.setTextColor(ink);
        t.setText(id("string", "old_text"));
        t.setTextSize(17);
        t.setTextColor(ink);
        t.setPadding(0, p / 2, 0, p);
        Button b = new Button(this);
        b.setText(id("string", "old_button"));
        b.setOnClickListener(v -> {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("market://details?id=com.google.android.webview")));
            } catch (ActivityNotFoundException e) {
                Log.w(TAG, "no store");
            }
        });
        l.addView(h);
        l.addView(t);
        l.addView(b);
        setContentView(l);
    }
}
