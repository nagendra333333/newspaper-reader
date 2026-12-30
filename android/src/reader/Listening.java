package reader;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.IBinder;
import android.util.Log;

/** Keeps reading aloud when the screen is off or another app is open, with buttons in the notification, on the lock screen and on headphones. */
public final class Listening extends Service {
    private static final String CHANNEL = "listening";
    private static Listening now;
    private static String title = "", paper = "";
    private static boolean playing;
    private MediaSession session;

    static void show(Context c, String t, String p, boolean on) {
        title = t;
        paper = p;
        playing = on;
        if (now != null) now.paint();
        else if (on) try {
            c.startForegroundService(new Intent(c, Listening.class));
        } catch (RuntimeException e) {      // Android doesn't allow it right now: the voice still works while the app is open
            Log.w(MainActivity.TAG, "listening", e);
        }
    }

    static void stop(Context c) {
        playing = false;
        c.stopService(new Intent(c, Listening.class));
    }

    private int id(String kind, String name) {
        return getResources().getIdentifier(name, kind, getPackageName());
    }

    private static void press(String what) {
        MainActivity.tell("window.NR&&NR.listen&&NR.listen." + what + "()");
    }

    @Override
    public void onCreate() {
        super.onCreate();
        now = this;
        NotificationChannel ch = new NotificationChannel(CHANNEL, getString(id("string", "listening")), NotificationManager.IMPORTANCE_LOW);
        ch.setShowBadge(false);
        getSystemService(NotificationManager.class).createNotificationChannel(ch);
        session = new MediaSession(this, "NewspaperReader");
        session.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                press("play");
            }

            @Override
            public void onPause() {
                press("pause");
            }

            @Override
            public void onSkipToNext() {
                press("next");
            }

            @Override
            public void onSkipToPrevious() {
                press("prev");
            }

            @Override
            public void onStop() {
                press("stop");
            }
        });
        session.setActive(true);
        paint();
    }

    @Override
    public int onStartCommand(Intent i, int flags, int start) {
        String what = i == null ? null : i.getAction();
        if (what != null && what.matches("toggle|next|prev|stop")) press(what);
        paint();
        return START_NOT_STICKY;
    }

    private Notification.Action button(String icon, String label, String what) {
        PendingIntent p = PendingIntent.getService(this, what.hashCode(), new Intent(this, Listening.class).setAction(what), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
        return new Notification.Action.Builder(Icon.createWithResource(this, id("drawable", icon)), label, p).build();
    }

    private void paint() {
        session.setMetadata(new MediaMetadata.Builder().putString(MediaMetadata.METADATA_KEY_TITLE, title).putString(MediaMetadata.METADATA_KEY_ARTIST, paper).build());
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS | PlaybackState.ACTION_STOP)
                .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED, PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1).build());
        Notification n = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(id("drawable", "ic_note")).setContentTitle(title).setContentText(paper).setOngoing(playing).setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC).setCategory(Notification.CATEGORY_TRANSPORT)
                .setContentIntent(PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class).setAction(Intent.ACTION_MAIN).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE))
                .addAction(button("ic_prev", "Previous sentence", "prev"))
                .addAction(playing ? button("ic_pause", "Pause", "toggle") : button("ic_play", "Play", "toggle"))
                .addAction(button("ic_next", "Next sentence", "next"))
                .addAction(button("ic_stop", "Stop", "stop"))
                .setStyle(new Notification.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(0, 1, 2)).build();
        startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
    }

    @Override
    public void onTaskRemoved(Intent i) {      // the app was swiped away
        press("stop");
        stopSelf();
    }

    @Override
    public void onDestroy() {
        now = null;
        session.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }
}
