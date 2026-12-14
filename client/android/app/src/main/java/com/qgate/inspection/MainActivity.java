package com.qgate.inspection;

import android.Manifest;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;

import org.json.JSONObject;

import java.nio.charset.StandardCharsets;

public class MainActivity extends BridgeActivity {
    private static final String TAG = "QGateHoneywell";
    private static final int REQ_CAMERA_PERMISSION = 1001;

    // Official Honeywell DataCollectionService (AIDC Intent API) constants
    private static final String HONEYWELL_DCS_PACKAGE = "com.intermec.datacollectionservice";
    private static final String ACTION_BARCODE_DATA = "com.qgate.HONEYWELL_BARCODE_DATA";
    private static final String ACTION_CLAIM_SCANNER = "com.honeywell.aidc.action.ACTION_CLAIM_SCANNER";
    private static final String ACTION_RELEASE_SCANNER = "com.honeywell.aidc.action.ACTION_RELEASE_SCANNER";
    private static final String ACTION_CONTROL_SCANNER = "com.honeywell.aidc.action.ACTION_CONTROL_SCANNER";
    private static final String EXTRA_SCANNER = "com.honeywell.aidc.extra.EXTRA_SCANNER";
    private static final String EXTRA_PROFILE = "com.honeywell.aidc.extra.EXTRA_PROFILE";
    private static final String EXTRA_PROPERTIES = "com.honeywell.aidc.extra.EXTRA_PROPERTIES";
    private static final String EXTRA_SCAN = "com.honeywell.aidc.extra.EXTRA_SCAN";
    private static final String EXTRA_AIM = "com.honeywell.aidc.extra.EXTRA_AIM";
    private static final String EXTRA_LIGHT = "com.honeywell.aidc.extra.EXTRA_LIGHT";
    private static final String EXTRA_DECODE = "com.honeywell.aidc.extra.EXTRA_DECODE";

    private static final String[] SCAN_INTENT_ACTIONS = new String[] {
        ACTION_BARCODE_DATA,
        "com.honeywell.intent.action.SCAN_RESULT",
        "com.honeywell.scan.BROADCAST",
        "com.honeywell.intent.action.BARCODE",
        "com.honeywell.decode.intent.action.EDIT_DATA",
        "android.intent.ACTION_DECODE_DATA",
        "com.symbol.datawedge.api.RESULT_ACTION",
        "com.qgate.SCAN_DATA"
    };

    private static final String[] SCAN_EXTRA_KEYS = new String[] {
        "data",
        "decode_rslt",
        "dataBytes",
        "com.honeywell.data",
        "barcode_string",
        "SCAN_BARCODE1",
        "com.symbol.datawedge.data_string",
        "decode_data",
        "barcode",
        "value"
    };

    private BroadcastReceiver hardwareScanReceiver;
    private BroadcastReceiver hardwareScanDefaultCatReceiver;
    private boolean receiverRegistered = false;
    private boolean hasHoneywellDcs = false;
    private boolean softScanActive = false;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Runnable autoStopScanRunnable = () -> {
        if (softScanActive) {
            Log.i(TAG, "Auto-stopping software laser trigger after timeout");
            triggerHoneywellScan(false);
        }
    };

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Keep Android status bar completely separate from top Navbar (zero overlap)
        Window window = getWindow();
        if (window != null) {
            WindowCompat.setDecorFitsSystemWindows(window, true);
            window.setStatusBarColor(Color.parseColor("#0b1120"));
            WindowInsetsControllerCompat insetsController =
                WindowCompat.getInsetsController(window, window.getDecorView());
            if (insetsController != null) {
                insetsController.setAppearanceLightStatusBars(false);
            }
        }

        // Detect if Honeywell DataCollectionService is installed on this PDT (e.g. EDA52)
        hasHoneywellDcs = isPackageInstalled(HONEYWELL_DCS_PACKAGE);
        Log.i(TAG, "Device=" + Build.MODEL + " HoneywellDCS=" + hasHoneywellDcs);

        // Expose JS bridge so Web UI can detect Honeywell hardware & trigger top 2D laser via button
        if (bridge != null && bridge.getWebView() != null) {
            WebView webView = bridge.getWebView();
            webView.addJavascriptInterface(new HoneywellJsBridge(), "QGateHoneywell");
            webView.getSettings().setSaveFormData(true);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                webView.setImportantForAutofill(View.IMPORTANT_FOR_AUTOFILL_YES);
            }
        }

        // Proactively request Android runtime CAMERA permission for WebView camera scanning
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
            != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(
                this,
                new String[] { Manifest.permission.CAMERA },
                REQ_CAMERA_PERMISSION
            );
        }

        hardwareScanReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                handleHardwareScanIntent(intent);
            }
        };
        hardwareScanDefaultCatReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                handleHardwareScanIntent(intent);
            }
        };
    }

    private void handleHardwareScanIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        String scanned = extractBarcodeFromIntent(intent);
        Log.i(TAG, "Broadcast received action=" + action + " len=" + (scanned == null ? 0 : scanned.length()));
        if (scanned == null || scanned.isEmpty()) {
            Bundle extras = intent.getExtras();
            if (extras != null) {
                Log.w(TAG, "Scan intent missing known key; keys=" + extras.keySet());
            }
            return;
        }
        if (softScanActive) {
            triggerHoneywellScan(false);
        }
        emitHardwareScanToWebView(scanned, "honeywell-intent");
    }

    @Override
    public void onResume() {
        super.onResume();
        if (!receiverRegistered && hardwareScanReceiver != null) {
            IntentFilter implicitFilter = new IntentFilter();
            IntentFilter defaultCatFilter = new IntentFilter();
            defaultCatFilter.addCategory(Intent.CATEGORY_DEFAULT);
            for (String action : SCAN_INTENT_ACTIONS) {
                implicitFilter.addAction(action);
                defaultCatFilter.addAction(action);
            }
            ContextCompat.registerReceiver(
                this,
                hardwareScanReceiver,
                implicitFilter,
                ContextCompat.RECEIVER_EXPORTED
            );
            ContextCompat.registerReceiver(
                this,
                hardwareScanDefaultCatReceiver,
                defaultCatFilter,
                ContextCompat.RECEIVER_EXPORTED
            );
            receiverRegistered = true;
        }
        if (hasHoneywellDcs) {
            claimHoneywellScanner();
        }
    }

    @Override
    public void onPause() {
        mainHandler.removeCallbacks(autoStopScanRunnable);
        if (softScanActive) {
            triggerHoneywellScan(false);
        }
        if (hasHoneywellDcs) {
            releaseHoneywellScanner();
        }
        if (receiverRegistered) {
            for (BroadcastReceiver r : new BroadcastReceiver[] { hardwareScanReceiver, hardwareScanDefaultCatReceiver }) {
                if (r == null) continue;
                try {
                    unregisterReceiver(r);
                } catch (IllegalArgumentException ignored) {
                    // Already unregistered
                }
            }
            receiverRegistered = false;
        }
        super.onPause();
    }

    @Override
    public boolean dispatchKeyEvent(KeyEvent event) {
        // Fallback for non-Honeywell or Wedge-mode Android scanners injecting via ACTION_MULTIPLE
        if (event != null && event.getAction() == KeyEvent.ACTION_MULTIPLE) {
            String chars = event.getCharacters();
            if (chars != null) {
                String trimmed = chars.trim();
                if (trimmed.length() >= 2) {
                    emitHardwareScanToWebView(trimmed, "android-wedge");
                }
            }
        }
        return super.dispatchKeyEvent(event);
    }

    private boolean isPackageInstalled(String pkg) {
        try {
            getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    private void claimHoneywellScanner() {
        try {
            Bundle properties = new Bundle();
            properties.putBoolean("DPR_DATA_INTENT", true);
            properties.putString("DPR_DATA_INTENT_ACTION", ACTION_BARCODE_DATA);
            // Leave category/package/class empty so DCS omits ComponentName (avoiding NPE / blocking dynamic receivers)
            properties.putString("DPR_DATA_INTENT_CATEGORY", "");
            properties.putString("DPR_DATA_INTENT_PACKAGE_NAME", "");
            properties.putString("DPR_DATA_INTENT_CLASS_NAME", "");
            properties.putBoolean("TRIG_ENABLE", true);
            properties.putString("TRIG_CONTROL_MODE", "autoControl");
            properties.putBoolean("DEC_CODE128_ENABLED", true);
            properties.putBoolean("DEC_CODE39_ENABLED", true);
            properties.putBoolean("DEC_CODE93_ENABLED", true);
            properties.putBoolean("DEC_QR_ENABLED", true);
            properties.putBoolean("DEC_DATAMATRIX_ENABLED", true);
            properties.putBoolean("DEC_EAN13_ENABLED", true);
            properties.putBoolean("DEC_EAN8_ENABLED", true);
            properties.putBoolean("DEC_UPCA_ENABLE", true);
            properties.putBoolean("DEC_I25_ENABLED", true);
            properties.putBoolean("DEC_PDF417_ENABLED", true);
            properties.putBoolean("NTF_GOOD_READ_ENABLED", true);
            properties.putBoolean("NTF_VIBRATE_ENABLED", true);

            Intent claim = new Intent(ACTION_CLAIM_SCANNER);
            claim.setPackage(HONEYWELL_DCS_PACKAGE);
            claim.putExtra(EXTRA_SCANNER, "dcs.scanner.imager");
            claim.putExtra(EXTRA_PROFILE, "DEFAULT");
            claim.putExtra(EXTRA_PROPERTIES, properties);
            sendBroadcast(claim);
            Log.i(TAG, "Sent ACTION_CLAIM_SCANNER to " + HONEYWELL_DCS_PACKAGE);
        } catch (Exception e) {
            Log.e(TAG, "Failed to claim Honeywell scanner", e);
        }
    }

    private void releaseHoneywellScanner() {
        try {
            Intent release = new Intent(ACTION_RELEASE_SCANNER);
            release.setPackage(HONEYWELL_DCS_PACKAGE);
            sendBroadcast(release);
            Log.i(TAG, "Sent ACTION_RELEASE_SCANNER");
        } catch (Exception e) {
            Log.e(TAG, "Failed to release Honeywell scanner", e);
        }
    }

    private void triggerHoneywellScan(boolean start) {
        if (!hasHoneywellDcs) return;
        mainHandler.removeCallbacks(autoStopScanRunnable);
        softScanActive = start;
        try {
            Intent ctrl = new Intent(ACTION_CONTROL_SCANNER);
            ctrl.setPackage(HONEYWELL_DCS_PACKAGE);
            ctrl.putExtra(EXTRA_SCAN, start);
            ctrl.putExtra(EXTRA_AIM, start);
            ctrl.putExtra(EXTRA_LIGHT, start);
            ctrl.putExtra(EXTRA_DECODE, start);
            sendBroadcast(ctrl);
            Log.i(TAG, "Sent ACTION_CONTROL_SCANNER start=" + start);
            if (start) {
                // Auto-turn-off laser after 5s if nothing is decoded so LED never stays stuck on
                mainHandler.postDelayed(autoStopScanRunnable, 5000);
            }
        } catch (Exception e) {
            softScanActive = false;
            Log.e(TAG, "Failed to trigger Honeywell scanner", e);
        }
    }

    private String extractBarcodeFromIntent(Intent intent) {
        Bundle extras = intent.getExtras();
        if (extras == null) return null;
        for (String key : SCAN_EXTRA_KEYS) {
            Object raw = extras.get(key);
            if (raw instanceof String) {
                String value = ((String) raw).trim();
                if (!value.isEmpty()) return value;
            } else if (raw instanceof byte[]) {
                String value = new String((byte[]) raw, StandardCharsets.UTF_8).trim();
                if (!value.isEmpty()) return value;
            }
        }
        return null;
    }

    private void emitHardwareScanToWebView(final String code, final String source) {
        if (code == null || code.trim().isEmpty()) return;
        final String clean = code.trim();
        runOnUiThread(() -> {
            if (bridge == null) return;
            WebView webView = bridge.getWebView();
            if (webView == null) return;
            String quoted = JSONObject.quote(clean);
            String quotedSrc = JSONObject.quote(source);
            // Dispatch cancelable event; if no page handler consumes it and a text input is focused, populate it cleanly
            String js =
                "(function(){"
                + "var code=" + quoted + ";"
                + "var ev=new CustomEvent('qgate:hardware-scan',{cancelable:true,detail:{code:code,source:" + quotedSrc + "}});"
                + "var notHandled=window.dispatchEvent(ev);"
                + "if(notHandled){"
                + "  var el=document.activeElement;"
                + "  if(el && (el.tagName==='INPUT'||el.tagName==='TEXTAREA') && !el.disabled && !el.readOnly){"
                + "    var proto=el.tagName==='TEXTAREA'?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;"
                + "    var desc=Object.getOwnPropertyDescriptor(proto,'value');"
                + "    if(desc && desc.set){desc.set.call(el,code);}else{el.value=code;}"
                + "    el.dispatchEvent(new Event('input',{bubbles:true}));"
                + "    el.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',code:'Enter',bubbles:true}));"
                + "  }"
                + "}"
                + "})();";
            webView.evaluateJavascript(js, null);
        });
    }

    public class HoneywellJsBridge {
        @JavascriptInterface
        public boolean isAvailable() {
            return hasHoneywellDcs;
        }

        @JavascriptInterface
        public String getDeviceModel() {
            return Build.MODEL != null ? Build.MODEL : "";
        }

        @JavascriptInterface
        public void triggerScan() {
            runOnUiThread(() -> triggerHoneywellScan(true));
        }

        @JavascriptInterface
        public void stopScan() {
            runOnUiThread(() -> triggerHoneywellScan(false));
        }
    }
}
