package app.skiddadle;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.nfc.FormatException;
import android.nfc.NdefMessage;
import android.nfc.NdefRecord;
import android.nfc.NfcAdapter;
import android.nfc.Tag;
import android.nfc.tech.Ndef;
import android.nfc.tech.NdefFormatable;
import android.os.Bundle;
import androidx.annotation.Nullable;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.IOException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Tags that runners wear. During a game the app reads them itself, because otherwise Android would open their link
 * from the start each time. It also puts the link on a new one. The website decides what to do with a tag. See nfc.ts.
 */
@CapacitorPlugin(name = "Nfc")
public class NfcPlugin extends Plugin {

    private static final int ANY = NfcAdapter.FLAG_READER_NFC_A | NfcAdapter.FLAG_READER_NFC_B | NfcAdapter.FLAG_READER_NFC_F | NfcAdapter.FLAG_READER_NFC_V;

    private final ExecutorService work = Executors.newSingleThreadExecutor();
    @Nullable
    private NfcAdapter adapter;
    private volatile Tag last;

    /** Opened again from the recent apps, or after a stop, Android hands over the link from the first time. A touch counts once. */
    static void forget(Activity activity, @Nullable Bundle saved) {
        Intent intent = activity.getIntent();
        Uri link = intent.getData();
        boolean again = saved != null || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
        if (again && link != null && link.getPath() != null && link.getPath().startsWith("/t/")) activity.setIntent(new Intent(Intent.ACTION_MAIN));
    }

    @Override
    public void load() {
        adapter = NfcAdapter.getDefaultAdapter(getContext());
    }

    @Override
    protected void handleOnDestroy() {
        work.shutdownNow();
    }

    /** Before Android 16, a tag that opens the app comes in this way. Later ones come as a link. */
    @Override
    protected void handleOnNewIntent(Intent intent) {
        super.handleOnNewIntent(intent);
        Uri link = intent.getData();
        if (!NfcAdapter.ACTION_NDEF_DISCOVERED.equals(intent.getAction()) || link == null) return;
        notifyListeners("tag", new JSObject().put("id", "").put("link", link.toString()).put("blank", false), true);
    }

    @PluginMethod
    public void about(PluginCall call) {
        call.resolve(new JSObject().put("has", adapter != null).put("on", adapter != null && adapter.isEnabled()));
    }

    /** Android turns it off by itself while the app is not in front, and on again after. */
    @PluginMethod
    public void listen(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getBridge().executeOnMainThread(() -> {
            if (adapter != null && !getActivity().isDestroyed()) {
                if (on) adapter.enableReaderMode(getActivity(), this::found, ANY, null);
                else adapter.disableReaderMode(getActivity());
            }
            call.resolve();
        });
    }

    private void found(Tag tag) {
        last = tag;
        Ndef ndef = Ndef.get(tag);
        NdefMessage message = ndef == null ? null : ndef.getCachedNdefMessage();
        NdefRecord first = message == null ? null : message.getRecords()[0];
        Uri link = first == null ? null : first.toUri();
        // One that was never made ready for links may still hold something else, such as a bus ticket.
        boolean blank = ndef != null && (first == null || (message.getRecords().length == 1 && first.getTnf() == NdefRecord.TNF_EMPTY));
        JSObject seen = new JSObject().put("id", id(tag)).put("blank", blank);
        seen.put("link", link == null ? JSObject.NULL : link.toString());
        notifyListeners("tag", seen);
    }

    /** Puts a link on the tag that was found last, if that is the one meant, in place of anything else on it. */
    @PluginMethod
    public void write(PluginCall call) {
        Tag tag = last;
        String link = call.getString("link", "");
        if (tag == null || !id(tag).equals(call.getString("id")) || !link.startsWith("https://")) {
            call.reject("Needs a tag that is there, and a link.");
            return;
        }
        work.execute(() -> call.resolve(new JSObject().put("how", write(tag, new NdefMessage(NdefRecord.createUri(link))))));
    }

    private static String write(Tag tag, NdefMessage message) {
        Ndef ndef = Ndef.get(tag);
        NdefFormatable fresh = NdefFormatable.get(tag);
        try {
            if (ndef != null) {
                if (!ndef.isWritable()) return "locked";
                if (ndef.getMaxSize() < message.getByteArrayLength()) return "small";
                ndef.connect();
                ndef.writeNdefMessage(message);
            } else if (fresh != null) {
                fresh.connect();
                fresh.format(message);
            } else {
                return "locked";
            }
            return "done";
        } catch (FormatException e) {
            return "locked";
        } catch (IOException | SecurityException | IllegalStateException e) {
            // Taken away, or another one has come since.
            return "gone";
        } finally {
            try {
                if (ndef != null) ndef.close();
                else if (fresh != null) fresh.close();
            } catch (IOException | SecurityException e) {
                // It has gone, which is just as well.
            }
        }
    }

    private static String id(Tag tag) {
        StringBuilder hex = new StringBuilder();
        for (byte b : tag.getId()) hex.append(String.format("%02x", b));
        return hex.toString();
    }
}
