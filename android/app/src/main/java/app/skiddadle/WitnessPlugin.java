package app.skiddadle;

import android.Manifest;
import android.annotation.SuppressLint;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothManager;
import android.bluetooth.le.AdvertiseCallback;
import android.bluetooth.le.AdvertiseData;
import android.bluetooth.le.AdvertiseSettings;
import android.bluetooth.le.BluetoothLeAdvertiser;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanFilter;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelUuid;
import android.os.SystemClock;
import android.util.Log;
import androidx.annotation.Nullable;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.ArrayDeque;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.UUID;

/**
 * Bluetooth, for knowing who was next to whom when someone is caught. A hunter's phone sends out one number and
 * nothing else, and a runner's phone listens for it. Phones never connect. The website decides who does what,
 * and when. See witness.ts.
 */
@CapacitorPlugin(
    name = "Witness",
    // By their full names, because older versions of Android do not know them.
    permissions = @Permission(alias = WitnessPlugin.NEARBY, strings = { "android.permission.BLUETOOTH_SCAN", "android.permission.BLUETOOTH_ADVERTISE" })
)
@SuppressLint("MissingPermission") // Nothing is used before allowed() says yes.
public class WitnessPlugin extends Plugin {

    static final String NEARBY = "nearby";
    private static final String TAG = "Witness";
    private static final String YES = "yes";

    /** All the numbers in a round are the same up to the last 8 digits, so one filter finds them all. */
    private static final int SAME = 28;
    private static final ParcelUuid MASK = ParcelUuid.fromString("ffffffff-ffff-ffff-ffff-ffff00000000");
    /** An app that starts listening more than 5 times in half a minute hears nothing, and is not always told. */
    private static final int STARTS = 4;
    private static final long WITHIN = 31_000;
    /** After 10 minutes Android listens less often, so start afresh before that. */
    private static final long RENEW = 9 * 60_000;
    private static final long RETRY = 15_000;
    private static final long TELL_EVERY = 1000;

    private final Handler main = new Handler(Looper.getMainLooper());
    @Nullable
    private BluetoothAdapter bluetooth;
    private boolean capable;

    /** What the website asked for. */
    @Nullable
    private String beacon;
    private Set<String> listen = new HashSet<>();
    private boolean hard;

    /** What the phone is doing about it. */
    @Nullable
    private AdvertiseCallback sender;
    @Nullable
    private String sending;
    private boolean sendFailed;
    @Nullable
    private String listeningFor;
    private boolean listeningHard;
    private long listeningSince;
    private boolean listenFailed;
    private final ArrayDeque<Long> starts = new ArrayDeque<>();

    /** The strongest of each since the website was last told. */
    private final Map<String, Integer> heard = new HashMap<>();
    private long toldAt;

    private final Runnable workAgain = this::work;
    private final Runnable tellAgain = this::tellHeard;
    private final Runnable listensAfterAll = () -> {
        if (listeningFor == null || !listenFailed) return;
        listenFailed = false;
        tellState();
    };

    /** Bluetooth or location was switched on or off. Android drops everything when Bluetooth goes off. */
    private final BroadcastReceiver switches = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            sendFailed = false;
            listenFailed = false;
            work();
            tellState();
        }
    };

    @Override
    public void load() {
        BluetoothManager manager = ContextCompat.getSystemService(getContext(), BluetoothManager.class);
        bluetooth = manager == null ? null : manager.getAdapter();
        capable = bluetooth != null && getContext().getPackageManager().hasSystemFeature(PackageManager.FEATURE_BLUETOOTH_LE);
        IntentFilter both = new IntentFilter(BluetoothAdapter.ACTION_STATE_CHANGED);
        both.addAction(LocationManager.MODE_CHANGED_ACTION);
        ContextCompat.registerReceiver(getContext(), switches, both, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @Override
    protected void handleOnDestroy() {
        getContext().unregisterReceiver(switches);
        beacon = null;
        listen = new HashSet<>();
        work();
        main.removeCallbacksAndMessages(null);
    }

    // ---- what the website can ask ----------------------------------------------------------

    @PluginMethod
    public void state(PluginCall call) {
        main.post(() -> call.resolve(state()));
    }

    /** Android asks from version 12 on. Before that, pressing the button in the app is the only yes there is. */
    @PluginMethod
    public void allow(PluginCall call) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) {
            kept().edit().putBoolean(YES, true).apply();
        } else if (allowed().equals("ask")) {
            requestPermissionForAlias(NEARBY, call, "answered");
            return;
        }
        answered(call);
    }

    @PermissionCallback
    private void answered(PluginCall call) {
        main.post(() -> {
            work();
            call.resolve(state());
        });
    }

    @PluginMethod
    public void be(PluginCall call) {
        String nextBeacon;
        Set<String> nextListen = new HashSet<>();
        try {
            String asked = call.getString("beacon");
            nextBeacon = asked == null ? null : UUID.fromString(asked).toString();
            List<Object> list = call.getArray("listen", new JSArray()).toList();
            for (Object one : list) nextListen.add(UUID.fromString(String.valueOf(one)).toString());
        } catch (Exception e) {
            call.reject("Those are not numbers to send or listen for.", e);
            return;
        }
        boolean nextHard = Boolean.TRUE.equals(call.getBoolean("hard", false));
        main.post(() -> {
            beacon = nextBeacon;
            listen = nextListen;
            hard = nextHard;
            heard.keySet().retainAll(listen);
            work();
            call.resolve();
        });
    }

    private JSObject state() {
        boolean on = isOn();
        JSObject state = new JSObject();
        state.put("allowed", allowed());
        state.put("on", on);
        // Some phones can only listen. Android cannot say which while Bluetooth is off.
        state.put("sends", capable && !sendFailed && (!on || bluetooth.isMultipleAdvertisementSupported()));
        state.put("listens", capable && !listenFailed && located());
        return state;
    }

    private String allowed() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return kept().getBoolean(YES, false) ? "yes" : "ask";
        PermissionState nearby = getPermissionState(NEARBY);
        return nearby == PermissionState.GRANTED ? "yes" : nearby == PermissionState.DENIED ? "no" : "ask";
    }

    private SharedPreferences kept() {
        return getContext().getSharedPreferences("witness", Context.MODE_PRIVATE);
    }

    private boolean isOn() {
        return bluetooth != null && bluetooth.isEnabled();
    }

    /** What is heard could say where the phone is, so without exact location Android keeps it to itself. */
    private boolean located() {
        LocationManager manager = ContextCompat.getSystemService(getContext(), LocationManager.class);
        return manager != null
            && LocationManagerCompat.isLocationEnabled(manager)
            && ContextCompat.checkSelfPermission(getContext(), Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED;
    }

    private void tellState() {
        notifyListeners("state", state());
    }

    // ---- the radio ------------------------------------------------------------------------------

    /** Brings the radio in line with what was asked for. Harmless to call at any time. */
    private void work() {
        main.removeCallbacks(workAgain);
        boolean on = isOn();
        if (!on) {
            sender = null;
            sending = null;
            listeningFor = null;
        }
        boolean ready = on && capable && allowed().equals("yes");
        try {
            send(ready ? beacon : null);
        } catch (RuntimeException e) {
            // Bluetooth can go off, or the permission can be taken back, at any moment.
            Log.w(TAG, "Could not send", e);
            sender = null;
            sending = null;
            notSending(true);
        }
        try {
            listen(ready && !listen.isEmpty() ? listen.iterator().next() : null);
        } catch (RuntimeException e) {
            Log.w(TAG, "Could not listen", e);
            notListening();
        }
    }

    private void send(@Nullable String next) {
        if (Objects.equals(next, sending)) return;
        BluetoothLeAdvertiser advertiser = bluetooth == null ? null : bluetooth.getBluetoothLeAdvertiser();
        if (sender != null && advertiser != null) advertiser.stopAdvertising(sender);
        sender = null;
        sending = null;
        if (next == null) return;
        if (advertiser == null) {
            notSending(false);
            return;
        }
        // As often and as strong as it goes: this costs little, and it is heard sooner and through more.
        AdvertiseSettings settings = new AdvertiseSettings.Builder()
            .setAdvertiseMode(AdvertiseSettings.ADVERTISE_MODE_LOW_LATENCY)
            .setTxPowerLevel(AdvertiseSettings.ADVERTISE_TX_POWER_HIGH)
            .setConnectable(false)
            .build();
        AdvertiseData data = new AdvertiseData.Builder().setIncludeDeviceName(false).addServiceUuid(ParcelUuid.fromString(next)).build();
        sending = next;
        sender = new AdvertiseCallback() {
            @Override
            public void onStartSuccess(AdvertiseSettings inEffect) {
                if (sender != this || !sendFailed) return;
                sendFailed = false;
                tellState();
            }

            @Override
            public void onStartFailure(int error) {
                if (sender != this || error == ADVERTISE_FAILED_ALREADY_STARTED) return;
                Log.w(TAG, "Not sending: " + error);
                sender = null;
                sending = null;
                notSending(error != ADVERTISE_FAILED_FEATURE_UNSUPPORTED);
            }
        };
        advertiser.startAdvertising(settings, data, sender);
    }

    private void notSending(boolean retry) {
        if (retry) main.postDelayed(workAgain, RETRY);
        if (sendFailed) return;
        sendFailed = true;
        tellState();
    }

    private void listen(@Nullable String one) {
        String round = one == null ? null : one.substring(0, SAME);
        BluetoothLeScanner scanner = bluetooth == null ? null : bluetooth.getBluetoothLeScanner();
        if (round == null || scanner == null) {
            if (listeningFor != null && scanner != null) scanner.stopScan(ears);
            listeningFor = null;
            return;
        }
        long now = SystemClock.elapsedRealtime();
        long old = now - listeningSince;
        if (round.equals(listeningFor) && hard == listeningHard && old < RENEW) {
            main.postDelayed(workAgain, RENEW - old);
            return;
        }
        while (!starts.isEmpty() && now - starts.getFirst() >= WITHIN) starts.removeFirst();
        if (starts.size() >= STARTS) {
            // Until then it goes on listening as it was.
            main.postDelayed(workAgain, starts.getFirst() + WITHIN - now);
            return;
        }
        if (listeningFor != null) scanner.stopScan(ears);
        // Without a filter, Android stops listening when the screen goes off.
        ScanFilter filter = new ScanFilter.Builder().setServiceUuid(ParcelUuid.fromString(one), MASK).build();
        ScanSettings settings = new ScanSettings.Builder()
            .setScanMode(hard ? ScanSettings.SCAN_MODE_LOW_LATENCY : ScanSettings.SCAN_MODE_BALANCED)
            .build();
        starts.addLast(now);
        scanner.startScan(Collections.singletonList(filter), settings, ears);
        listeningFor = round;
        listeningHard = hard;
        listeningSince = now;
        main.postDelayed(workAgain, RENEW);
        // It only ever says when it fails.
        if (listenFailed) main.postDelayed(listensAfterAll, 2000);
    }

    private void notListening() {
        listeningFor = null;
        main.removeCallbacks(listensAfterAll);
        main.postDelayed(workAgain, RETRY);
        if (listenFailed) return;
        listenFailed = true;
        tellState();
    }

    private final ScanCallback ears = new ScanCallback() {
        @Override
        public void onScanResult(int type, ScanResult result) {
            List<ParcelUuid> numbers = result.getScanRecord() == null ? null : result.getScanRecord().getServiceUuids();
            // Android gives 127 when it does not know how strong it was.
            if (numbers == null || result.getRssi() >= 20) return;
            for (ParcelUuid number : numbers) {
                String name = number.toString();
                if (listen.contains(name)) heard.merge(name, result.getRssi(), Math::max);
            }
            tellHeard();
        }

        @Override
        public void onScanFailed(int error) {
            if (error == SCAN_FAILED_ALREADY_STARTED) return;
            Log.w(TAG, "Not listening: " + error);
            notListening();
        }
    };

    /** At once if it has been quiet, and otherwise once a second. */
    private void tellHeard() {
        main.removeCallbacks(tellAgain);
        if (heard.isEmpty()) return;
        long now = SystemClock.elapsedRealtime();
        if (now - toldAt < TELL_EVERY) {
            main.postDelayed(tellAgain, toldAt + TELL_EVERY - now);
            return;
        }
        toldAt = now;
        JSArray list = new JSArray();
        for (Map.Entry<String, Integer> one : heard.entrySet()) list.put(new JSArray().put(one.getKey()).put(one.getValue()));
        heard.clear();
        notifyListeners("heard", new JSObject().put("heard", list));
    }
}
