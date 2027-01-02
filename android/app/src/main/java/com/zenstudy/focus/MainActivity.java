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
import android.view.View;
import android.view.ViewTreeObserver;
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
    private android.widget.FrameLayout insetFrame;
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
    private int cachedPaddingBottomForCalibratorDp = 0; // Capped value for calibrator (prevents IME misdetection).
    private boolean hasCachedInsets = false;
    // Layout convergence tracking for Xiaomi HyperOS: verify WebView layout viewport
    // matches the padded insetFrame bounds before sending insets to calibrator.
    // Increased to 25 attempts (1250ms) to cover the 1000ms extreme relayout pass
    // on Xiaomi HyperOS with extreme accessibility scaling (fontScale > 2.0).
    private int expectedWebViewHeightPx = 0;
    private int layoutConvergenceAttempts = 0;
    private static final int MAX_LAYOUT_CONVERGENCE_ATTEMPTS = 25;
    private static final long LAYOUT_CONVERGENCE_DELAY_MS = 50;
    // Track whether JS-based viewport convergence check is pending
    private boolean jsConvergenceCheckPending = false;
    // Single global layout listener for convergence checking (prevents duplicate listeners
    // from multiple insets dispatches and onPageFinished calls).
    private ViewTreeObserver.OnGlobalLayoutListener layoutConvergenceListener = null;
    // Observer the convergence listener was registered on. Removed after a successful
    // send (the next insets dispatch re-installs it) and in onDestroy.
    private ViewTreeObserver layoutConvergenceObserver = null;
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
        insetFrame = new android.widget.FrameLayout(this);
        insetFrame.setBackgroundColor(0xFF000000);
        insetFrame.setClipToPadding(true);
        // Register insets listener BEFORE setContentView so the initial dispatch is caught.
        // Ensure insetFrame fills the window so its padding constrains the WebView layout viewport.
        insetFrame.setLayoutParams(new android.widget.FrameLayout.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                android.view.ViewGroup.LayoutParams.MATCH_PARENT));
        // CRITICAL: Disable fitsSystemWindows on insetFrame so it doesn't consume insets itself.
        // The listener will handle insets by applying padding to insetFrame.
        insetFrame.setFitsSystemWindows(false);
        ViewCompat.setOnApplyWindowInsetsListener(insetFrame, (v, windowInsets) -> {
            // Android 15 (API 35) edge-to-edge, enforced for targetSdk 35+: on real
            // devices (incl. Xiaomi/HyperOS) WindowInsetsCompat.Type.systemBars()
            // (= statusBars | navigationBars | captionBar | systemOverlays) is the
            // authoritative source for every system-bar edge. We read systemBars()
            // first, then union each edge with the individual masks (statusBars,
            // navigationBars, displayCutout, mandatorySystemGestures) so a device that
            // misreports navigationBars.bottom through only systemBars(), or only through
            // navigationBars(), still gets full bottom clearance. captionBar is
            // included in systemBars() for desktop windowing; on phones it is 0.
            // mandatorySystemGestures.left/.right are back-gesture zones, NOT bar
            // widths, so they stay excluded from side padding. Display cutout is
            // unioned per-edge so punch-hole / dynamic island edges are covered.
            // We never zero systemBars via setInsets() (that would re-advertise
            // insets to the WebView and double-count in CSS); CONSUMED is returned.
            if (windowInsets == null) return WindowInsetsCompat.CONSUMED;
            Insets systemBars = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars());
            Insets statusBars = windowInsets.getInsets(WindowInsetsCompat.Type.statusBars());
            Insets displayCutout = windowInsets.getInsets(WindowInsetsCompat.Type.displayCutout());
            Insets navigationBars = windowInsets.getInsets(WindowInsetsCompat.Type.navigationBars());
            Insets mandatorySystemGestures = windowInsets.getInsets(WindowInsetsCompat.Type.mandatorySystemGestures());
            Insets ime = windowInsets.getInsets(WindowInsetsCompat.Type.ime());
            float density = getResources().getDisplayMetrics().density;
            // Top: status bar height from systemBars.top (includes captionBar on
            // Android 15 desktop windowing), widened by a taller punch-hole/dynamic
            // cutout when present. Null-safety: getInsets() never returns null, but
            // clamp negatives anyway.
            int paddingTop = Math.max(0,
                    Math.max(Math.max(systemBars.top, statusBars.top), displayCutout.top));
            // Bottom: 3-button nav bar (systemBars.bottom includes navigationBars.bottom
            // on Android 15), unioned with navigationBars.bottom and the bottom cutout
            // for Xiaomi HyperOS builds where the nav bar reports through only one of
            // the two types. CRITICAL FIX: Also union with mandatorySystemGestures.bottom
            // for Xiaomi 3-button nav where the gesture handle is physically part of the
            // nav bar (not a separate gesture handle). This prevents under-reporting of
            // the true nav bar height which caused calibrator/geometry mismatch:
            // floating pill overlap ('Studios (10)') and clipped bottom cards.
            int rawNavBottom = Math.max(0,
                    Math.max(Math.max(systemBars.bottom, navigationBars.bottom),
                            Math.max(displayCutout.bottom, mandatorySystemGestures.bottom)));
            // Sides: landscape 3-button nav bar and side cutouts. Union both systemBars
            // and navigationBars so HyperOS side-edge reports are covered.
            int paddingLeft = Math.max(0, Math.max(systemBars.left, displayCutout.left));
            int paddingRight = Math.max(0, Math.max(systemBars.right, displayCutout.right));
            paddingLeft = Math.max(paddingLeft, navigationBars.left);
            paddingRight = Math.max(paddingRight, navigationBars.right);

            // Xiaomi/HyperOS identification — must be computed BEFORE gesture nav logic
            // because isXiaomi is used to correct broken 3-button nav detection on HyperOS.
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

            boolean hasGestureHandle = mandatorySystemGestures.bottom > 0;
            boolean hasVisibleNavBar = navigationBars.bottom > 0 || systemBars.bottom > 0;
            boolean bothInsetTypesPositive = hasVisibleNavBar && hasGestureHandle;
            // Gesture nav: handle present, no visible bar. When BOTH report > 0 it is
            // 3-button nav (gesture mode reports navigationBars/systemBars bottom == 0).
            boolean isGestureNav = hasGestureHandle && !hasVisibleNavBar;
            if (bothInsetTypesPositive) isGestureNav = false;
            // Xiaomi HyperOS fix: 3-button nav may report 0 in systemBars/navigationBars
            // but still have a gesture handle (mandatorySystemGestures). In this case
            // isGestureNav would be incorrectly true. Detect by checking if the reported
            // nav bar from systemBars/navigationBars is 0 or implausibly small (< 80dp)
            // while a gesture handle exists — this indicates broken 3-button nav detection.
            int reportedNavBarDp = Math.round(Math.max(navigationBars.bottom, systemBars.bottom) / density);
            if (isXiaomi && hasGestureHandle && !hasVisibleNavBar && (reportedNavBarDp == 0 || reportedNavBarDp < 80)) {
                isGestureNav = false;
            }
            // ADDITIONAL XIAOMI FIX: On Android 15 (API 35), Xiaomi HyperOS may report
            // navigationBars.bottom > 0 but systemBars.bottom == 0 (or vice versa) for
            // 3-button nav. Union the two to get the true nav bar height for detection.
            int unionNavBarBottom = Math.max(navigationBars.bottom, systemBars.bottom);
            int unionNavBarDp = Math.round(unionNavBarBottom / density);
            // If union reports a plausible 3-button nav height (80-300dp) but gesture handle
            // also exists, treat as 3-button nav on Xiaomi (gesture handle is phantom).
            if (isXiaomi && hasGestureHandle && unionNavBarDp >= 80 && unionNavBarDp <= 300) {
                isGestureNav = false;
            }

            // DEFENSIVE: On Xiaomi Android 15, also check if systemBars.bottom reports
            // a plausible 3-button nav height but navigationBars.bottom is 0 (split reporting).
            // Use the MAX of systemBars and navigationBars for all subsequent nav bar logic.
            int effectiveNavBarBottom = Math.max(systemBars.bottom, navigationBars.bottom);
            int effectiveNavBarDp = Math.round(effectiveNavBarBottom / density);
            // Track Xiaomi broken 3-button nav BEFORE overriding reportedNavBarDp.
            // Broken 3-button nav: gesture handle present, no visible nav bar, and
            // reported nav bar is 0 or implausibly small (< 80dp). This includes the
            // zero-report case caught by the Xiaomi fix above.
            // ALSO handle case where visible nav bar exists but reported height is implausibly
            // small for 3-button nav (< 80dp) on Xiaomi — indicates gesture handle height
            // mistakenly reported as nav bar height.
            boolean isXiaomiBroken3ButtonNavPreUnion = isXiaomi && hasGestureHandle && !hasVisibleNavBar
                    && (reportedNavBarDp == 0 || reportedNavBarDp < 80);
            boolean isXiaomiImplausibleNavBar = isXiaomi && !isGestureNav && hasVisibleNavBar
                    && reportedNavBarDp > 0 && reportedNavBarDp < 80;
            // Override reportedNavBarDp with the effective (union) value for floor logic
            reportedNavBarDp = effectiveNavBarDp;
            // Ensure rawNavBottom uses the effective nav bar height (not just systemBars.bottom)
            rawNavBottom = Math.max(rawNavBottom, effectiveNavBarBottom);
            // PRESERVE truly raw reported nav bar height (NO floors, NO caps) for calibrator.
            // The calibrator's floor detection logic (total failure: actualNavBottom===0,
            // partial failure: actualNavBottom<200) depends on receiving the unmodified
            // reported value. Native padding uses floored values; calibrator gets raw.
            // FIXED: rawNavBottom NOW INCLUDES mandatorySystemGestures.bottom at the source
            // (see rawNavBottom calculation above) for Xiaomi 3-button nav where the gesture
            // handle is physically part of the nav bar. trulyRawNavBottom uses rawNavBottom
            // (which already includes the gesture handle portion) so the calibrator receives
            // the true total nav bar height. This prevents inflow clearance miscalculation
            // and floating pill overlap ('Studios (10)') and clipped bottom cards.
            int trulyRawNavBottom = rawNavBottom;
            // Track whether a defensive floor was applied so we can send uncapped padding
            // to the calibrator for accurate floor/accessibility detection.
            boolean floorApplied = false;

            // Xiaomi HyperOS large-font/accessibility detection: fontScale > 1.3 indicates
            // enlarged UI where 3-button nav bar can exceed 300dp. Use this to raise the
            // defensive floor so native padding matches the real nav bar height, preventing
            // content clipping and floating pill overlap on real devices.
            float fontScale = getResources().getConfiguration().fontScale;
            boolean isXiaomiLargeFont = isXiaomi && fontScale > 1.3f;

            // Detect broken 3-button nav reporting on Xiaomi: system reports zero or
            // an implausibly small nav bar height (< 80dp) while gesture handle exists
            // and no visible nav bar. This indicates split/broken reporting (e.g.,
            // systemBars.bottom = status bar only, navigationBars.bottom = 0).
            // ALSO detect implausibly small reported nav bar on 3-button nav where
            // visible nav bar exists but height is < 80dp (gestue handle mistaken for nav bar).
            // Use the pre-union flag captured before reportedNavBarDp was overridden.
            boolean isXiaomiBroken3ButtonNav = isXiaomiBroken3ButtonNavPreUnion || isXiaomiImplausibleNavBar;

            // Defensive floors apply on total detection failure (reported == 0) OR
            // on Xiaomi broken 3-button nav reporting (reported >= 0 but < 80dp).
            // UNCONDITIONAL floors (the previous 200dp status / 200dp Xiaomi nav /
            // 100dp nav applied on top of real reports) crushed the WebView layout
            // viewport by up to ~400dp on Xiaomi Android 15: bottom cards clipped
            // under the nav bar and SovereignInsetsCalibrator misread the inflated
            // paddingBottom as an open keyboard, shifting the floating Studios pill
            // up over in-flow content. A real reported inset is always honoured as-is;
            // the floor exists solely so a build that reports nothing (or reports a
            // broken value on Xiaomi 3-button nav) still clears the bars.
            if (paddingTop == 0) {
                int minStatusBarDp = 200;
                paddingTop = Math.round(minStatusBarDp * density);
            }
            int navBottom = rawNavBottom;
            boolean isTotalOrBrokenFailure = (rawNavBottom == 0) || isXiaomiBroken3ButtonNav;
            if (isTotalOrBrokenFailure) {
                int minNavDp = isGestureNav ? 32 : 100;
                navBottom = Math.round(minNavDp * density);
            }
            // HARD CEILING FOR NATIVE PADDING (Xiaomi HyperOS Android 15 fix):
            // If the reported nav bar exceeds a plausible physical maximum (300dp),
            // cap the native FrameLayout padding to prevent WebView viewport destruction
            // (crushed bottom cards, floating Studios pill/FAB overlap). The calibrator
            // receives the CAPPED native padding (paddingBottomDp) for POSITIONING
            // (extraClearance = actualNavBottom - nativePaddingBottom). The truly raw
            // nav bar height (trulyRawNavBottomDp) is sent separately for tall nav bar
            // detection (isTallNavBar = actualNavBottom > 350) and Xiaomi floor detection,
            // so capping here never hides a genuinely tall nav bar from the calibrator.
            int maxNativeNavBottomPx = Math.round(300 * density);
            if (navBottom > maxNativeNavBottomPx) {
                navBottom = maxNativeNavBottomPx;
            }
            // paddingBottom for native FrameLayout padding (capped at 300dp, includes IME).
            int paddingBottom = Math.max(navBottom, ime.bottom);

            if (isXiaomi && !isGestureNav) {
                // Total detection failure: reported 0dp ONLY. Any real report
                // (including 36-47dp 3-button nav bars measured at density >= 3.0
                // on Xiaomi HyperOS Android 15) is honoured as-is: a phantom
                // "< 48dp implies broken detection" floor inflated native padding
                // to 200dp on real devices, crushing the WebView viewport and
                // producing the black band, clipped bottom cards and drifted
                // Studios pill/FAB geometry.
                // ALSO handle broken 3-button nav reporting: zero or implausibly
                // small reported nav bar (< 80dp) with gesture handle present.
                // ALSO handle implausibly small reported nav bar on 3-button nav
                // where visible nav bar exists but height is < 80dp.
                // For broken reporting, use a smaller floor (150dp / 200dp large font)
                // since we know a nav bar exists (gesture handle present) — the 200/300dp
                // total-failure floor creates a large gap between viewport and real nav bar
                // that lets the FAB/Studios pill render into the system nav bar area.
                // True total failure (no gesture handle, reported 0) uses 200/300 floor.
                if (isXiaomiBroken3ButtonNavPreUnion || isXiaomiImplausibleNavBar || reportedNavBarDp == 0) {
                    int absoluteMinNavDp;
                    boolean isBrokenReporting = isXiaomiBroken3ButtonNavPreUnion || isXiaomiImplausibleNavBar;
                    if (isBrokenReporting) {
                        // Broken 3-button nav: gesture handle present but reported height < 80dp
                        // (including zero). Real 3-button nav on Xiaomi is typically 48-126dp.
                        // Use 130dp floor (covers max typical 126dp + small margin) to avoid excessive gap.
                        // Large font: 180dp.
                        absoluteMinNavDp = 130;
                        if (isXiaomiLargeFont) absoluteMinNavDp = 180;
                    } else {
                        // True total detection failure: reported 0dp with no gesture handle.
                        absoluteMinNavDp = 200;
                        if (isXiaomiLargeFont) absoluteMinNavDp = 300;
                    }
                    int absoluteMinNavPx = Math.round(absoluteMinNavDp * density);
                    if (navBottom < absoluteMinNavPx) navBottom = absoluteMinNavPx;
                    // Also floor rawNavBottom for calibrator dock math so floating stack
                    // positions match the native viewport padding. Without this, calibrator
                    // receives under-reported value (e.g. gesture handle ~32dp) while native
                    // padding uses floor, causing Studios pill/FAB overlap with content.
                    // For broken reporting, send the FLOORED value to calibrator so its
                    // navBarExcess calculation (actualNavBottom - nativePaddingBottom) can
                    // correctly account for native padding exceeding real nav bar height.
                    rawNavBottom = Math.max(rawNavBottom, absoluteMinNavPx);
                    // CRITICAL FIX: trulyRawNavBottom MUST remain the TRULY raw reported
                    // nav bar height (NO floors, NO caps) for calibrator floor detection.
                    // The calibrator's isXiaomiTotalFailureFloor (actualNavBottom === 0) and
                    // isXiaomiPartialFailureFloor (actualNavBottom > 0 && < 200) logic depends
                    // on receiving the unmodified reported value. Flooring it here to 130/200dp
                    // would hide the real under-reporting from the calibrator, causing wrong
                    // extraClearance and inflowClearance calculations -> floating pill overlap
                    // ('Studios (10)') and clipped bottom cards on Xiaomi Android 15.
                    // ONLY rawNavBottom (used for dock math) and navBottom (native padding)
                    // receive the floor; trulyRawNavBottom stays raw.
                    floorApplied = true;
                }
                // Real reported 3-button nav bar heights (typically 48-126dp on Xiaomi
                // Android 15) are honoured as-is: the 200dp partial-failure floor that
                // used to run here inflated native padding by up to ~150dp on every
                // launch, crushing the WebView viewport into a black band above the
                // nav bar (bottom cards looked clipped) and pushing the Studios pill /
                // FAB geometry out of sync on compressed viewports. The absolute floor
                // above exists solely for total detection failure (reported 0dp) OR
                // broken 3-button nav reporting (reported > 0 but < 80dp);
                paddingBottom = Math.max(navBottom, ime.bottom);
            }

            // rawNavBottomDp = effective nav bar height for calibrator dock math.
            // Includes defensive floors for Xiaomi under-reporting (total/partial failure)
            // so floating stack positions match the native viewport padding. Capped for
            // over-reporting to prevent IME misdetection.
            int rawNavBottomDp = Math.round(rawNavBottom / density);
            // trulyRawNavBottomDp = TRULY raw reported nav bar height (NO floors, NO caps).
            // Sent to calibrator as param 2 (bottom) for floor detection logic.
            int trulyRawNavBottomDp = Math.round(trulyRawNavBottom / density);

            v.setPadding(paddingLeft, paddingTop, paddingRight, paddingBottom);
            // Parent FrameLayout padding shrinks the WebView; nothing to clip inside it.
            // Explicitly request layout on both the insetFrame and WebView to ensure
            // the WebView relayouts correctly when padding changes (critical on Xiaomi HyperOS
            // where FrameLayout padding changes may not automatically trigger WebView relayout).
            v.requestLayout();
            webView.requestLayout();
            // Defense in depth: force WebView to relayout its content viewport after native
            // padding changes. This ensures the WebView's layout viewport matches the padded
            // FrameLayout bounds exactly, preventing content overlap with system bars.
            webView.post(() -> {
                if (webView != null && !isDestroyed()) {
                    webView.requestLayout();
                    webView.invalidate();
                }
            });
            // EXTRA DEFENSE FOR XIAOMI ANDROID 15: Force a second relayout pass after a short
            // delay to handle cases where the first relayout doesn't fully propagate due to
            // HyperOS rendering pipeline quirks. Also force a layout on the decor view.
            webView.postDelayed(() -> {
                if (webView != null && !isDestroyed()) {
                    webView.requestLayout();
                    webView.invalidate();
                    getWindow().getDecorView().requestLayout();
                }
            }, 16); // ~1 frame at 60Hz
            // THIRD RELAYOUT PASS (XIAOMI HYPEROS ANDROID 15): On some HyperOS builds the
            // WebView layout viewport still hasn't converged after two passes. A 100ms delay
            // covers the next Choreographer frame batch and ensures the layout viewport
            // matches the native parent padding exactly, eliminating floating pill overlap
            // ('Studios (10)') and clipped bottom cards on real devices.
            webView.postDelayed(() -> {
                if (webView != null && !isDestroyed()) {
                    webView.requestLayout();
                    webView.invalidate();
                    getWindow().getDecorView().requestLayout();
                    insetFrame.requestLayout();
                }
            }, 100);

            // FIFTH RELAYOUT PASS (XIAOMI HYPEROS ANDROID 15 EXTREME): On Xiaomi 15
            // HyperOS with extreme accessibility scaling (fontScale > 2.0), the rendering
            // pipeline may require additional frame batches beyond 500ms to fully propagate
            // FrameLayout padding changes to the WebView's internal layout viewport.
            // A 1000ms delay ensures convergence even under extreme scaling.
            webView.postDelayed(() -> {
                if (webView != null && !isDestroyed()) {
                    webView.requestLayout();
                    webView.invalidate();
                    getWindow().getDecorView().requestLayout();
                    insetFrame.requestLayout();
                    android.view.ViewGroup.LayoutParams lp = webView.getLayoutParams();
                    if (lp != null) {
                        webView.setLayoutParams(new android.widget.FrameLayout.LayoutParams(
                                android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                                android.view.ViewGroup.LayoutParams.MATCH_PARENT));
                    }
                    // CRITICAL: After the final extreme relayout pass, verify convergence
                    // and re-send insets to calibrator with the now-stable viewport.
                    // Reset convergence state to ensure a fresh check with the final viewport.
                    layoutConvergenceAttempts = 0;
                    jsConvergenceCheckPending = false;
                    verifyLayoutConvergenceAndSendInsets(cachedPaddingTopDp, cachedRawNavBottomDp,
                            cachedPaddingLeftDp, cachedPaddingRightDp, cachedPaddingBottomDp);
                }
            }, 1000);

            // Convert physical pixels to dp for JS calibrator (CSS px == Android dp in WebView).
            // navBottomDp = floored value (includes all defensive floors) for content clearance (body padding).
            // rawNavBottomDp = effective nav bar height for calibrator dock math (includes floors for
            // Xiaomi under-reporting, capped for over-reporting) so floating stack positions match
            // native viewport padding.
            // trulyRawNavBottomDp = TRULY raw reported nav bar height (NO floors, NO caps) for calibrator floor detection.
            // paddingBottomDp = CAPPED native padding bottom (max 300dp) — sent to calibrator for POSITIONING
            // floating stack (extraClearance = actualNavBottom - paddingBottom). This MUST match the native
            // FrameLayout padding so the calibrator computes correct clearance when real nav bar > capped padding.
            int paddingTopDp = Math.round(paddingTop / density);
            int navBottomDp = Math.round(navBottom / density);
            int paddingLeftDp = Math.round(paddingLeft / density);
            int paddingRightDp = Math.round(paddingRight / density);
            int paddingBottomDp = Math.round(paddingBottom / density); // CAPPED native padding (matches FrameLayout)

            // Cache for re-send on page load (calibrator may not exist during initial dispatch).
            cachedPaddingTopDp = paddingTopDp;
            cachedNavBottomDp = navBottomDp; // Floored nav height for content clearance (body padding).
            cachedRawNavBottomDp = trulyRawNavBottomDp; // TRULY raw reported nav height for calibrator floor detection.
            cachedPaddingLeftDp = paddingLeftDp;
            cachedPaddingRightDp = paddingRightDp;
            cachedPaddingBottomDp = paddingBottomDp; // CAPPED native padding for calibrator POSITIONING (matches FrameLayout).
            hasCachedInsets = true;

            // Calculate expected WebView height after padding is applied.
            // insetFrame height = window height - status bar - nav bar (system bars).
            // WebView should match insetFrame's padded bounds exactly.
            int windowHeightPx = getWindow().getDecorView().getHeight();
            if (windowHeightPx == 0) {
                windowHeightPx = getResources().getDisplayMetrics().heightPixels;
            }
            expectedWebViewHeightPx = windowHeightPx - paddingTop - paddingBottom;
            layoutConvergenceAttempts = 0;
            jsConvergenceCheckPending = false;

            // Verify layout convergence before sending insets to calibrator.
            // On Xiaomi HyperOS, FrameLayout padding changes may not immediately
            // propagate to WebView's layout viewport. We poll until convergence.
            verifyLayoutConvergenceAndSendInsets(paddingTopDp, trulyRawNavBottomDp, paddingLeftDp, paddingRightDp, paddingBottomDp);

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

        // CRITICAL FIX FOR XIAOMI ANDROID 15: Disable fitsSystemWindows on the
        // content parent BEFORE setContentView() so the initial insets dispatch
        // flows correctly to insetFrame. If we wait until after setContentView,
        // the initial dispatch runs with contentParent.fitsSystemWindows=true (AppCompat
        // default), causing it to consume insets and apply padding to itself. Our
        // insetFrame then gets laid out within those already-reduced bounds, and the
        // WebView viewport ends up too small (clipped bottom cards) or the insets
        // listener never receives the correct values (floating pill overlap).
        View contentParent = findViewById(android.R.id.content);
        if (contentParent != null) {
            contentParent.setFitsSystemWindows(false);
            contentParent.setPadding(0, 0, 0, 0);
        }
        
        // Also disable fitsSystemWindows on the decor view to ensure insets
        // flow to our insetFrame listener.
        getWindow().getDecorView().setFitsSystemWindows(false);

        // ADDITIONAL XIAOMI HYPEROS FIX: Disable fitsSystemWindows on the content
        // parent's parent (the internal AppCompat content frame) as well, since
        // the initial insets dispatch may target that intermediate view before
        // reaching our insetFrame. This prevents double-consumption of insets
        // on HyperOS where the view hierarchy can have multiple fitsSystemWindows
        // layers between the decor view and our insetFrame.
        View contentParentParent = contentParent != null ? (View) contentParent.getParent() : null;
        if (contentParentParent != null) {
            contentParentParent.setFitsSystemWindows(false);
            contentParentParent.setPadding(0, 0, 0, 0);
        }

        insetFrame.addView(webView, new android.widget.FrameLayout.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                android.view.ViewGroup.LayoutParams.MATCH_PARENT));
        setContentView(insetFrame);

        // CRITICAL: Re-apply fitsSystemWindows=false and zero padding on contentParent
        // AFTER setContentView as well, because the view hierarchy may have been
        // restructured. This ensures the contentParent never consumes insets on
        // Xiaomi HyperOS where the initial dispatch timing can vary.
        View contentParentAfter = findViewById(android.R.id.content);
        if (contentParentAfter != null) {
            contentParentAfter.setFitsSystemWindows(false);
            contentParentAfter.setPadding(0, 0, 0, 0);
        }
        // Also re-disable fitsSystemWindows on the content parent's parent after
        // setContentView, as the view hierarchy restructuring may have recreated it.
        View contentParentParentAfter = contentParentAfter != null ? (View) contentParentAfter.getParent() : null;
        if (contentParentParentAfter != null) {
            contentParentParentAfter.setFitsSystemWindows(false);
            contentParentParentAfter.setPadding(0, 0, 0, 0);
        }

        // Ensure insetFrame fills the window (layout params set before setContentView
        // are respected, but re-apply as defense against Xiaomi HyperOS quirks).
        insetFrame.setLayoutParams(new android.widget.FrameLayout.LayoutParams(
                android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                android.view.ViewGroup.LayoutParams.MATCH_PARENT));

        // IMMEDIATE RELAYOUT: Force a layout pass now that contentParent has
        // fitsSystemWindows=false and zero padding, so insetFrame gets full window bounds.
        insetFrame.requestLayout();
        webView.requestLayout();
        contentParent.requestLayout();

        // Force a full insets re-dispatch now that the view hierarchy is correct.
        // This ensures insetFrame's listener receives the authoritative insets
        // (WindowInsetsCompat.Type.systemBars() union) and applies native padding.
        ViewCompat.requestApplyInsets(getWindow().getDecorView());
        ViewCompat.requestApplyInsets(insetFrame);
        insetFrame.requestLayout();
        webView.requestLayout();
        // ADDITIONAL XIAOMI ANDROID 15 FIX: Force a second insets dispatch after
        // a short delay to handle cases where the first dispatch doesn't fully
        // propagate due to HyperOS rendering pipeline quirks.
        webView.postDelayed(() -> {
            if (webView != null && !isDestroyed()) {
                ViewCompat.requestApplyInsets(getWindow().getDecorView());
                ViewCompat.requestApplyInsets(insetFrame);
                insetFrame.requestLayout();
                webView.requestLayout();
            }
        }, 16);
        // Defense in depth: post an additional WebView relayout to ensure the layout
        // viewport is correctly sized after the insets re-dispatch completes.
        webView.post(() -> {
            if (webView != null && !isDestroyed()) {
                webView.requestLayout();
                webView.invalidate();
            }
        });
        // THIRD RELAYOUT PASS (XIAOMI HYPEROS ANDROID 15): Matches the insets listener's
        // third pass to guarantee WebView layout viewport convergence after the initial
        // insets re-dispatch. Prevents floating pill overlap and clipped bottom cards.
        webView.postDelayed(() -> {
            if (webView != null && !isDestroyed()) {
                webView.requestLayout();
                webView.invalidate();
                getWindow().getDecorView().requestLayout();
                insetFrame.requestLayout();
            }
        }, 100);

        // FOURTH RELAYOUT PASS (XIAOMI HYPEROS ANDROID 15 EXTENDED): Mirrors the insets
        // listener's 500ms extended pass to handle delayed viewport convergence after the
        // initial insets re-dispatch on HyperOS with accessibility scaling.
        webView.postDelayed(() -> {
            if (webView != null && !isDestroyed()) {
                webView.requestLayout();
                webView.invalidate();
                getWindow().getDecorView().requestLayout();
                insetFrame.requestLayout();
                android.view.ViewGroup.LayoutParams lp = webView.getLayoutParams();
                if (lp != null) {
                    webView.setLayoutParams(new android.widget.FrameLayout.LayoutParams(
                            android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                            android.view.ViewGroup.LayoutParams.MATCH_PARENT));
                }
            }
        }, 500);

        // FIFTH RELAYOUT PASS (XIAOMI HYPEROS ANDROID 15 EXTREME): Mirrors the insets
        // listener's 1000ms extreme pass for convergence under extreme accessibility scaling.
        webView.postDelayed(() -> {
            if (webView != null && !isDestroyed()) {
                webView.requestLayout();
                webView.invalidate();
                getWindow().getDecorView().requestLayout();
                insetFrame.requestLayout();
                android.view.ViewGroup.LayoutParams lp = webView.getLayoutParams();
                if (lp != null) {
                    webView.setLayoutParams(new android.widget.FrameLayout.LayoutParams(
                            android.view.ViewGroup.LayoutParams.MATCH_PARENT,
                            android.view.ViewGroup.LayoutParams.MATCH_PARENT));
                }
                // CRITICAL: After the final extreme relayout pass, verify convergence
                // and re-send insets to calibrator with the now-stable viewport.
                if (hasCachedInsets) {
                    // Reset convergence state to ensure a fresh check with the final viewport.
                    layoutConvergenceAttempts = 0;
                    jsConvergenceCheckPending = false;
                    verifyLayoutConvergenceAndSendInsets(cachedPaddingTopDp, cachedRawNavBottomDp,
                            cachedPaddingLeftDp, cachedPaddingRightDp, cachedPaddingBottomDp);
                }
            }
        }, 1000);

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
            // Use layout convergence verification to ensure WebView viewport is stable.
            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (hasCachedInsets && view != null && !isDestroyed()) {
                    // Recalculate expected height for current padding.
                    // Use cachedNavBottomDp (capped native navBottom) for layout convergence
                    // since native FrameLayout padding is capped at 300dp.
                    // cachedPaddingBottomDp is CAPPED native padding (matches FrameLayout) for calibrator POSITIONING.
                    int windowHeightPx = getWindow().getDecorView().getHeight();
                    if (windowHeightPx == 0) {
                        windowHeightPx = getResources().getDisplayMetrics().heightPixels;
                    }
                    // We need the current padding values. Use cached dp values converted back to px.
                    float density = getResources().getDisplayMetrics().density;
                    int paddingTopPx = Math.round(cachedPaddingTopDp * density);
                    // Use capped navBottom for native padding height (IME typically 0 at initial load).
                    int paddingBottomPx = Math.round(cachedNavBottomDp * density);
                    expectedWebViewHeightPx = windowHeightPx - paddingTopPx - paddingBottomPx;
                    layoutConvergenceAttempts = 0;
                    // Pass CAPPED cachedPaddingBottomDp to calibrator for POSITIONING (matches FrameLayout).
                    verifyLayoutConvergenceAndSendInsets(cachedPaddingTopDp, cachedRawNavBottomDp,
                            cachedPaddingLeftDp, cachedPaddingRightDp, cachedPaddingBottomDp);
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

    /** Verifies that the WebView layout viewport has converged to match the padded
     * insetFrame bounds before sending insets to the calibrator. On Xiaomi HyperOS,
     * FrameLayout padding changes may not immediately propagate to WebView's internal
     * layout viewport. This method polls both the Android View measured height AND
     * the web content's document.documentElement.clientHeight until both match
     * the expected height (within a small tolerance) or max attempts are reached. */
    private void verifyLayoutConvergenceAndSendInsets(final int paddingTopDp,
            final int trulyRawNavBottomDp, final int paddingLeftDp,
            final int paddingRightDp, final int paddingBottomDp) {
        if (webView == null || isDestroyed()) return;

        // Install a single global layout listener if not already installed. Once
        // installed it stays until a successful send removes it (the next insets
        // dispatch re-installs it), so there are never duplicate listeners
        // issuing conflicting calibrator updates. CRITICAL XIAOMI FIX: the listener
        // must read the CURRENT cached insets (updated on every insets dispatch),
        // never the closure-captured parameters. A closure capturing the first
        // dispatch's values re-sent STALE geometry on every later layout pass,
        // reproducing the floating Studios-pill overlap and clipped bottom cards
        // on Xiaomi Android 15.
        if (layoutConvergenceListener == null) {
            layoutConvergenceListener = new ViewTreeObserver.OnGlobalLayoutListener() {
                @Override
                public void onGlobalLayout() {
                    if (webView == null || isDestroyed()) return;
                    checkLayoutConvergenceAndSend(cachedPaddingTopDp, cachedRawNavBottomDp,
                            cachedPaddingLeftDp, cachedPaddingRightDp, cachedPaddingBottomDp);
                }
            };
            ViewTreeObserver observer = webView.getViewTreeObserver();
            if (observer.isAlive()) {
                layoutConvergenceObserver = observer;
                observer.addOnGlobalLayoutListener(layoutConvergenceListener);
            } else {
                // Observer not alive yet, fall back to immediate check
                checkLayoutConvergenceAndSend(paddingTopDp, trulyRawNavBottomDp,
                        paddingLeftDp, paddingRightDp, paddingBottomDp);
            }
        } else {
            // Listener already installed; trigger an immediate check with current values.
            checkLayoutConvergenceAndSend(paddingTopDp, trulyRawNavBottomDp,
                    paddingLeftDp, paddingRightDp, paddingBottomDp);
        }
    }

    /** Removes the global layout convergence listener. Called after the calibrator
     * has received the insets (converged or max attempts), so the listener cannot
     * re-send geometry on every subsequent layout pass for the app's lifetime.
     * The next insets dispatch re-installs it. */
    private void removeLayoutConvergenceListener() {
        if (layoutConvergenceListener != null) {
            ViewTreeObserver observer = layoutConvergenceObserver != null
                    ? layoutConvergenceObserver
                    : (webView != null ? webView.getViewTreeObserver() : null);
            if (observer != null && observer.isAlive()) {
                observer.removeOnGlobalLayoutListener(layoutConvergenceListener);
            }
            layoutConvergenceListener = null;
            layoutConvergenceObserver = null;
        }
    }

    private void checkLayoutConvergenceAndSend(int paddingTopDp, int trulyRawNavBottomDp,
            int paddingLeftDp, int paddingRightDp, int paddingBottomDp) {
        if (webView == null || isDestroyed()) return;

        int measuredHeight = webView.getMeasuredHeight();
        int tolerancePx = (int) (getResources().getDisplayMetrics().density * 4); // 4dp tolerance

        if (expectedWebViewHeightPx > 0 &&
                Math.abs(measuredHeight - expectedWebViewHeightPx) <= tolerancePx) {
            // Android View height converged. Now verify web content layout viewport (clientHeight)
            // via JavaScript to ensure the calibrator receives correct viewport dimensions.
            if (!jsConvergenceCheckPending) {
                jsConvergenceCheckPending = true;
                verifyJsViewportConvergenceAndSend(paddingTopDp, trulyRawNavBottomDp,
                        paddingLeftDp, paddingRightDp, paddingBottomDp);
            }
            return;
        }

        layoutConvergenceAttempts++;
        if (layoutConvergenceAttempts < MAX_LAYOUT_CONVERGENCE_ATTEMPTS) {
            // Not converged yet, schedule another check
            webView.postDelayed(() -> {
                if (webView != null && !isDestroyed()) {
                    // Force another layout pass
                    webView.requestLayout();
                    insetFrame.requestLayout();
                    getWindow().getDecorView().requestLayout();
                    checkLayoutConvergenceAndSend(paddingTopDp, trulyRawNavBottomDp,
                            paddingLeftDp, paddingRightDp, paddingBottomDp);
                }
            }, LAYOUT_CONVERGENCE_DELAY_MS);
        } else {
            // Send insets to calibrator using cached values (prevents stale callback issues)
            sendInsetsToCalibrator(cachedPaddingTopDp, cachedRawNavBottomDp,
                    cachedPaddingLeftDp, cachedPaddingRightDp, cachedPaddingBottomDp);
            layoutConvergenceAttempts = 0;
            jsConvergenceCheckPending = false;
            removeLayoutConvergenceListener();
        }
    }

    private void verifyJsViewportConvergenceAndSend(final int paddingTopDp,
            final int trulyRawNavBottomDp, final int paddingLeftDp,
            final int paddingRightDp, final int paddingBottomDp) {
        if (webView == null || isDestroyed()) {
            jsConvergenceCheckPending = false;
            return;
        }
        // Expected viewport height in CSS px (same as dp for WebView)
        float density = getResources().getDisplayMetrics().density;
        final int expectedViewportHeightDp = Math.round(expectedWebViewHeightPx / density);
        final int jsToleranceDp = 8; // 8dp tolerance for web content layout viewport

        webView.evaluateJavascript(
            "(function() { try { return document.documentElement.clientHeight; } catch(e) { return 0; } })()",
            value -> {
                if (webView == null || isDestroyed()) {
                    jsConvergenceCheckPending = false;
                    return;
                }
                int clientHeightDp = 0;
                try {
                    // value is a JSON string like "1234" or "null"
                    String trimmed = value != null ? value.trim() : "0";
                    if (trimmed.startsWith("\"") && trimmed.endsWith("\"")) {
                        trimmed = trimmed.substring(1, trimmed.length() - 1);
                    }
                    clientHeightDp = Integer.parseInt(trimmed);
                } catch (Exception e) {
                    clientHeightDp = 0;
                }

                if (clientHeightDp > 0 &&
                        Math.abs(clientHeightDp - expectedViewportHeightDp) <= jsToleranceDp) {
                    // Web content layout viewport converged! Send insets to calibrator.
                    sendInsetsToCalibrator(cachedPaddingTopDp, cachedRawNavBottomDp,
                            cachedPaddingLeftDp, cachedPaddingRightDp, cachedPaddingBottomDp);
                    layoutConvergenceAttempts = 0;
                    jsConvergenceCheckPending = false;
                    removeLayoutConvergenceListener();
                } else {
                    // Not converged yet, schedule another JS check
                    jsConvergenceCheckPending = false;
                    layoutConvergenceAttempts++;
                    if (layoutConvergenceAttempts < MAX_LAYOUT_CONVERGENCE_ATTEMPTS) {
                        webView.postDelayed(() -> {
                            if (webView != null && !isDestroyed()) {
                                webView.requestLayout();
                                insetFrame.requestLayout();
                                getWindow().getDecorView().requestLayout();
                                checkLayoutConvergenceAndSend(paddingTopDp, trulyRawNavBottomDp,
                                        paddingLeftDp, paddingRightDp, paddingBottomDp);
                            }
                        }, LAYOUT_CONVERGENCE_DELAY_MS);
                    } else {
                        // Max attempts reached, send anyway
                        sendInsetsToCalibrator(cachedPaddingTopDp, cachedRawNavBottomDp,
                                cachedPaddingLeftDp, cachedPaddingRightDp, cachedPaddingBottomDp);
                        layoutConvergenceAttempts = 0;
                        // CRITICAL: clear the pending flag here too. If it stays true,
                        // every later converged layout pass skips the JS viewport check
                        // (guard above) and the calibrator is never refreshed — stale
                        // dock geometry reproduces the floating Studios-pill overlap
                        // and clipped bottom cards on Xiaomi Android 15.
                        jsConvergenceCheckPending = false;
                        removeLayoutConvergenceListener();
                    }
                }
            });
    }

    private void sendInsetsToCalibrator(int paddingTopDp, int trulyRawNavBottomDp,
            int paddingLeftDp, int paddingRightDp, int paddingBottomDp) {
        if (webView == null || isDestroyed()) return;
        String js = "if(window.SovereignInsetsCalibrator) "
                + "window.SovereignInsetsCalibrator.updateInsets("
                + paddingTopDp + "," + trulyRawNavBottomDp + "," + paddingLeftDp + ","
                + paddingRightDp + "," + paddingBottomDp + ");";
        webView.evaluateJavascript(js, null);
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
        // Remove the global layout listener to prevent leaks.
        removeLayoutConvergenceListener();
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