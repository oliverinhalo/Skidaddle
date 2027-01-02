package app.skiddadle;

import android.annotation.SuppressLint;
import android.app.ActivityManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.BroadcastReceiver;
import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.verify.domain.DomainVerificationManager;
import android.content.pm.verify.domain.DomainVerificationUserState;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.util.Base64;
import android.view.WindowManager;
import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

/**
 * What the website cannot do for itself: put a newer version of this app in place, buzz in a pattern, talk, sound an
 * alarm, turn the sound up, keep the phone awake, ask to keep running in the background or to open its own links, and
 * share a file.
 *
 * The website decides when to update. Android decides whether to allow it: an update is refused unless
 * it is this same app, signed with the same key, and newer. An app sold on Google Play may not update
 * itself, so take this and REQUEST_INSTALL_PACKAGES out before ever putting it there.
 */
@CapacitorPlugin(name = "Shell")
public class ShellPlugin extends Plugin {

    private static final String RESULT = "app.skiddadle.INSTALL_RESULT";
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private volatile PluginCall installing;
    private TextToSpeech voice;
    private boolean voiceReady;
    private String waiting;
    /** The newest line asked for, and the newest one that has begun. */
    private int asked;
    private final AtomicInteger begun = new AtomicInteger();
    private PowerManager.WakeLock awake;
    private AudioTrack siren;

    private final BroadcastReceiver results = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            installResult(intent);
        }
    };

    @Override
    public void load() {
        ContextCompat.registerReceiver(getContext(), results, new IntentFilter(RESULT), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override
    protected void handleOnDestroy() {
        getContext().unregisterReceiver(results);
        work.shutdownNow();
        if (voice != null) voice.shutdown();
        if (awake != null && awake.isHeld()) awake.release();
        if (siren != null) siren.release();
    }

    @PluginMethod
    public void about(PluginCall call) {
        try {
            JSObject about = new JSObject();
            about.put("version", ownVersion());
            about.put("shell", shellId());
            about.put("allowed", allowed());
            // From Android 12, an app that may install apps can replace itself without asking each time.
            about.put("quiet", allowed() && Build.VERSION.SDK_INT >= Build.VERSION_CODES.S);
            // See enableOnBackInvokedCallback in the manifest.
            about.put("back", Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE);
            call.resolve(about);
        } catch (Exception e) {
            call.reject("Could not read the app version.", e);
        }
    }

    /** What shows behind the clock and the bar at the bottom, where the page does not reach under them. */
    @PluginMethod
    public void paint(PluginCall call) {
        int colour;
        try {
            colour = Color.parseColor(call.getString("colour", ""));
        } catch (RuntimeException e) {
            call.reject("Needs a colour.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            getActivity().getWindow().getDecorView().setBackgroundColor(colour);
            call.resolve();
        });
    }

    /** Opens the settings page where the person allows this app to install its own updates. */
    @PluginMethod
    public void allow(PluginCall call) {
        Intent page = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + getContext().getPackageName()));
        startActivityForResult(call, page, "allowAnswered");
    }

    @ActivityCallback
    private void allowAnswered(PluginCall call, ActivityResult result) {
        if (call != null) call.resolve(new JSObject().put("allowed", allowed()));
    }

    /** Fetches a version ready for `install`. Does nothing if it is already here. */
    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url", "");
        Integer version = call.getInt("version");
        if (version == null || !url.startsWith("https://")) {
            call.reject("Needs a version and a secure address.");
            return;
        }
        work.execute(() -> {
            File file = update(version);
            try {
                if (!file.exists()) {
                    clearUpdates();
                    fetch(url, file);
                }
                call.resolve();
            } catch (Exception e) {
                call.reject("The download did not finish.", e);
            }
        });
    }

    /** Puts a downloaded version in place. If it works, Android closes the app, so this never answers. */
    @PluginMethod
    public void install(PluginCall call) {
        // The website never asks during a game. If it ever did, this would end the game for this player.
        if (LivePlugin.playing) {
            call.reject("A game is on.", "PLAYING");
            return;
        }
        Integer version = call.getInt("version");
        work.execute(() -> {
            File file = version == null ? null : update(version);
            if (file == null || !file.exists()) {
                call.reject("Nothing has been downloaded.");
                return;
            }
            PackageInstaller installer = getContext().getPackageManager().getPackageInstaller();
            int id = -1;
            try {
                PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
                // Never anything but this app, whatever the file turns out to be.
                params.setAppPackageName(getContext().getPackageName());
                params.setSize(file.length());
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
                }
                id = installer.createSession(params);
                try (PackageInstaller.Session session = installer.openSession(id)) {
                    try (InputStream in = new FileInputStream(file); OutputStream out = session.openWrite("base.apk", 0, file.length())) {
                        copy(in, out, null, 0);
                        session.fsync(out);
                    }
                    installing = call;
                    session.commit(resultIntent(id).getIntentSender());
                }
            } catch (Exception e) {
                if (id != -1) installer.abandonSession(id);
                call.reject("The update could not be installed.", e);
            }
        });
    }

    private PendingIntent resultIntent(int id) {
        // The system fills in the outcome, so this one has to be mutable. It can only reach this app.
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S ? PendingIntent.FLAG_MUTABLE : 0);
        Intent intent = new Intent(RESULT).setPackage(getContext().getPackageName());
        return PendingIntent.getBroadcast(getContext(), id, intent, flags);
    }

    @SuppressWarnings("deprecation")
    private void installResult(Intent intent) {
        int status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            Intent ask = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (ask != null && getActivity() != null) getActivity().startActivity(ask);
            return;
        }
        if (status == PackageInstaller.STATUS_SUCCESS) return;
        // A file Android turned down once will be turned down again.
        if (status != PackageInstaller.STATUS_FAILURE_ABORTED) clearUpdates();
        PluginCall call = installing;
        installing = null;
        if (call != null) {
            call.reject(
                "Android did not install the update.",
                status == PackageInstaller.STATUS_FAILURE_ABORTED ? "CANCELLED" : "REFUSED",
                new Exception(intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE))
            );
        }
    }

    /** Whether Android lets the game run in a pocket for as long as it takes. Asks nobody anything. */
    @PluginMethod
    public void background(PluginCall call) {
        call.resolve(inBackground());
    }

    /**
     * Shows Android's own question, "Let app always run in background?". Where the person has turned background usage
     * off, that question would change nothing, so this opens the app's page in the settings instead.
     */
    @SuppressLint("BatteryLife")
    @PluginMethod
    public void allowBackground(PluginCall call) {
        Uri app = Uri.parse("package:" + getContext().getPackageName());
        Intent page = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app);
        if (restricted()) {
            startActivityForResult(call, page, "backgroundAnswered");
            return;
        }
        try {
            startActivityForResult(call, new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, app), "backgroundAnswered");
        } catch (ActivityNotFoundException e) {
            // Some makers leave the question out.
            startActivityForResult(call, page, "backgroundAnswered");
        }
    }

    @ActivityCallback
    private void backgroundAnswered(PluginCall call, ActivityResult result) {
        if (call != null) call.resolve(inBackground());
    }

    private JSObject inBackground() {
        PowerManager power = ContextCompat.getSystemService(getContext(), PowerManager.class);
        JSObject state = new JSObject();
        state.put("restricted", restricted());
        state.put("allowed", power != null && power.isIgnoringBatteryOptimizations(getContext().getPackageName()));
        state.put("kept", kept());
        return state;
    }

    /** Android then stops the game as soon as it is out of sight, notification or not. */
    private boolean restricted() {
        ActivityManager apps = ContextCompat.getSystemService(getContext(), ActivityManager.class);
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P && apps != null && apps.isBackgroundRestricted();
    }

    /** Whether the location service is what keeps the app going out of sight. Android takes that away once an app is restricted. */
    @SuppressWarnings("deprecation")
    private boolean kept() {
        ActivityManager apps = ContextCompat.getSystemService(getContext(), ActivityManager.class);
        if (apps == null) return true;
        // Only ever lists what this app runs itself.
        for (ActivityManager.RunningServiceInfo service : apps.getRunningServices(Integer.MAX_VALUE)) {
            if (service.foreground) return true;
        }
        return false;
    }

    /** Whether a link to a game opens here, and not in a browser. */
    @PluginMethod
    public void links(PluginCall call) {
        call.resolve(new JSObject().put("open", opensLinks()));
    }

    /** The one place where that can be changed. */
    @PluginMethod
    public void allowLinks(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            links(call);
            return;
        }
        Uri app = Uri.parse("package:" + getContext().getPackageName());
        startActivityForResult(call, new Intent(Settings.ACTION_APP_OPEN_BY_DEFAULT_SETTINGS, app), "linksAnswered");
    }

    @ActivityCallback
    private void linksAnswered(PluginCall call, ActivityResult result) {
        if (call != null) links(call);
    }

    private boolean opensLinks() {
        // Before Android 12, it either does or Android asks each time.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true;
        DomainVerificationManager domains = ContextCompat.getSystemService(getContext(), DomainVerificationManager.class);
        if (domains == null) return true;
        try {
            DomainVerificationUserState state = domains.getDomainVerificationUserState(getContext().getPackageName());
            Integer here = state == null ? null : state.getHostToStateMap().get(Uri.parse(getBridge().getAppUrl()).getHost());
            // Nothing to put right in a build that does not ask for this address.
            return here == null || (state.isLinkHandlingAllowed() && here != DomainVerificationUserState.DOMAIN_STATE_NONE);
        } catch (PackageManager.NameNotFoundException e) {
            return true;
        }
    }

    /** How far up the phone's volume is for a game, from 0 to 1. The alarm does not go by it. */
    @PluginMethod
    public void volume(PluginCall call) {
        AudioManager audio = ContextCompat.getSystemService(getContext(), AudioManager.class);
        float most = audio == null ? 0 : audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
        call.resolve(new JSObject().put("level", most == 0 ? 1 : audio.getStreamVolume(AudioManager.STREAM_MUSIC) / most));
    }

    /** Up to where it can be heard outdoors, and never down. Android shows its own slider with it. */
    @PluginMethod
    public void turnUp(PluginCall call) {
        AudioManager audio = ContextCompat.getSystemService(getContext(), AudioManager.class);
        if (audio != null) {
            int loud = Math.round(audio.getStreamMaxVolume(AudioManager.STREAM_MUSIC) * 0.7f);
            try {
                if (audio.getStreamVolume(AudioManager.STREAM_MUSIC) < loud) {
                    audio.setStreamVolume(AudioManager.STREAM_MUSIC, loud, AudioManager.FLAG_SHOW_UI);
                }
            } catch (SecurityException e) {
                // Do Not Disturb can forbid it. The answer below says that nothing has changed.
            }
        }
        volume(call);
    }

    /**
     * Holds the screen on for a game, and the phone awake behind it if somebody presses the power button anyway. The game
     * then stays on top of the lock screen, so that pressing it again is enough to see it.
     */
    @PluginMethod
    public void awake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        PowerManager power = ContextCompat.getSystemService(getContext(), PowerManager.class);
        if (awake == null && power != null) {
            awake = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "skiddadle:game");
            awake.setReferenceCounted(false);
        }
        // No game is longer than this. A phone that was forgotten should not run down for nothing.
        if (awake != null && on) awake.acquire(4 * 3600_000L);
        else if (awake != null && awake.isHeld()) awake.release();
        getBridge().executeOnMainThread(() -> {
            if (on) getActivity().getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getActivity().getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) getActivity().setShowWhenLocked(on);
            call.resolve();
        });
    }

    /** One round of the alarm: lights up the screen and sounds a siren, as loud as the alarm clock and just as deaf to silent mode. */
    @SuppressWarnings("deprecation")
    @PluginMethod
    public void alarm(PluginCall call) {
        PowerManager power = ContextCompat.getSystemService(getContext(), PowerManager.class);
        if (power != null && !power.isInteractive()) {
            // Nothing newer can light up the screen for an app that is behind the lock screen.
            power.newWakeLock(PowerManager.SCREEN_BRIGHT_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP, "skiddadle:alarm").acquire(5000);
        }
        if (Boolean.TRUE.equals(call.getBoolean("sound", true))) work.execute(this::sound);
        call.resolve();
    }

    private void sound() {
        try {
            if (siren == null) siren = makeSiren();
            siren.stop();
            siren.reloadStaticData();
            siren.play();
        } catch (IllegalStateException | IllegalArgumentException | UnsupportedOperationException e) {
            // The buzz and the message still say it.
            siren = null;
        }
    }

    /** Three rising wails, the same as on the website. */
    private static AudioTrack makeSiren() {
        final int rate = 22_050;
        short[] wave = new short[(int) (rate * 1.2)];
        double phase = 0;
        for (int i = 0; i < wave.length; i++) {
            double t = i / (double) rate;
            double into = t % 0.4 / 0.4;
            phase += (740 * Math.pow(2, into)) / rate;
            // A square wave is the loudest there is. Its ends are rounded off so that it does not click.
            double edge = Math.min(1, Math.min(into, 1 - into) * 25);
            wave[i] = (short) ((phase % 1 < 0.5 ? 1 : -1) * 28_000 * edge);
        }
        AudioTrack track = new AudioTrack.Builder()
            .setAudioAttributes(
                new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()
            )
            .setAudioFormat(
                new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(rate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build()
            )
            .setTransferMode(AudioTrack.MODE_STATIC)
            .setBufferSizeInBytes(wave.length * 2)
            .build();
        track.write(wave, 0, wave.length);
        return track;
    }

    /** Milliseconds on, off, on, and so on. Works from a pocket, which a web page's own buzz does not. */
    @PluginMethod
    public void buzz(PluginCall call) {
        JSArray pattern = call.getArray("pattern", new JSArray());
        long[] timings = new long[pattern.length() + 1];
        for (int i = 0; i < pattern.length(); i++) timings[i + 1] = Math.max(0, Math.min(1000, pattern.optLong(i)));
        Vibrator vibrator = ContextCompat.getSystemService(getContext(), Vibrator.class);
        if (vibrator != null && timings.length > 1) {
            AudioAttributes use = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build();
            // How hard it pushes, where a phone can do that by halves.
            int push = (int) Math.max(1, Math.min(255, 255 * call.getDouble("strength", 1.0)));
            int[] pushes = new int[timings.length];
            for (int i = 1; i < pushes.length; i += 2) pushes[i] = push;
            boolean halves = push < 255 && vibrator.hasAmplitudeControl();
            vibrator.vibrate(halves ? VibrationEffect.createWaveform(timings, pushes, -1) : VibrationEffect.createWaveform(timings, -1), use);
        }
        call.resolve();
    }

    /** Lets the person pick an app to send a picture or a video with. A web page inside an app has no way to do that. */
    @PluginMethod
    public void share(PluginCall call) {
        String name = call.getString("name", "");
        String type = call.getString("type", "");
        String data = call.getString("data", "");
        if (!name.matches("[a-z]+\\.(png|mp4|webm)") || !type.matches("(image|video)/[a-z0-9]+")) {
            call.reject("That is not something to share.");
            return;
        }
        work.execute(() -> {
            try {
                File folder = new File(getContext().getCacheDir(), "shared");
                if (!folder.isDirectory() && !folder.mkdirs()) throw new IOException("There is no room for it.");
                File file = new File(folder, name);
                try (OutputStream out = new FileOutputStream(file)) {
                    out.write(Base64.decode(data, Base64.DEFAULT));
                }
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", file);
                Intent send = new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, uri);
                // Lets the app they pick read it, and Android show it above the list.
                send.setClipData(ClipData.newRawUri("", uri));
                send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                getActivity().startActivity(Intent.createChooser(send, null));
                call.resolve();
            } catch (IOException | IllegalArgumentException | ActivityNotFoundException e) {
                call.reject("Could not share it.", e);
            }
        });
    }

    /** Reads a line out loud. `now` cuts off the one before, and no text means stop. */
    @PluginMethod
    public void speak(PluginCall call) {
        String text = call.getString("text", "");
        boolean now = Boolean.TRUE.equals(call.getBoolean("now", false));
        getBridge().executeOnMainThread(() -> {
            if (voice != null && voiceReady) say(text, now);
            else waiting = text;
            // Starting the voice takes a moment, so it waits until it is first needed.
            if (voice == null && !text.isEmpty()) voice = new TextToSpeech(getContext(), this::voiceStarted);
            call.resolve();
        });
    }

    private void voiceStarted(int status) {
        getBridge().executeOnMainThread(() -> {
            if (status != TextToSpeech.SUCCESS || voice == null) return;
            voice.setLanguage(Locale.getDefault().getLanguage().equals("en") ? Locale.getDefault() : Locale.UK);
            voice.setAudioAttributes(
                new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                    .build()
            );
            voice.setOnUtteranceProgressListener(
                new UtteranceProgressListener() {
                    @Override
                    public void onStart(String line) {
                        begun.set(Integer.parseInt(line));
                    }

                    @Override
                    public void onDone(String line) {}

                    @Override
                    public void onError(String line) {
                        begun.set(Integer.parseInt(line));
                    }
                }
            );
            voiceReady = true;
            if (waiting != null) say(waiting, true);
            waiting = null;
        });
    }

    private void say(String text, boolean now) {
        if (text.isEmpty()) {
            voice.stop();
            begun.set(asked);
            return;
        }
        // With a line already waiting, this one would be old news by the time it was read.
        if (!now && asked > begun.get()) return;
        asked++;
        voice.speak(text, now ? TextToSpeech.QUEUE_FLUSH : TextToSpeech.QUEUE_ADD, null, String.valueOf(asked));
    }

    private boolean allowed() {
        return getContext().getPackageManager().canRequestPackageInstalls();
    }

    private int ownVersion() throws PackageManager.NameNotFoundException {
        return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0).versionCode;
    }

    /** Written by scripts/sync.mjs. Changes only when the app itself does, not with every new website. */
    private String shellId() {
        try (InputStream in = getContext().getAssets().open("public/shell.txt")) {
            byte[] text = new byte[64];
            int n = in.read(text);
            return n < 1 ? "" : new String(text, 0, n, StandardCharsets.UTF_8).trim();
        } catch (IOException e) {
            return "";
        }
    }

    private File update(int version) {
        return new File(getContext().getCacheDir(), "update-" + version + ".apk");
    }

    private void clearUpdates() {
        File[] old = getContext().getCacheDir().listFiles((dir, name) -> name.startsWith("update-"));
        if (old != null) for (File f : old) f.delete();
    }

    private void fetch(String address, File file) throws IOException {
        HttpURLConnection http = (HttpURLConnection) new URL(address).openConnection();
        http.setConnectTimeout(15_000);
        http.setReadTimeout(30_000);
        File part = new File(file.getPath() + ".part");
        try {
            if (http.getResponseCode() != 200) throw new IOException("The server answered " + http.getResponseCode());
            long size = http.getContentLengthLong();
            try (InputStream in = http.getInputStream(); OutputStream out = new FileOutputStream(part)) {
                long got = copy(in, out, "progress", size);
                if (size > 0 && got != size) throw new IOException("Got " + got + " of " + size + " bytes");
            }
            if (!part.renameTo(file)) throw new IOException("Could not keep the file");
        } finally {
            http.disconnect();
            part.delete();
        }
    }

    private long copy(InputStream in, OutputStream out, String event, long size) throws IOException {
        byte[] some = new byte[64 * 1024];
        long done = 0;
        int told = -1;
        for (int n; (n = in.read(some)) != -1; ) {
            out.write(some, 0, n);
            done += n;
            int percent = size > 0 ? (int) ((done * 100) / size) : 0;
            if (event != null && percent != told) {
                told = percent;
                notifyListeners(event, new JSObject().put("percent", percent));
            }
        }
        return done;
    }
}
