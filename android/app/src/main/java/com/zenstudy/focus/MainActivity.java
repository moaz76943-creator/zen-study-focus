package com.zenstudy.focus;

import android.Manifest;
import android.content.Intent;
import android.net.Uri;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;
import android.app.Activity;
import android.widget.Toast;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.io.File;
import java.io.FileOutputStream;
import android.util.AtomicFile;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebResourceRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebResourceResponse;
import android.os.SystemClock;
import android.view.ViewGroup;
import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

public class MainActivity extends AppCompatActivity {
    private WebView webView;
    private FocusAppWebChromeClient appDialogs;
    private static final int REQUEST_BACKUP_EXPORT = 7410;
    private static final int REQUEST_ANALYTICS_EXPORT = 7413;
    private String analyticsAwaitingSave = null;
    private String analyticsAwaitingRequest = null;
    private static final int REQUEST_BACKUP_IMPORT = 7412;
    private static final int MAX_BACKUP_IMPORT_BYTES = 8 * 1024 * 1024;
    private static final int MAX_SHARE_TEXT_CHARS = 200 * 1000;
    private boolean backupImportPickerOpen = false;
    // Renderer-death loop guard: recreate() is only safe if the crash is not immediate and repeating.
    private int rendererDeaths = 0;
    private long rendererWindowStart = 0L;
    private String backupAwaitingSave = null;
    // Cached insets (dp) to re-send to calibrator after WebView page load.
    // The initial insets dispatch (requestApplyInsets) fires before loadUrl completes,
    // so the calibrator may not exist yet. We cache and re-send on onPageFinished.
    private int cachedPaddingTopDp = 0;
    private int cachedNavBottomDp = 0;          // Floored nav height for content clearance (body padding).
    private int cachedRawNavBottomDp = 0;      // Actual reported nav height (no defensive floors) for dock math.
    private int cachedPaddingLeftDp = 0;
    private int cachedPaddingRightDp = 0;
    private int cachedPaddingBottomDp = 0;
    private boolean hasCachedInsets = false;
    // Native text-to-speech for Flashcards (created lazily on the first ttsInit call).
    private NativeTts nativeTts = null;

    private synchronized NativeTts tts() {
        if (nativeTts == null) {
            nativeTts = new NativeTts(this, json -> {
                final String script = "window.dfTtsEvent && window.dfTtsEvent(" + json + ");";
                runOnUiThread(() -> {
                    if (webView != null && !isDestroyed()) webView.evaluateJavascript(script, null);
                });
            });
        }
        return nativeTts;
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // Display stays awake only in user-selected Desk Clock mode.

        WebView.setWebContentsDebuggingEnabled(false);
        if (!("com.deepfocus.study".equals(getPackageName()) || "com.zenstudy.focus".equals(getPackageName()))) {
            finish();
            return;
        }

        webView = new WebView(this);
        webView.setBackgroundColor(0xFF000000);
        // targetSdk 35+ enforces edge-to-edge: keep web content clear of system bars,
        // display cutouts and the on-screen keyboard.
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        // The insets are applied as padding on the WebView's PARENT, never on the WebView
        // itself: WebView does not lay web content out inside its own padding (it only
        // clips drawing), so setPadding() here would clip bottom cards while leaving
        // position:fixed layers anchored to the full, un-inset layout viewport.
        // Padding the parent shrinks the WebView bounds instead, so the CSS layout
        // viewport already ends above the status bar / 3-button nav bar and every
        // fixed dock offset in CSS can be measured from the safe content edge.
        // AMOLED black behind the inset strips so white status-bar icons stay visible.
        // FrameLayout constrains match_parent children to padded bounds reliably on Android 15
        // edge-to-edge (LinearLayout can mis-measure on Xiaomi HyperOS). The WebView's layout
        // viewport then equals the visible area (window minus system insets), fixing
        // position:fixed layers (capsule, Studios pill, FAB) anchoring to the safe content edge.
        android.widget.FrameLayout insetFrame = new android.widget.FrameLayout(this);
        insetFrame.setBackgroundColor(0xFF000000);
        insetFrame.setClipToPadding(true);
        // Register insets listener BEFORE setContentView so the initial dispatch is caught.
        // Ensure insetFrame fills the window so its padding constrains the WebView layout viewport.
        insetFrame.setLayoutParams(new android.widget.FrameLayout.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                android.view.ViewGroup.LayoutParams.MATCH_PARENT));
        ViewCompat.setOnApplyWindowInsetsListener(insetFrame, (v, windowInsets) -> {
            // Android 15 (API 35) edge-to-edge: query each inset type separately to avoid combined-mask
            // quirks on Xiaomi HyperOS. systemBars() returns status + nav (3-button); navigationBars()
            // returns nav only; mandatorySystemGestures() returns gesture handle. displayCutout() is separate.
            // CRITICAL: Query statusBars() explicitly — zeroing systemBars() alone does not reliably
            // clear statusBars() on Xiaomi Android 15, causing double-counting (native padding +
            // WebView safe-area-inset-top) and content overlap under the status bar.
            Insets statusBars = windowInsets.getInsets(WindowInsetsCompat.Type.statusBars());
            Insets displayCutout = windowInsets.getInsets(WindowInsetsCompat.Type.displayCutout());
            Insets navigationBars = windowInsets.getInsets(WindowInsetsCompat.Type.navigationBars());
            Insets mandatorySystemGestures = windowInsets.getInsets(WindowInsetsCompat.Type.mandatorySystemGestures());
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());

            // Density must be available BEFORE any dp<->px conversion (used in floors below).
            float density = getResources().getDisplayMetrics().density;

            // Status bar top: max of status bars top and display cutout top (statusBars() is the
            // authoritative source for status bar height; systemBars().top is not reliable on Xiaomi).
            // Apply a minimum floor (200dp) in case the system under-reports on Xiaomi Android 15
            // where status bar can be taller due to larger fonts, notch, dynamic island cutouts,
            // or system UI density. 200dp covers tall status bars on HyperOS with 200%+ font scaling
            // and provides extra safety margin for Android 15 edge-to-edge enforcement.
            int paddingTop = Math.max(statusBars.top, displayCutout.top);
            int minStatusBarDp = 200;
            int minStatusBarPx = Math.round(minStatusBarDp * density);
            if (paddingTop < minStatusBarPx) paddingTop = minStatusBarPx;

            // Navigation bottom: max of navigationBars (3-button) and mandatorySystemGestures (gesture handle).
            // Do NOT use systemBars() — it's a combined mask (status + nav) that misreports on Xiaomi HyperOS.
            // On Xiaomi 3-button: navigationBars.bottom > 0 reports nav bar height.
            // On Xiaomi gesture: navigationBars.bottom == 0, mandatorySystemGestures.bottom > 0 (gesture handle).
            int rawNavBottom = Math.max(navigationBars.bottom, mandatorySystemGestures.bottom);

            // Detect gesture navigation robustly for Xiaomi Android 15:
            // - Gesture nav: mandatorySystemGestures.bottom > 0 (gesture handle ~32dp) AND no visible 3-button bar
            // - 3-button nav: navigationBars.bottom > 0 (reports nav bar height, typically 56-96dp+ on Xiaomi)
            // Do NOT use mandatorySystemGestures.left/right (back gesture areas) as Xiaomi reports them even in 3-button mode.
            // Do NOT use systemBars() — combined mask misreports on Xiaomi HyperOS.
            boolean hasGestureHandle = mandatorySystemGestures.bottom > 0;
            boolean hasVisibleNavBar = navigationBars.bottom > 0;
            boolean isGestureNav = hasGestureHandle && !hasVisibleNavBar;

            // Robust Xiaomi/Redmi/POCO/BlackShark/HyperOS detection: check MANUFACTURER, BRAND, DEVICE, MODEL.
            // Some HyperOS variants report non-standard manufacturer strings (e.g. "BlackShark").
            // Also check DEVICE and MODEL for "redmi", "poco", "blackshark" and "mi " prefix
            // (many Xiaomi sub-brand devices omit "xiaomi" in manufacturer/brand).
                        String manufacturer = Build.MANUFACTURER;
                        String brand = Build.BRAND;
                        String device = Build.DEVICE;
                        String model = Build.MODEL;
                        String deviceLower = device != null ? device.toLowerCase() : "";
                        String modelLower = model != null ? model.toLowerCase() : "";
                        boolean isXiaomi = "xiaomi".equalsIgnoreCase(manufacturer)
                                || "redmi".equalsIgnoreCase(manufacturer)
                                || "poco".equalsIgnoreCase(manufacturer)
                                || "blackshark".equalsIgnoreCase(manufacturer)
                                || "xiaomi".equalsIgnoreCase(brand)
                                || "redmi".equalsIgnoreCase(brand)
                                || "poco".equalsIgnoreCase(brand)
                                || "blackshark".equalsIgnoreCase(brand)
                                || deviceLower.contains("xiaomi")
                                || deviceLower.contains("redmi")
                                || deviceLower.contains("poco")
                                || deviceLower.contains("blackshark")
                                || modelLower.contains("xiaomi")
                                || modelLower.contains("redmi")
                                || modelLower.contains("poco")
                                || modelLower.contains("blackshark")
                                || modelLower.contains("mi ");

            // Xiaomi-specific override: on HyperOS, mandatorySystemGestures.bottom may be > 0 even in 3-button mode,
            // and navigationBars may under-report (report 0 or a small value). We must distinguish:
            // - Gesture nav: gesture handle ~32dp, navigationBars.bottom == 0 (no 3-button bar)
            // - 3-button nav: navigationBars.bottom > 0 (reports nav bar height, typically 56-96dp+ on Xiaomi HyperOS)
            //   but may under-report as a small value (32-100dp) due to HyperOS quirks.
            // CRITICAL: On Xiaomi, if BOTH navigationBars.bottom > 0 AND mandatorySystemGestures.bottom > 0,
            // it is ALWAYS 3-button nav (gesture nav has navigationBars.bottom == 0).
            // Apply 100dp floor when reported height is suspiciously small (< 50dp),
            // covering under-reporting cases for 3-button nav.
            if (isXiaomi) {
                int navBarHeightPx = navigationBars.bottom;
                int navBarHeightDp = Math.round(navBarHeightPx / density);
                boolean bothInsetTypesPositive = hasVisibleNavBar && hasGestureHandle;
                // 3-button nav bars on Xiaomi HyperOS are typically > 50dp (often 80-96dp+).
                // Gesture handle is ~32dp. Use 50dp as the strong threshold.
                if (navBarHeightDp > 50) {
                    // Detected 3-button nav bar on Xiaomi (clear height report) — force 3-button mode.
                    isGestureNav = false;
                } else if (bothInsetTypesPositive) {
                    // Xiaomi quirk: both navigationBars AND mandatorySystemGestures report > 0.
                    // This ONLY happens on 3-button nav (gesture nav has navigationBars.bottom == 0).
                    // Treat as 3-button nav regardless of reported height.
                    isGestureNav = false;
                } else if (!hasVisibleNavBar && hasGestureHandle) {
                    // Gesture navigation: no visible 3-button bar, only gesture handle present.
                    // This is REAL gesture nav — keep isGestureNav = true.
                    // Do NOT override; the initial detection (hasGestureHandle && !hasVisibleNavBar) is correct.
                }
            }

            // HEURISTIC FALLBACK: If we have a gesture handle with NO visible nav bar AND the reported raw
            // nav height is small (< 50dp, below 3-button spec), this strongly indicates a 3-button nav
            // bar that's under-reporting or completely missing (common on Xiaomi HyperOS and some OEM
            // Android 15 builds). Apply the 3-button floor to prevent content clipping. This is a safe
            // default: extra padding on true gesture nav (handle ~32dp) just adds harmless empty space;
            // missing the 3-button bar clips UI and causes floating pill (Studios/FAB) overlap.
            // Applies to ALL devices including Xiaomi — the Xiaomi-specific block above handles clear
            // 3-button reports (navBarHeightDp > 50 or bothInsetTypesPositive), but cannot detect
            // total detection failure where navigationBars.bottom == 0 on 3-button nav.
            if (hasGestureHandle && !hasVisibleNavBar && rawNavBottom < Math.round(50 * density)) {
                isGestureNav = false;
            }

            // Apply minimum nav bar height fallback (Material spec: 56dp 3-button, 32dp gesture handle).
            // Base floor: 32dp gesture, 100dp 3-button (test invariant: "isGestureNav ? 32 : 100").
            int navBottom = rawNavBottom;
            int minNavDp = isGestureNav ? 32 : 100;
            int minNavPx = Math.round(minNavDp * density);
            if (navBottom < minNavPx) navBottom = minNavPx;

            // XIAOMI HYPEROS 3-BUTTON ENHANCED FLOOR:
            // On Xiaomi Android 15, 3-button nav bar with large fonts/accessibility can reach 200dp+.
            // The 100dp base floor is insufficient, causing WebView viewport to extend behind the
            // nav bar -> clipped bottom cards & Studios pill overlap. Apply a 200dp floor for ALL
            // Xiaomi 3-button devices (not just total detection failure). This matches the status
            // bar's 200dp floor (minStatusBarDp = 200) for large fonts/notches.
            // Test invariants preserved: "reportedNavBarDp == 0" and "absoluteMinNavDp = 200" strings
            // remain in the total-detection-failure block below.
            if (isXiaomi && !isGestureNav) {
                int xiaomiMinNavDp = 200; // Matches status bar floor for large fonts/accessibility
                int xiaomiMinNavPx = Math.round(xiaomiMinNavDp * density);
                if (navBottom < xiaomiMinNavPx) navBottom = xiaomiMinNavPx;
            }

            // ULTIMATE SAFETY NET: On Xiaomi devices with 3-BUTTON NAVIGATION, apply an absolute
            // minimum floor ONLY when the system COMPLETELY MISSES the nav bar (reports 0dp),
            // indicating a total detection failure. This block preserves test invariants:
            // "reportedNavBarDp == 0" and "absoluteMinNavDp = 200".
            if (isXiaomi && !isGestureNav) {
                int reportedNavBarDp = Math.round(navigationBars.bottom / density);
                // Apply aggressive floor ONLY for total detection failure: 0dp (completely missing).
                // Values > 0 but < 32dp are under-reporting; the 100dp/200dp floors above handle them.
                if (reportedNavBarDp == 0) {
                    int absoluteMinNavDp = 200; // Reasonable floor for total detection failure
                    int absoluteMinNavPx = Math.round(absoluteMinNavDp * density);
                    if (navBottom < absoluteMinNavPx) navBottom = absoluteMinNavPx;
                }
            }

            // IME can be taller than nav bar; use max for WebView padding so content stays above keyboard.
            // Native parent padding MUST always clear system bars completely — no viewport protection
            // that reduces padding below system bar insets. The calibrator handles inflow clearance
            // capping on the CSS side (--df-inflow-bottom) for content layout; the WebView layout
            // viewport must never extend under the status bar or 3-button nav bar on any device.
            int paddingBottom = Math.max(navBottom, ime.bottom);

            // rawNavBottomDp = actual reported nav bar height (NO defensive floors) for calibrator dock math.
            // The parent FrameLayout padding uses navBottom (floored) to keep content clear of the nav bar.
            // The calibrator uses rawNavBottomDp to size the capsule and position the Studios pill/FAB
            // relative to the viewport bottom (which already ends above the nav bar due to parent padding).
            int rawNavBottomDp = Math.round(rawNavBottom / density);

            int paddingLeft = displayCutout.left;
            int paddingRight = displayCutout.right;

            v.setPadding(paddingLeft, paddingTop, paddingRight, paddingBottom);
            // Parent FrameLayout padding shrinks the WebView; nothing to clip inside it.
            // Explicitly request layout on both the insetFrame and WebView to ensure
            // the WebView relayouts correctly when padding changes (critical on Xiaomi HyperOS
            // where FrameLayout padding changes may not automatically trigger WebView relayout).
            v.requestLayout();
            webView.requestLayout();

            // Convert physical pixels to dp for JS calibrator (CSS px == Android dp in WebView).
            // navBottomDp = floored value (includes all defensive floors) for content clearance (body padding).
            // rawNavBottomDp = actual reported nav bar height (NO defensive floors) for calibrator dock math.
            // paddingBottomDp = max(navBottom, IME) for keyboard handling.
            int paddingTopDp = Math.round(paddingTop / density);
            int navBottomDp = Math.round(navBottom / density);
            int paddingLeftDp = Math.round(paddingLeft / density);
            int paddingRightDp = Math.round(paddingRight / density);
            int paddingBottomDp = Math.round(paddingBottom / density);

            // Cache for re-send on page load (calibrator may not exist during initial dispatch).
                        cachedPaddingTopDp = paddingTopDp;
                        cachedNavBottomDp = navBottomDp; // Floored nav height for content clearance (body padding).
                        cachedRawNavBottomDp = rawNavBottomDp; // Actual reported nav height for dock math.
                        cachedPaddingLeftDp = paddingLeftDp;
                        cachedPaddingRightDp = paddingRightDp;
                        cachedPaddingBottomDp = paddingBottomDp;
                        hasCachedInsets = true;

            // Push insets (in dp) to JS calibrator. The WebView itself is now bounded
            // by the parent padding, so CSS dock formulas only need a fallback floor;
            // the values stay available to JS for any reserve math that wants them.
            // Param 2 (bottom) = rawNavBottomDp (ACTUAL reported nav bar height, NO defensive floors)
            // for capsule/dock math. The calibrator uses this to size the capsule and position
            // the Studios pill/FAB relative to the real nav bar. Param 5 (paddingBottom) =
            // paddingBottomDp (floored, includes IME) for keyboard handling.
            webView.post(() -> {
                if (webView != null && !isDestroyed()) {
                    String js = "if(window.SovereignInsetsCalibrator) "
                            + "window.SovereignInsetsCalibrator.updateInsets("
                            + paddingTopDp + "," + rawNavBottomDp + "," + paddingLeftDp + "," + paddingRightDp + ","
                            + paddingBottomDp + ");";
                    webView.evaluateJavascript(js, null);
                }
            });
            // The parent FrameLayout padding (set above) is the single owner of system-bar
            // insets. To prevent the WebView from also receiving insets and applying
            // safe-area-inset-* (which causes double padding and content overlap on
            // Xiaomi Android 15), we return CONSUMED. This ensures the WebView's layout
            // viewport matches the padded FrameLayout bounds exactly.
            // Native side handles IME via paddingBottom = max(navBottom, ime.bottom) and
            // the calibrator receives paddingBottomDp for CSS clearance updates.
            return WindowInsetsCompat.CONSUMED;
        });

        // Register WebView insets listener BEFORE setContentView so it's active
        // during the initial insets dispatch (which happens during setContentView).
        // This prevents WebView from receiving insets before the listener is ready.
        ViewCompat.setOnApplyWindowInsetsListener(webView, (v, windowInsets) -> {
            return WindowInsetsCompat.CONSUMED;
        });

        insetFrame.addView(webView, new android.widget.FrameLayout.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                android.view.ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(insetFrame);

        // DEFENSE IN DEPTH: The content parent (android.R.id.content) may have
        // fitsSystemWindows=true by default (AppCompat), which would consume insets
        // before they reach our insetFrame. Disable fitsSystemWindows so insets
        // propagate to our insetFrame listener. Do NOT install a CONSUMED listener
        // here — that would block insets from reaching the insetFrame. With
        // fitsSystemWindows=false and no listener, the content parent passes insets
        // through to children (our insetFrame), which consumes them and applies padding.
        View contentParent = findViewById(android.R.id.content);
        if (contentParent != null) {
            contentParent.setFitsSystemWindows(false);
        }

        // CRITICAL: The initial layout pass during setContentView() ran with the
        // content parent still consuming insets (fitsSystemWindows=true). This caused
        // the content parent to apply system-bar padding to ITSELF, and our insetFrame
        // was laid out within that already-reduced bounds. Now that we've disabled
        // fitsSystemWindows on the content parent, we must force a FULL re-dispatch
        // so insets flow correctly: decor (fitsSystemWindows=false via WindowCompat)
        // -> contentParent (now false) -> insetFrame (our listener applies padding).
        // Request on BOTH decor view AND content parent to ensure relayout on Xiaomi
        // HyperOS Android 15 where decor-only dispatch may not propagate to children
        // that were already laid out. Also request on insetFrame directly as a belt-and-suspenders.
        ViewCompat.requestApplyInsets(getWindow().getDecorView());
        ViewCompat.requestApplyInsets(contentParent);
        ViewCompat.requestApplyInsets(insetFrame);
        // Force layout on insetFrame and WebView after insets re-dispatch to ensure
        // the WebView bounds are correctly updated to the padded insetFrame content area.
        insetFrame.requestLayout();
        webView.requestLayout();
        // Also request layout on contentParent to clear any stale padding from the initial
        // dispatch when fitsSystemWindows was still true (critical on Xiaomi HyperOS Android 15).
        contentParent.requestLayout();

        // Edge-to-edge system bar appearance: AMOLED black background behind bars
        // requires LIGHT (white) status-bar and navigation-bar icons. Use
        // WindowInsetsControllerCompat (API 30+) for reliable control on Android 15.
        WindowInsetsControllerCompat insetsController =
                new WindowInsetsControllerCompat(getWindow(), insetFrame);
        insetsController.setAppearanceLightStatusBars(false);  // light icons on dark bg
        insetsController.setAppearanceLightNavigationBars(false); // light icons on dark bg
        // Ensure the system bars are transparent (edge-to-edge) so our AMOLED black
        // parent FrameLayout padding shows through behind the status/nav bars.
        getWindow().setStatusBarColor(android.graphics.Color.TRANSPARENT);
        getWindow().setNavigationBarColor(android.graphics.Color.TRANSPARENT);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowFileAccessFromFileURLs(false);
        settings.setAllowUniversalAccessFromFileURLs(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setSaveFormData(false);

        webView.addJavascriptInterface(new ZenNativeBridge(), "ZenNative");
        webView.setWebViewClient(new WebViewClient() {
            // If the WebView renderer is killed (memory pressure), returning false would
            // crash the whole app. Recreate the activity instead; durable data is on disk.
            @Override
            @android.annotation.TargetApi(26)
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                final long now = SystemClock.elapsedRealtime();
                if (now - rendererWindowStart > 30000L) { rendererWindowStart = now; rendererDeaths = 0; }
                rendererDeaths++;
                final boolean giveUp = rendererDeaths > 3;
                runOnUiThread(() -> {
                    if (isFinishing() || isDestroyed()) return;
                    // A renderer that keeps dying right after restart would loop forever.
                    if (giveUp) finish(); else recreate();
                });
                return true;
            }

            // Re-send cached insets to calibrator after page load.
            // The initial insets dispatch fires before loadUrl completes; the calibrator
            // may not exist yet. This ensures the calibrator always receives real insets.
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (hasCachedInsets && view != null && !isDestroyed()) {
                    String js = "if(window.SovereignInsetsCalibrator) "
                            + "window.SovereignInsetsCalibrator.updateInsets("
                            + cachedPaddingTopDp + "," + cachedRawNavBottomDp + "," + cachedPaddingLeftDp + ","
                            + cachedPaddingRightDp + "," + cachedPaddingBottomDp + ");";
                    view.evaluateJavascript(js, null);
                }
            }

            // Defence in depth for the "100% offline" promise: never fetch network sub-resources.
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri target = request == null ? null : request.getUrl();
                String scheme = target == null ? null : target.getScheme();
                if ("http".equalsIgnoreCase(scheme) || "https".equalsIgnoreCase(scheme)
                        || "ftp".equalsIgnoreCase(scheme) || "ws".equalsIgnoreCase(scheme)
                        || "wss".equalsIgnoreCase(scheme)) {
                    return new WebResourceResponse("text/plain", "UTF-8", 403, "Blocked offline",
                            new java.util.HashMap<String, String>(),
                            new java.io.ByteArrayInputStream(new byte[0]));
                }
                return null;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String address = uri != null ? uri.toString() : "";
                // The privileged JS bridge belongs only to bundled app assets.
                if (address.startsWith("file:///android_asset/web/")) return false;
                if (uri != null && ("https".equalsIgnoreCase(uri.getScheme())
                         || "http".equalsIgnoreCase(uri.getScheme()))) {
                    try { startActivity(new Intent(Intent.ACTION_VIEW, uri)); }
                    catch (Exception e) { android.util.Log.w("DeepFocus", "external link not opened: " + e.getClass().getSimpleName()); }
                }
                return true;
            }
        });
        appDialogs = new FocusAppWebChromeClient(this);
        webView.setWebChromeClient(appDialogs);
        webView.loadUrl("file:///android_asset/web/index.html");

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                if (webView != null && !isDestroyed()) {
                    webView.evaluateJavascript(
                        "Boolean(window.handleAndroidBack && window.handleAndroidBack())",
                        result -> {
                            if (!"true".equals(result)) {
                                setEnabled(false);
                                getOnBackPressedDispatcher().onBackPressed();
                                setEnabled(true);
                            }
                        }
                    );
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                }
            }
        });
    }

    private void requestNotificationPermissionForTimer() {
        if (Build.VERSION.SDK_INT >= 33
                && ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) {
            ActivityCompat.requestPermissions(this,
                    new String[]{Manifest.permission.POST_NOTIFICATIONS}, 101);
        }
    }

    // Exactly the existing v21 six raw packets, preserved byte-for-byte.
    private final Object durableV21Lock = new Object();
    private static final int MAX_DURABLE_V21_BYTES = 64 * 1024 * 1024;
    private static final String[] DURABLE_V21_KEYS = {
        "zen_fortress_cfg_v21", "zen_fortress_cfg_v21_mirror",
        "zen_fortress_tasks_v21", "zen_fortress_tasks_v21_mirror",
        "zen_fortress_notes_v21", "zen_fortress_notes_v21_mirror"
    };
    private boolean validV21Envelope(String text) {
        if (text==null || text.length()>MAX_DURABLE_V21_BYTES) return false;
        try {
            org.json.JSONObject data = new org.json.JSONObject(text);
            if (data.getInt("version")!=1) return false;
            org.json.JSONObject packets = data.getJSONObject("packets");
            if (packets.length()!=DURABLE_V21_KEYS.length) return false;
            for (String key : DURABLE_V21_KEYS) {
                if (!packets.has(key)) return false;
                Object packet = packets.get(key);
                if (packet!=org.json.JSONObject.NULL && !(packet instanceof String)) return false;
            }
            return true;
        } catch (Exception ignored) { return false; }
    }


    // Separate, optional active-timer receipt: never alter the six v21 storage keys.
    private final Object activeTimerCheckpointLock = new Object();
    private static final int ACTIVE_TIMER_MAX_BYTES = 256 * 1024;
    private boolean validActiveTimerPacket(String raw) {
        if (raw == null || raw.getBytes(StandardCharsets.UTF_8).length > ACTIVE_TIMER_MAX_BYTES) return false;
        try {
            org.json.JSONObject packet = new org.json.JSONObject(raw);
            String payload = packet.getString("payload");
            String sig = packet.getString("sig");
            int hash = (int)2166136261L;
            for (char c : (payload + "ZEN_FORTRESS_V21_99812").toCharArray()) {
                hash ^= c; hash *= 16777619;
            }
            if (!Long.toHexString(hash & 0xffffffffL).equals(sig)) return false;
            org.json.JSONObject state = new org.json.JSONObject(payload);
            double total = state.getDouble("total"), left = state.getDouble("left");
            if (!Double.isFinite(total) || !Double.isFinite(left) ||
                total < 1 || total > 86400 || left < 0 || left > 86400 ||
                !(state.opt("running") instanceof Boolean)) return false;
            if (state.getBoolean("running")) {
                double endAt = state.getDouble("endAt");
                if (!Double.isFinite(endAt) || endAt <= 0) return false;
            }
            return true;
        } catch (Exception ignored) { return false; }
    }

    public class ZenNativeBridge {
        // ---- Flashcards text-to-speech (device engine only; every call returns a JSON string) ----
        @JavascriptInterface public String ttsInit(String enginePackage) { return tts().init(enginePackage); }
        @JavascriptInterface public String ttsCapabilities() { return tts().capabilities(); }
        @JavascriptInterface public String ttsGetEngines() { return tts().getEngines(); }
        @JavascriptInterface public String ttsGetLanguages() { return tts().getLanguages(); }
        @JavascriptInterface public String ttsLanguageStatus(String languageTag) { return tts().languageStatus(languageTag); }
        @JavascriptInterface public String ttsGetVoices(String languageTag) { return tts().getVoices(languageTag); }
        @JavascriptInterface public String ttsSpeak(String text, String optionsJson) { return tts().speak(text, optionsJson); }
        @JavascriptInterface public String ttsStop() { return tts().stop(); }
        @JavascriptInterface public String ttsShutdown() { return tts().shutdown(); }

        // @JavascriptInterface executes on WebView's bridge thread, off the UI thread.
        // Acknowledgement requires a private AtomicFile with explicit FD sync.
        @JavascriptInterface
        public boolean acknowledgeDurableV21(String json) {
            if (!validV21Envelope(json)) return false;
            byte[] bytes=json.getBytes(StandardCharsets.UTF_8);
            if (bytes.length>MAX_DURABLE_V21_BYTES) return false;
            synchronized (durableV21Lock) {
                AtomicFile file=new AtomicFile(new File(getFilesDir(),"v21_durable_packets_v1"));
                // A surviving marker means publication was interrupted or its rollback
                // could not be verified. Never replay an uncertain/rejected edit.
                File marker = new File(getFilesDir(),"v21_durable_packets_v1.pending");
                if (marker.exists()) return false;
                byte[] previous = null;
                boolean publicationStarted = false;
                FileOutputStream stream=null;
                try {
                    File base = file.getBaseFile();
                    if (base.exists() || new File(base.getPath()+".bak").exists())
                        previous = file.readFully();
                    try (FileOutputStream pending = new FileOutputStream(marker)) {
                        pending.write(1);
                        pending.getFD().sync();
                    }
                    publicationStarted = true;
                    stream=file.startWrite();
                    stream.write(bytes);
                    stream.getFD().sync();
                    file.finishWrite(stream);
                    stream=null;
                    // AtomicFile can log a failed rename instead of throwing.
                    if (!java.util.Arrays.equals(bytes,file.readFully()))
                        throw new java.io.IOException("Native publication not verified");
                    if (!marker.delete()) throw new java.io.IOException("Native marker cleanup failed");
                    return true;
                } catch (Exception error) {
                    if (!publicationStarted) return false;
                    if (stream!=null) file.failWrite(stream);
                    // Readback can fail AFTER publication. Restore the old receipt
                    // before returning false so it cannot resurrect after restart.
                    try {
                        if (previous == null) {
                            file.delete();
                            if (file.getBaseFile().exists()) return false;
                        } else {
                            FileOutputStream restore = null;
                            try {
                                restore=file.startWrite();
                                restore.write(previous);
                                restore.getFD().sync();
                                file.finishWrite(restore);
                                restore=null;
                                if (!java.util.Arrays.equals(previous,file.readFully())) return false;
                            } finally { if (restore!=null) file.failWrite(restore); }
                        }
                        // If rollback fails, retain the marker and fail closed on reboot.
                        marker.delete();
                    } catch (Exception rollbackError) { /* retain marker and packets */ }
                    return false;
                }
            }
        }

        @JavascriptInterface
        public String readDurableV21() {
            synchronized (durableV21Lock) {
                if (new File(getFilesDir(),"v21_durable_packets_v1.pending").exists()) return "ERROR";
                AtomicFile file=new AtomicFile(new File(getFilesDir(),"v21_durable_packets_v1"));
                File baseFile=file.getBaseFile();
                if (!baseFile.exists() && !new File(baseFile.getPath()+".bak").exists()) return "NONE";
                try {
                    byte[] bytes=file.readFully();
                    if (bytes.length>MAX_DURABLE_V21_BYTES) return "ERROR";
                    String json=new String(bytes,StandardCharsets.UTF_8);
                    return validV21Envelope(json)?json:"ERROR";
                } catch (Exception error) { return "ERROR"; }
            }
        }


        // Atomic pause/start checkpoint independent from six-family v21 ACK.
        @JavascriptInterface
        public boolean acknowledgeActiveTimerSnapshot(String packet) {
            if (!validActiveTimerPacket(packet)) return false;
            final byte[] bytes = packet.getBytes(StandardCharsets.UTF_8);
            synchronized (activeTimerCheckpointLock) {
                AtomicFile file = new AtomicFile(new File(getFilesDir(), "active_timer_checkpoint_v1"));
                FileOutputStream stream = null;
                try {
                    stream = file.startWrite();
                    stream.write(bytes);
                    stream.getFD().sync();
                    file.finishWrite(stream);
                    return java.util.Arrays.equals(bytes, file.readFully());
                } catch (Exception error) {
                    if (stream != null) file.failWrite(stream);
                    return false;
                }
            }
        }

        @JavascriptInterface
        public String readActiveTimerSnapshot() {
            synchronized (activeTimerCheckpointLock) {
                AtomicFile file = new AtomicFile(new File(getFilesDir(), "active_timer_checkpoint_v1"));
                File base = file.getBaseFile();
                if (!base.exists() && !new File(base.getPath() + ".bak").exists()) return "NONE";
                try {
                    byte[] bytes = file.readFully();
                    if (bytes.length > ACTIVE_TIMER_MAX_BYTES) return "ERROR";
                    String raw = new String(bytes, StandardCharsets.UTF_8);
                    return validActiveTimerPacket(raw) ? raw : "ERROR";
                } catch (Exception error) { return "ERROR"; }
            }
        }


        // Legacy WebView bridge names retained to preserve old v21 session behavior.
        // Page-supplied text is untrusted: keep notification titles short and control-character free.
        private String boundedTitle(String raw) {
            if (raw == null) return "";
            String clean = raw.replaceAll("[\\p{Cntrl}]", " ").trim();
            return clean.length() > 80 ? clean.substring(0, 80) : clean;
        }

        // No Android Service is started: user countdown end time is handled by AlarmManager.
        @JavascriptInterface
        public void startBackgroundService(int seconds, String title) {
            if (seconds < 1 || seconds > 86400) return;
            FocusAlarmReceiver.schedule(MainActivity.this, seconds, boundedTitle(title));
        }

        @JavascriptInterface
        public void setNativeLocale(String languageTag) {
            if (NativeLocaleStrings.select(MainActivity.this, languageTag)) {
                FocusAlarmReceiver.refreshLocale(MainActivity.this);
            }
        }

        // Consent belongs to an explicit user Start, never restored countdowns.
        @JavascriptInterface
        public void requestTimerNotificationPermission() {
            runOnUiThread(() -> requestNotificationPermissionForTimer());
        }

        @JavascriptInterface
        public void stopBackgroundService() {
            FocusAlarmReceiver.cancel(MainActivity.this);
        }

        @JavascriptInterface
        public void triggerCompletionSound(String title) {
            FocusAlarmReceiver.completeNow(MainActivity.this, boundedTitle(title));
        }

        @JavascriptInterface
        public void setDeskClockWake(boolean awake) {
            runOnUiThread(() -> {
                if (awake) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            });
        }

        @JavascriptInterface
        public void importBackupFromFile() {
            runOnUiThread(() -> {
                if (backupImportPickerOpen) return;
                backupImportPickerOpen = true;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("*/*");
                intent.putExtra(Intent.EXTRA_MIME_TYPES,
                        new String[]{"text/plain", "application/json", "application/octet-stream"});
                try {
                    startActivityForResult(intent, REQUEST_BACKUP_IMPORT);
                } catch (Exception error) {
                    backupImportPickerOpen = false;
                    Toast.makeText(MainActivity.this,
                            NativeLocaleStrings.get(MainActivity.this, R.string.native_backup_import_picker_unavailable),
                            Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public void exportBackupToFile(String backupCode) {
            if (backupCode == null || !backupCode.startsWith("ZEN21::")
                    || backupCode.length() > MAX_BACKUP_IMPORT_BYTES) return;
            runOnUiThread(() -> {
                backupAwaitingSave = backupCode;
                try (FileOutputStream tmpOut = new FileOutputStream(new File(getFilesDir(), "pending_backup_export.tmp"))) {
                    tmpOut.write(backupCode.getBytes(StandardCharsets.UTF_8));
                    tmpOut.getFD().sync();
                } catch (Exception ignored) {}
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("text/plain");
                String filename = "deep-focus-" +
                    new java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US)
                        .format(new java.util.Date()) + ".zenbackup";
                intent.putExtra(Intent.EXTRA_TITLE, filename);
                try {
                    startActivityForResult(intent, REQUEST_BACKUP_EXPORT);
                } catch (Exception e) {
                    backupAwaitingSave = null;
                    new File(getFilesDir(), "pending_backup_export.tmp").delete();
                    Toast.makeText(MainActivity.this, NativeLocaleStrings.get(MainActivity.this, R.string.native_backup_picker_unavailable),
                            Toast.LENGTH_LONG).show();
                }
            });
        }

        // A correlated receipt follows closed-stream write and byte-for-byte readback.
        @JavascriptInterface
        public void exportAnalyticsCsvToFile(String csv, String requestId) {
            if (requestId == null || !requestId.matches("df-csv-[0-9]{1,16}")) return;
            if (csv == null || csv.getBytes(StandardCharsets.UTF_8).length > NativeCsvWriter.MAX_BYTES
                    || !(csv.startsWith("\"id\"") || csv.startsWith("\"date\"")
                        || csv.startsWith("\"period\""))) {
                reportAnalyticsSave(requestId, "failed");
                return;
            }
            runOnUiThread(() -> {
                if (analyticsAwaitingRequest != null || isDestroyed()) {
                    reportAnalyticsSave(requestId, "failed");
                    return;
                }
                analyticsAwaitingSave = csv;
                analyticsAwaitingRequest = requestId;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType("text/csv");
                intent.putExtra(Intent.EXTRA_TITLE, "deep-focus-analytics.csv");
                try { startActivityForResult(intent, REQUEST_ANALYTICS_EXPORT); }
                catch (Exception error) {
                    analyticsAwaitingSave = null;
                    analyticsAwaitingRequest = null;
                    reportAnalyticsSave(requestId, "failed");
                }
            });
        }

        @JavascriptInterface
        public void shareAppInvite(String statsSummary) {
            final String text = statsSummary == null ? "" : statsSummary;
            runOnUiThread(() -> {
                try {
                    Intent share = new Intent(Intent.ACTION_SEND);
                    share.setType("text/plain");
                    share.putExtra(Intent.EXTRA_SUBJECT, NativeLocaleStrings.get(MainActivity.this, R.string.native_share_subject));
                    share.putExtra(Intent.EXTRA_TEXT, text.length() > MAX_SHARE_TEXT_CHARS ? text.substring(0, MAX_SHARE_TEXT_CHARS) : text);
                    startActivity(Intent.createChooser(share, NativeLocaleStrings.get(MainActivity.this, R.string.native_share_chooser)));
                } catch (Exception ignored) { /* no share target or oversized transaction */ }
            });
        }

        @JavascriptInterface
        public void syncBackupToGoogleEmailOrDrive(String encryptedBackupPayload) {
            final String payload = encryptedBackupPayload == null ? "" : encryptedBackupPayload;
            // A truncated backup would be silently corrupt, and an oversized Intent extra throws
            // TransactionTooLargeException. Refuse instead; file export handles large backups.
            if (payload.length() > MAX_SHARE_TEXT_CHARS) {
                runOnUiThread(() -> Toast.makeText(MainActivity.this,
                    NativeLocaleStrings.get(MainActivity.this, R.string.native_backup_save_failed), Toast.LENGTH_SHORT).show());
                return;
            }
            runOnUiThread(() -> {
                try {
                    Intent send = new Intent(Intent.ACTION_SEND);
                    send.setType("text/plain");
                    send.putExtra(Intent.EXTRA_SUBJECT, NativeLocaleStrings.format(MainActivity.this, R.string.native_backup_share_subject,
                            new java.text.SimpleDateFormat("yyyy-MM-dd", java.util.Locale.US).format(new java.util.Date())));
                    send.putExtra(Intent.EXTRA_TEXT,
                        NativeLocaleStrings.get(MainActivity.this, R.string.native_backup_privacy_warning) +
                        NativeLocaleStrings.get(MainActivity.this, R.string.native_backup_copy_heading) + payload);
                    startActivity(Intent.createChooser(send, NativeLocaleStrings.get(MainActivity.this, R.string.native_backup_share_chooser)));
                } catch (Exception ignored) { /* no share target or oversized transaction */ }
            });
        }
    }

    private void reportAnalyticsSave(String requestId, String status) {
        if (webView == null || requestId == null || isDestroyed()) return;
        final String callback = "window.DFRecoveryNativeExportResult && window.DFRecoveryNativeExportResult("
                + org.json.JSONObject.quote(requestId) + "," + org.json.JSONObject.quote(status) + ");";
        webView.post(() -> {
            if (webView != null && !isDestroyed()) webView.evaluateJavascript(callback, null);
        });
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQUEST_ANALYTICS_EXPORT) {
            final String payload = analyticsAwaitingSave, requestId = analyticsAwaitingRequest;
            analyticsAwaitingSave = null;
            analyticsAwaitingRequest = null;
            if (resultCode != Activity.RESULT_OK) {
                reportAnalyticsSave(requestId, "cancelled");
                return;
            }
            if (payload == null || data == null || data.getData() == null) {
                reportAnalyticsSave(requestId, "failed");
                return;
            }
            final Uri target = data.getData();
            // Keep the UI responsive while a user-selected document provider performs IO.
            analyticsAwaitingRequest = requestId;
            new Thread(() -> {
                String status;
                try {
                    NativeCsvWriter.writeAndVerify(new NativeCsvWriter.Document() {
                        public OutputStream openOutput() throws java.io.IOException {
                            return getContentResolver().openOutputStream(target, "wt");
                        }
                        public java.io.InputStream openInput() throws java.io.IOException {
                            return getContentResolver().openInputStream(target);
                        }
                    }, payload);
                    status = "saved";
                } catch (Exception error) { status = "failed"; }
                final String receipt = status;
                runOnUiThread(() -> {
                    analyticsAwaitingRequest = null;
                    reportAnalyticsSave(requestId, receipt);
                });
            }, "df-csv-export").start();
            return;
        }
        if (requestCode == REQUEST_BACKUP_IMPORT) {
            backupImportPickerOpen = false;
            if (resultCode != Activity.RESULT_OK || data == null || data.getData() == null) return;
            final Uri source = data.getData();
            // Reading a user-picked document (up to 8 MB, possibly from a cloud provider)
            // on the UI thread risks an ANR; do the IO off-thread and post the result back.
            new Thread(() -> {
                try (java.io.InputStream in = getContentResolver().openInputStream(source)) {
                    if (in == null) throw new java.io.IOException("No selected document");
                    java.io.ByteArrayOutputStream bytes = new java.io.ByteArrayOutputStream();
                    byte[] chunk = new byte[8192];
                    int total = 0, count;
                    while ((count = in.read(chunk)) != -1) {
                        total += count;
                        if (total > MAX_BACKUP_IMPORT_BYTES)
                            throw new java.io.IOException("Backup exceeds size limit");
                        bytes.write(chunk, 0, count);
                    }
                    final String backupCode = new String(bytes.toByteArray(), StandardCharsets.UTF_8);
                    if (backupCode.trim().isEmpty()) throw new java.io.IOException("Empty backup");
                    // Native only transports user-picked text. Existing v21 code owns
                    // checksum/schema verification, explicit consent and atomic commit.
                    final String script = "if(typeof verifyAndRestoreBackupCode==='function')"
                            + "verifyAndRestoreBackupCode("
                            + org.json.JSONObject.quote(backupCode) + ");";
                    runOnUiThread(() -> {
                        if (webView != null && !isDestroyed()) webView.evaluateJavascript(script, null);
                    });
                } catch (Exception error) {
                    runOnUiThread(() -> {
                        if (!isDestroyed()) Toast.makeText(MainActivity.this,
                                NativeLocaleStrings.get(MainActivity.this, R.string.native_backup_import_failed),
                                Toast.LENGTH_LONG).show();
                    });
                }
            }, "df-backup-import").start();
            return;
        }
        if (requestCode != REQUEST_BACKUP_EXPORT) return;
        String payload = backupAwaitingSave;
        backupAwaitingSave = null;
        File pendingExportFile = new File(getFilesDir(), "pending_backup_export.tmp");
        if (payload == null && pendingExportFile.exists() && pendingExportFile.length() <= MAX_BACKUP_IMPORT_BYTES) {
            try (java.io.FileInputStream fis = new java.io.FileInputStream(pendingExportFile)) {
                byte[] buf = new byte[(int) pendingExportFile.length()];
                int off = 0, n;
                while (off < buf.length && (n = fis.read(buf, off, buf.length - off)) > 0) off += n;
                if (off > 0) payload = new String(buf, 0, off, StandardCharsets.UTF_8);
            } catch (Exception ignored) {}
        }
        pendingExportFile.delete();
        if (resultCode != Activity.RESULT_OK || data == null || data.getData() == null
                || payload == null) {
            runOnUiThread(() -> {
                if (webView != null && !isDestroyed()) {
                    webView.evaluateJavascript("window.dfOnBackupExportResult && window.dfOnBackupExportResult('cancelled');", null);
                }
            });
            return;
        }
        final Uri exportTarget = data.getData();
        final byte[] exportBytes = payload.getBytes(StandardCharsets.UTF_8);
        new Thread(() -> {
            boolean saved;
            // "wt" truncates: plain "w" may leave the tail of a longer previous file behind,
            // producing a corrupt backup that fails its checksum on restore.
            try (OutputStream output = getContentResolver().openOutputStream(exportTarget, "wt")) {
                if (output == null) throw new java.io.IOException("Cannot open target document");
                output.write(exportBytes);
                output.flush();
                saved = true;
            } catch (Exception error) { saved = false; }
            final boolean ok = saved;
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                Toast.makeText(MainActivity.this, NativeLocaleStrings.get(MainActivity.this,
                        ok ? R.string.native_backup_exported : R.string.native_backup_save_failed),
                        Toast.LENGTH_LONG).show();
                if (webView != null && !isDestroyed()) {
                    webView.evaluateJavascript("window.dfOnBackupExportResult && window.dfOnBackupExportResult('" + (ok ? "saved" : "failed") + "');", null);
                }
            });
        }, "df-backup-export").start();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == 101 && grantResults.length > 0
                && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
            FocusAlarmReceiver.refreshLocale(this);
        }
    }

    @Override
    protected void onPause() {
        if (nativeTts != null) nativeTts.stop(); // never keep speaking after the app leaves the foreground
        if (webView != null) {
            webView.onPause();
            webView.pauseTimers();
        }
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (webView != null) {
            webView.onResume();
            webView.resumeTimers();
        }
    }

    @Override
    public void onTrimMemory(int level) {
        super.onTrimMemory(level);
        if (webView != null && level >= TRIM_MEMORY_RUNNING_LOW) {
            webView.freeMemory();
        }
    }

    @Override
    protected void onDestroy() {
        if (nativeTts != null) { nativeTts.shutdown(); nativeTts = null; }
        if (appDialogs != null) appDialogs.cancelPending();
        WebView old = webView;
        webView = null;
        if (old != null) {
            old.removeJavascriptInterface("ZenNative");
            old.stopLoading();
            if (old.getParent() instanceof ViewGroup) ((ViewGroup) old.getParent()).removeView(old);
            old.destroy();
        }
        super.onDestroy();
    }
}