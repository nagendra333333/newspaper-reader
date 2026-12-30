package reader;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.speech.tts.Voice;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** The phone's own voices. WebView has no speech of its own, so bridge.js offers these to the page as speechSynthesis. */
final class Speech {
    private final MainActivity app;
    private final TextToSpeech tts;
    private final AudioManager audio;
    private final AudioFocusRequest focus;
    private final AudioAttributes speech;
    private final BroadcastReceiver unplugged;
    private volatile boolean ready, keep, focused;
    private volatile String voices = "[]";

    Speech(MainActivity app) {
        this.app = app;
        audio = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        speech = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN).setAudioAttributes(speech).setWillPauseWhenDucked(true).setOnAudioFocusChangeListener(this::focus).build();
        unplugged = new BroadcastReceiver() {      // headphones were pulled out: don't read on through the speaker
            @Override
            public void onReceive(Context c, Intent i) {
                app.js("window.NR&&NR.listen&&NR.listen.pause()");
            }
        };
        app.registerReceiver(unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));
        tts = new TextToSpeech(app, this::started);
        tts.setAudioAttributes(speech);
        tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
            @Override
            public void onStart(String id) {
                tell(id, "start");
            }

            @Override
            public void onDone(String id) {
                tell(id, "done");
            }

            @Override
            @SuppressWarnings("deprecation")
            public void onError(String id) {
                tell(id, "error");
            }

            @Override
            public void onError(String id, int code) {
                Log.w(MainActivity.TAG, "voice error " + code);
                tell(id, "error");
            }
        });
    }

    private void tell(String id, String what) {
        app.js("window.phoneSpoken&&phoneSpoken(" + id + ",'" + what + "')");
    }

    private void started(int status) {
        if (status != TextToSpeech.SUCCESS) {
            Log.w(MainActivity.TAG, "no text-to-speech");
            return;
        }
        new Thread(() -> {      // listing the voices can take a second
            List<Voice> all = new ArrayList<>();
            try {
                Set<Voice> v = tts.getVoices();
                if (v != null) all.addAll(v);
            } catch (RuntimeException e) {
                Log.w(MainActivity.TAG, "voices", e);
            }
            Collections.sort(all, (a, b) -> a.getName().compareTo(b.getName()));
            JSONArray out = new JSONArray();
            for (Voice v : all) {
                if (v.getFeatures() != null && v.getFeatures().contains(TextToSpeech.Engine.KEY_FEATURE_NOT_INSTALLED)) continue;
                try {
                    out.put(new JSONObject().put("id", v.getName()).put("lang", v.getLocale().toLanguageTag()).put("net", v.isNetworkConnectionRequired()));
                } catch (JSONException e) {
                    Log.w(MainActivity.TAG, "voice", e);
                }
            }
            voices = out.toString();
            ready = true;
            app.js("window.phoneVoices&&phoneVoices(" + voices + ")");
        }).start();
    }

    String voices() {
        return voices;
    }

    void say(int id, String text, String voice, String lang, float rate) {
        if (!ready) {
            tell(String.valueOf(id), "error");
            return;
        }
        if (!focused) focused = audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        boolean set = false;
        for (Voice v : tts.getVoices()) if (v.getName().equals(voice)) set = tts.setVoice(v) == TextToSpeech.SUCCESS;
        if (!set && !lang.isEmpty()) tts.setLanguage(Locale.forLanguageTag(lang));
        tts.setSpeechRate(rate);
        int most = TextToSpeech.getMaxSpeechInputLength() - 1;
        if (tts.speak(text.length() > most ? text.substring(0, most) : text, TextToSpeech.QUEUE_FLUSH, new Bundle(), String.valueOf(id)) != TextToSpeech.SUCCESS) tell(String.valueOf(id), "error");
    }

    void hush() {
        tts.stop();
        if (!keep) leave();
    }

    /** true while a story is being listened to, also when it is paused */
    void keep(boolean on) {
        keep = on;
        if (!on) leave();
    }

    /** The sound comes from Android's voice service, so Android would not send the headphone buttons to this app.
     * A quarter of a second of silence from the app itself makes it the one that is playing. */
    void claimButtons() {
        try {
            short[] none = new short[2000];
            AudioTrack t = new AudioTrack.Builder().setAudioAttributes(speech).setTransferMode(AudioTrack.MODE_STATIC).setBufferSizeInBytes(none.length * 2)
                    .setAudioFormat(new AudioFormat.Builder().setEncoding(AudioFormat.ENCODING_PCM_16BIT).setSampleRate(8000).setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()).build();
            t.write(none, 0, none.length);
            t.play();
            new Handler(Looper.getMainLooper()).postDelayed(t::release, 600);
        } catch (RuntimeException e) {
            Log.w(MainActivity.TAG, "silence", e);
        }
    }

    boolean busy() {
        return keep;
    }

    private void leave() {
        if (focused) audio.abandonAudioFocusRequest(focus);
        focused = false;
    }

    private boolean interrupted;

    private void focus(int change) {      // a call or another app wants to be heard
        if (change == AudioManager.AUDIOFOCUS_GAIN) {
            if (interrupted) app.js("window.NR&&NR.listen&&NR.listen.play()");
            interrupted = false;
        } else {
            interrupted = change != AudioManager.AUDIOFOCUS_LOSS && keep;
            if (change == AudioManager.AUDIOFOCUS_LOSS) focused = false;
            app.js("window.NR&&NR.listen&&NR.listen.pause()");
        }
    }

    void close() {
        app.unregisterReceiver(unplugged);
        leave();
        tts.shutdown();
    }
}
