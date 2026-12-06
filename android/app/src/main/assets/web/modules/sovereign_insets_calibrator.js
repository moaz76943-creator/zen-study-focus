/**
 * DEEP FOCUS — SovereignInsetsCalibrator (v610.0.0)
 * Android 15 Edge-to-Edge & Gesture Navigation Insets Calibration Engine.
 * Dynamically updates CSS root variables for status bar, gesture navigation pill,
 * and camera cutouts on Xiaomi 17T Pro (AMOLED 120Hz/144Hz).
 * Insets arrive as DP (CSS px) from MainActivity. MainActivity pads the WebView's
 * parent FrameLayout with the physical-px insets, so the WebView layout viewport
 * already ends above the system nav bar: this engine pins the safe-area CSS
 * variables to 0px (single owner = native padding) and only publishes the fixed
 * dock reserves the floating layers need above the reduced viewport.
 */
(function (global) {
  'use strict';

  var SovereignInsetsCalibrator = {
    version: '610.0.0',
    currentInsets: {
      top: 0,
      bottom: 0,
      left: 0,
      right: 0,
      paddingBottom: 0
    },

    _hasRealInsets: false,
    _viewportWidth: 0,
    _viewportHeight: 0,

    /** Initializes the calibrator and listener hooks. The native parent padding owns the
         * insets before Android's callback fires, so no CSS fallback inset is needed;
         * the pre-insets CSS is already valid with the 0px-pinned variables.
         */
        init: function () {
           if (!this._hasRealInsets) {
             // Compute initial fallback to match HTML :root fallbacks and design spec.
             // Capsule height is FIXED at 56px (baseCapsuleHeight) — no narrow-screen expansion.
             // white_2100.css controls capsule height via --df-capsule-height with vertical centering.
             // Base clearance = capsuleHeight + 148. HTML fallback clearance = 380px (minimum).
             // NEW LOGIC: Floating stack (Studios pill, FAB) does NOT expand for minimum clearance.
             // Studios pill bottom = capsuleHeight + 20 (8px gap above capsule). FAB = Studios pill + 62.
             // Expansion ONLY happens when IME/keyboard opens (handled at runtime via updateInsets).
             var fallbackCapsuleHeight = 56;
             var baseClearance = fallbackCapsuleHeight + 148;
             var minSafeClearance = 380;
             var fallbackClearance = baseClearance > minSafeClearance ? baseClearance : minSafeClearance;
             // Floating stack positions (no IME expansion in fallback):
             var fallbackStudiosPillBottom = fallbackCapsuleHeight + 20;
             var fallbackFabBottom = fallbackStudiosPillBottom + 62;
             var fallbackScratchpadBottom = Math.round((fallbackStudiosPillBottom + fallbackFabBottom) / 2);
             // Prime currentInsets with viewport-aware fallbacks so onViewportChange doesn't zero them out
             // before real insets arrive from Android.
             var fallbackInsets = {
               top: 24,
               bottom: 120,
               left: 0,
               right: 0,
               paddingBottom: 120
             };
             this.currentInsets = fallbackInsets;
             this.applyCSSVariables(fallbackInsets);
             // Override the computed clearance with viewport-aware fallback, respecting 380px minimum.
             // Floating stack positions use new logic (no expansion for minimum clearance).
             if (typeof document !== 'undefined' && document.documentElement) {
               var root = document.documentElement;
               root.style.setProperty('--df-inflow-bottom', fallbackClearance + 'px', 'important');
               root.style.setProperty('--df-bottom-nav-clearance', fallbackClearance + 'px', 'important');
               root.style.setProperty('--df-capsule-height', fallbackCapsuleHeight + 'px', 'important');
               root.style.setProperty('--df-studios-pill-bottom', fallbackStudiosPillBottom + 'px', 'important');
               root.style.setProperty('--df-fab-bottom', fallbackFabBottom + 'px', 'important');
               root.style.setProperty('--df-scratchpad-bottom', fallbackScratchpadBottom + 'px', 'important');
               root.style.setProperty('--df-float-bottom', fallbackStudiosPillBottom + 'px', 'important');
               root.style.setProperty('--df-studios-pill-right-dock', '12px', 'important');
               root.style.setProperty('--df-scratchpad-left-dock', '24px', 'important');
               }
           }
           if (typeof window !== 'undefined') {
             this._viewportWidth = window.innerWidth || document.documentElement.clientWidth || 360;
             // Prefer layout viewport (clientHeight) for initial measurement on Android WebView edge-to-edge.
             this._viewportHeight = (typeof document !== 'undefined' && document.documentElement.clientHeight > 0)
                 ? document.documentElement.clientHeight
                 : (window.innerHeight || 640);
             window.addEventListener('resize', this.onViewportChange.bind(this));
           }
           return true;
         },

    /** Updates insets received from Android WindowInsetsCompat listener via JavascriptInterface.
     * @param {number} top Top inset in DP (status bar / punch hole)
     * @param {number} bottom Bottom inset in DP (ACTUAL reported nav bar height: 3-button bar or gesture handle, NO defensive floors)
     * @param {number} left Left cutout in DP
     * @param {number} right Right cutout in DP
     * @param {number} paddingBottom WebView padding-bottom in DP (max of floored navBottom and IME)
     */
    updateInsets: function (top, bottom, left, right, paddingBottom) {
      this.currentInsets.top = Math.max(0, parseInt(top, 10) || 0);
      this.currentInsets.bottom = Math.max(0, parseInt(bottom, 10) || 0);
      this.currentInsets.left = Math.max(0, parseInt(left, 10) || 0);
      this.currentInsets.right = Math.max(0, parseInt(right, 10) || 0);
      this.currentInsets.paddingBottom = Math.max(0, parseInt(paddingBottom, 10) || this.currentInsets.bottom);

      // Mark that we've received real insets from Android; prevents init() from overwriting with fallbacks.
      this._hasRealInsets = true;

      this.applyCSSVariables(this.currentInsets);

      if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
        try {
          var evt = new CustomEvent('df-insets-changed', { detail: this.currentInsets });
          window.dispatchEvent(evt);
        } catch (e) {
          // Fallback for older event engines
        }
      }
      return this.currentInsets;
    },

    /**
     /** Computes the app's bottom nav capsule height based on CSS design constants.
      * The capsule is an APP-LEVEL UI element (the 7-tab glass navigation bar).
      * Its height is determined by CSS, NOT by system nav bar insets.
      * System nav bar insets are handled by native parent padding in MainActivity.
      * The capsule uses a fixed height (56px base) controlled by --df-capsule-height.
      * On devices with tall 3-button nav bars (paddingBottom >= 300dp), the viewport
      * is significantly reduced; keep capsule at base height to prevent the
      * floating stack from consuming most of the viewport and overlapping content.
      * @param {Object} insets Current insets (used for viewport width and paddingBottom)
      * @returns {number} Capsule height in px (CSS px == DP in WebView)
      */
     _computeCapsuleHeight: function (insets) {
       // Base capsule height from CSS design: ~56px (button area 44px + 12px vertical padding)
       // This is the height of .bottom-nav-capsule controlled by --df-capsule-height (white_2100.css).
       // The capsule height is FIXED and does not expand for narrow screens.
       // The old assumption that CSS adds padding-block-start on narrow screens is obsolete;
       // white_2100.css uses height: var(--df-capsule-height) with vertical centering via align-items.
       var baseCapsuleHeight = 56;

       // Detect tall system nav bar: paddingBottom >= 300dp indicates 3-button nav bar
       // that reduces the WebView viewport. Keep capsule at base height to compress stack.
       var hasTallNavBar = (insets.paddingBottom || insets.bottom || 0) >= 300;

       // Ensure viewport width is available — insets can arrive before DOMContentLoaded
       // when _viewportWidth is still 0. Read directly from window/document as fallback.
       var vpWidth = this._viewportWidth;
       if (!vpWidth || vpWidth <= 0) {
         vpWidth = (typeof window !== 'undefined' && window.innerWidth) ||
                   (typeof document !== 'undefined' && document.documentElement.clientWidth) ||
                   360;
         this._viewportWidth = vpWidth;
       }

       // Also ensure viewport height is current for capsule height logic (tall nav bar detection).
       var vpHeight = this._viewportHeight;
       if (typeof window !== 'undefined' && window.innerHeight > 0) {
         vpHeight = window.innerHeight;
         this._viewportHeight = vpHeight;
       } else if (typeof document !== 'undefined' && document.documentElement.clientHeight > 0) {
         vpHeight = document.documentElement.clientHeight;
         this._viewportHeight = vpHeight;
       }

       // Capsule height is always the base height (56px). No narrow-screen expansion.
       // The tall nav bar case also uses base height (already the default).
       return baseCapsuleHeight;
     },

    /**
         /** Computes the Studios pill bottom position (above capsule, no overlap).
              * Studios pill height = 48px. Gap between capsule top and Studios pill = 8px.
              * Capsule docked at --df-dock-bottom (12px) from viewport bottom.
              * Base Studios pill bottom = dockGap(12) + capsuleHeight + gap(8) = capsuleHeight + 20.
              * When clearance expands (IME/keyboard), the floating stack moves up with content:
              *   studiosPillBottom = baseStudiosPillBottom + max(0, clearance - baseClearance).
              * @param {number} capsuleHeight Computed capsule height
              * @param {number} bottomNavClearance The computed bottom nav clearance (body padding reserve)
              * @param {number} baseClearance The base clearance without IME (capsuleHeight + 148)
              * @returns {number} Studios pill bottom position in px
              */
             _computeStudiosPillBottom: function (capsuleHeight, bottomNavClearance, baseClearance) {
               // Base position: capsule top (dockGap + capsuleHeight) + 8px gap = capsuleHeight + 20.
               var baseStudiosPillBottom = capsuleHeight + 20;
               // If clearance expanded beyond base (IME), shift floating stack up by the difference.
               var expansion = bottomNavClearance > baseClearance ? bottomNavClearance - baseClearance : 0;
               return baseStudiosPillBottom + expansion;
             },

             /**
              * Computes the FAB bottom position (above Studios pill, no overlap).
              * FAB height = 54px. Gap between Studios pill top and FAB bottom = 8px.
              * FAB bottom = Studios pill bottom + Studios pill height(48) + gap(8) + FAB height(54)? No.
              * Correct: FAB bottom = Studios pill bottom + gap(8) + FAB height(54) = studiosPillBottom + 62.
              * @param {number} studiosPillBottom Studios pill bottom position
              * @returns {number} FAB bottom position in px
              */
             _computeFabBottom: function (studiosPillBottom) {
               // Studios pill bottom + gap(8) + FAB height(54) = studiosPillBottom + 62.
               return studiosPillBottom + 62;
             },

             /**
              * Computes the scratchpad trigger bottom position (below Studios pill, above FAB).
              * Placed midway between Studios pill bottom and FAB bottom to avoid horizontal
              * overlap with Studios pill on narrow screens while keeping it on the left side.
              * @param {number} studiosPillBottom Studios pill bottom position
              * @param {number} fabBottom FAB bottom position
              * @returns {number} Scratchpad trigger bottom position in px
              */
             _computeScratchpadBottom: function (studiosPillBottom, fabBottom) {
               // Midway between Studios pill bottom and FAB bottom
               return Math.round((studiosPillBottom + fabBottom) / 2);
             },

             /** Computes the bottom nav clearance for in-flow content (body padding-bottom).
              * Must clear the highest floating layer (FAB top) + content gap(12px).
              * Stack from viewport bottom:
              *   Capsule: bottom = dockGap(12), height = capsuleHeight, top = 12 + capsuleHeight
              *   Studios pill: bottom = capsule top + 8 = capsuleHeight + 20, height = 48, top = capsuleHeight + 68
              *   FAB: bottom = Studios pill top + 8 = capsuleHeight + 76, height = 54, top = capsuleHeight + 130
              *   Base clearance = FAB top + 12 = capsuleHeight + 142.
              *   (Using 148 for extra 6px safety margin: capsuleHeight + 148)
              * When IME opens, clearance expands to keyboard height; floating stack shifts up.
              * @param {number} capsuleHeight Computed capsule height
              * @param {number} actualNavBottom ACTUAL reported nav bar height (NO defensive floors)
              * @param {number} paddingBottom Floored padding bottom (max of floored navBottom and IME) — this IS the native parent padding-bottom in dp.
              * @returns {number} Bottom nav clearance in px for in-flow content
              */
             _computeBottomNavClearance: function (capsuleHeight, actualNavBottom, paddingBottom) {
                // Base clearance = capsuleHeight + 148 (covers capsule + Studios pill + FAB + gaps).
                var baseClearance = capsuleHeight + 148;

                // Three distinct cases for paddingBottom (native parent padding-bottom in dp):
                // 1. IME open: paddingBottom >> actualNavBottom (keyboard taller than nav bar).
                //    Typical IME: 200-450dp. Non-Xiaomi floor: 100dp (3-button) or 32dp (gesture).
                // 2. Genuinely tall 3-button nav bar (Xiaomi HyperOS large fonts/accessibility):
                //    paddingBottom is large (> 350) AND actualNavBottom is also large (> 200).
                //    The native parent padding ALREADY constrains the WebView viewport above the nav bar.
                //    In-flow clearance only needs to clear the floating stack (capsule + Studios pill + FAB).
                //    Use baseClearance (capsuleHeight + 148) floored at 380px for comfortable spacing.
                // 3. Xiaomi defensive floor: paddingBottom >= 500dp (HyperOS floor) BUT actualNavBottom < 200dp.
                //    The native padding over-reports; use 380px minimum clearance to avoid gap.
                //    No upper bound on paddingBottom to cover extreme accessibility scaling (up to 800dp+).
                var isTallNavBar = paddingBottom > 350 && actualNavBottom > 200;
                var isXiaomiFloor = paddingBottom >= 500 && actualNavBottom < 200;
                var isImeOpen = !isXiaomiFloor && !isTallNavBar && paddingBottom > actualNavBottom + 100;

                var inflowClearance;
                if (isImeOpen) {
                  // Keyboard open: clearance expands to keyboard height (capped at 450dp).
                  inflowClearance = Math.min(paddingBottom, 450);
                } else if (isTallNavBar) {
                  // Genuinely tall nav bar: native parent padding already shrinks WebView viewport.
                  // In-flow clearance only needs to clear floating stack (baseClearance), floored at 380px.
                  inflowClearance = baseClearance;
                } else {
                  // Normal case (gesture nav or standard 3-button) or Xiaomi floor:
                  // use actual nav height (capped at 100dp) + small gap, floored at 380px.
                  inflowClearance = Math.min(actualNavBottom, 100) + 12;
                }

                // Minimum clearance: HTML fallback for --df-inflow-bottom is 380px; enforce as absolute floor.
                // This is the IDEAL clearance for comfortable content spacing. Viewport protection in
                // applyCSSVariables will cap it if the viewport is compressed (e.g. by large native padding).
                return Math.max(baseClearance, inflowClearance, 380);
              },

                        /** Computes the floating stack expansion (Studios pill, FAB shift) for IME AND viewport compression.
                         * The floating stack (capsule, Studios pill, FAB) shifts up when:
                         * 1. IME opens (keyboard taller than nav bar) — existing behavior.
                         * 2. Viewport is compressed by large native parent padding (Xiaomi 3-button with accessibility/large fonts)
                         *    such that inflowClearance is capped below baseClearance. In this case the floating stack
                         *    must shift up to stay above the in-flow content (last card), otherwise it overlaps cards.
                         * @param {number} inflowClearance The computed in-flow clearance (capped)
                         * @param {number} baseClearance The base clearance without IME (capsuleHeight + 148)
                         * @param {number} paddingBottom Native parent padding-bottom in dp (floored, includes IME)
                         * @param {number} actualNavBottom Actual reported nav bar height in dp (NO floors)
                         * @param {number} actualViewportHeight Current WebView layout viewport height in dp
                         * @returns {number} Expansion in px (0 for normal, >0 when IME open or viewport compressed)
                         */
                        _computeFloatingStackExpansion: function (inflowClearance, baseClearance, paddingBottom, actualNavBottom, actualViewportHeight) {
                          // Case 1: IME open — keyboard taller than nav bar, not Xiaomi floor/tall nav bar.
                          var isTallNavBar = paddingBottom > 350 && actualNavBottom > 200;
                          var isXiaomiFloor = paddingBottom >= 500 && actualNavBottom < 200;
                          var isImeOpen = !isXiaomiFloor && !isTallNavBar && paddingBottom > actualNavBottom + 100;

                          if (isImeOpen) {
                            // Keyboard open: floating stack shifts up by the clearance expansion amount.
                            return Math.max(0, inflowClearance - baseClearance);
                          }

                          // Case 2: Viewport compression — native parent padding (e.g. Xiaomi 3-button 500-800dp floor)
                          // shrinks WebView layout viewport so much that inflowClearance is capped below baseClearance.
                          // The floating stack base position assumes inflowClearance >= baseClearance (FAB top = baseClearance - 12).
                          // When inflowClearance < baseClearance, the floating stack would overlap the last in-flow card.
                          // Shift the floating stack up by the deficit so FAB top aligns with inflowClearance.
                          // Only apply when viewport is actually compressed (actualViewportHeight < baseClearance + 200).
                          if (actualViewportHeight > 0 && inflowClearance < baseClearance) {
                            var viewportCompressionDeficit = baseClearance - inflowClearance;
                            // Cap the shift so floating stack doesn't fly off the top of the viewport.
                            // Minimum viewport space for floating stack: must accommodate FAB top at base position.
                            // FAB top = capsuleHeight + 130 (base). Capsule height is available in closure via baseClearance.
                            // baseClearance = capsuleHeight + 148, so capsuleHeight = baseClearance - 148.
                            // FAB top = (baseClearance - 148) + 130 = baseClearance - 18.
                            // To keep FAB fully in viewport, need viewportHeight > FAB top + FAB height(54) = baseClearance + 36.
                            // To keep FAB partially visible (not completely off-screen), need viewportHeight > FAB top = baseClearance - 18.
                            // Use baseClearance - 18 as minimum (FAB top at base position).
                            var minViewportForStack = baseClearance - 18;
                            var maxAllowedShift = Math.max(0, actualViewportHeight - minViewportForStack);
                            return Math.min(viewportCompressionDeficit, maxAllowedShift);
                          }

                          // No expansion for tall nav bar, Xiaomi floor, or normal case.
                          return 0;
                        },

            /** Injects CSS variables onto documentElement with !important to override conflicting rules.
             * Design (Android 15 / Xiaomi edge-to-edge): MainActivity pads the WebView's PARENT
             * FrameLayout with the FLOORED system-bar insets (including defensive floors for Xiaomi
             * HyperOS 3-button nav up to 800dp), so the WebView's layout viewport
             * already ends above the status bar, cutout and 3-button nav bar. Native padding
             * is the single owner of the insets — if CSS re-added them (via --df-safe-top /
             * --df-safe-bottom / --df-webview-padding-bottom) every dock offset and body
             * reserve would double-count, pushing the Studios pill over content and leaving
             * a thick empty band above the nav bar. These variables are therefore pinned to 0px;
             * raw device values remain available to JS via getInsets().
             * --df-bottom-nav-clearance: fixed reserve (dp) that clears the docked bottom capsule
             * plus FAB / Studios pill for in-flow content, measured from the safe content edge.
             * --df-studios-pill-bottom: explicit position for the Studios pill above the capsule.
             * --df-scratchpad-bottom: explicit position for the scratchpad trigger between Studios pill and FAB.
             * --df-fab-bottom: explicit position for the FAB above the Studios pill.
             * Capsule height is DYNAMIC based on actual nav bar insets and viewport width — the system
             * nav bar height is already handled by native parent padding. The capsule is an app-level
             * nav bar that sits just above the viewport bottom (12px dock gap) on both gesture and
             * 3-button navigation. Dock positions derive from this dynamic capsule height.
             */
            applyCSSVariables: function (insets) {
              if (typeof document === 'undefined' || !document.documentElement) return;

              var root = document.documentElement;

              // 0px: the native parent padding already keeps content clear of every bar.
              root.style.setProperty('--df-safe-top', '0px', 'important');
              root.style.setProperty('--df-safe-bottom', '0px', 'important');
              root.style.setProperty('--df-safe-left', '0px', 'important');
              root.style.setProperty('--df-safe-right', '0px', 'important');
              root.style.setProperty('--df-webview-padding-bottom', '0px', 'important');

              // Dynamic capsule height based on actual nav bar insets and viewport width
              var capsuleHeight = this._computeCapsuleHeight(insets);
              root.style.setProperty('--df-capsule-height', capsuleHeight + 'px', 'important');

              // Base clearance (without IME) = capsuleHeight + 148 (covers capsule + Studios pill + FAB + gaps).
              var baseClearance = capsuleHeight + 148;

              // Bottom nav clearance for in-flow content: must clear the highest floating layer
              // (FAB top = fabBottom + FABHeight(54)) + gap(12).
              // Also handle IME: insets.paddingBottom = max(flooredNavBottom, IME height).
              // When keyboard opens, content must clear the keyboard.
              // Xiaomi 3-button nav floor is 600dp; typical IME is 200-500dp.
              // If paddingBottom > 500dp, treat as nav bar floor (not IME) and use fixed minimum.
              // The clearance is additional body padding INSIDE the WebView viewport (which is
              // already reduced by native parent padding). It must always be at least
              // baseClearance to clear the FAB/Studios pill.
              // Pass actual nav height (insets.bottom, NO floors) for non-IME clearance to avoid
              // double-counting the Xiaomi 3-button floor already applied in native parent padding.
              var paddingBottom = insets.paddingBottom || insets.bottom || 120;
              var inflowClearance = this._computeBottomNavClearance(capsuleHeight, insets.bottom, paddingBottom);

              // VIEWPORT PROTECTION: Cap inflow clearance to viewport height minus minimum
              // content area (200px). If native padding (e.g. 800dp Xiaomi floor) makes the
              // viewport very short, an inflow clearance larger than viewport height would push
              // the floating stack (Studios pill at ~76px, FAB at ~138px) over content cards.
              // The floating stack positions are fixed relative to viewport bottom; body padding
              // must leave room for content above them. Cap at viewportHeight - 200px.
              // CRITICAL FIX: The floating stack (capsule, Studios pill, FAB) base positions are
              // defined relative to baseClearance (capsuleHeight + 148), NOT the 380px comfort floor.
              // The 380px floor only applies to inflowClearance (body padding) for comfortable content
              // spacing on tall viewports. When viewport compresses, inflowClearance drops from 380px
              // toward baseClearance, but the floating stack should NOT shift during this range — it
              // stays anchored at its base position (capsuleHeight + 20 for Studios pill). Only when
              // inflowClearance would drop BELOW baseClearance (which maxInflowClearance prevents)
              // would a shift be needed. However, if the viewport is EXTREMELY compressed such that
              // even baseClearance doesn't fit (actualViewportHeight < baseClearance + 200), then
              // inflowClearance is capped below baseClearance and the floating stack MUST shift up
              // to avoid overlapping the last in-flow card. This shift is handled by
              // _computeFloatingStackExpansion (viewport compression case).
              // CRITICAL: Read actual viewport height from document.documentElement.clientHeight (LAYOUT VIEWPORT)
              // which reflects the WebView bounds AFTER native parent FrameLayout padding (the single owner of insets).
              // window.innerHeight returns the VISUAL VIEWPORT (includes area behind system bars on edge-to-edge),
              // which is larger than the layout viewport and causes inflowClearance to not compress when it should.
              // _viewportHeight cache may hold stale fallback (640px) larger than real compressed viewport.
              var actualViewportHeight = this._viewportHeight;
              if (typeof document !== 'undefined' && document.documentElement.clientHeight > 0) {
                  actualViewportHeight = document.documentElement.clientHeight;
              } else if (typeof window !== 'undefined' && window.innerHeight > 0) {
                  actualViewportHeight = window.innerHeight;
              }
              if (actualViewportHeight > 0) {
                  // Minimum inflow clearance to clear the bottom nav capsule (fixed at dock gap + capsule height).
                  // The capsule does NOT shift with viewport compression — only Studios pill and FAB shift.
                  // Capsule bottom = 12px (dock gap), height = capsuleHeight, so capsule top = capsuleHeight + 12px.
                  // Body padding (inflowClearance) must be at least capsuleHeight + 12 to prevent capsule overlap.
                  var minInflowClearance = capsuleHeight + 12;
                  // Maximum inflow clearance to leave 200px for content, but never below minInflowClearance.
                  var maxInflowClearance = Math.max(minInflowClearance, actualViewportHeight - 200);
                  if (inflowClearance > maxInflowClearance) {
                      inflowClearance = maxInflowClearance;
                  }
                  // Enforce minimum to always clear the capsule.
                  if (inflowClearance < minInflowClearance) {
                      inflowClearance = minInflowClearance;
                  }
              }

              root.style.setProperty('--df-bottom-nav-clearance', inflowClearance + 'px', 'important');

              // Floating stack expansion: for IME (keyboard) AND viewport compression.
              // The floating stack (capsule, Studios pill, FAB) shifts up when:
              // 1. IME opens (keyboard taller than nav bar).
              // 2. Viewport is compressed by large native parent padding (Xiaomi 3-button with
              //    accessibility/large fonts) such that inflowClearance is capped below baseClearance.
              //    In this case the floating stack must shift up to stay above the in-flow content.
              var floatingStackExpansion = this._computeFloatingStackExpansion(inflowClearance, baseClearance, paddingBottom, insets.bottom, actualViewportHeight);
              var totalFloatingStackShift = floatingStackExpansion;

              // Studios pill position: docked above capsule at base position (capsuleHeight + 20),
              // shifts up ONLY when IME opens (floatingStackExpansion).
              var studiosPillBottom = capsuleHeight + 20 + totalFloatingStackShift;
              root.style.setProperty('--df-studios-pill-bottom', studiosPillBottom + 'px', 'important');

              // FAB position: above Studios pill with 8px gap.
              // bottom = studiosPillBottom + gap(8) + FABHeight(54) = studiosPillBottom + 62.
              var fabBottom = studiosPillBottom + 62;
              root.style.setProperty('--df-fab-bottom', fabBottom + 'px', 'important');

              // Scratchpad trigger position: midway between Studios pill and FAB to avoid
              // horizontal overlap with Studios pill on narrow screens.
              var scratchpadBottom = Math.round((studiosPillBottom + fabBottom) / 2);
              root.style.setProperty('--df-scratchpad-bottom', scratchpadBottom + 'px', 'important');

              // Legacy float-bottom for backward compat (points to Studios pill position)
              root.style.setProperty('--df-float-bottom', studiosPillBottom + 'px', 'important');

              // Dock bottom gap (capsule dock position from viewport bottom)
              root.style.setProperty('--df-dock-bottom', '12px', 'important');

              // Studios pill horizontal dock gap from viewport right edge
              root.style.setProperty('--df-studios-pill-right-dock', '12px', 'important');

              // Scratchpad trigger horizontal dock gap from viewport left edge
              root.style.setProperty('--df-scratchpad-left-dock', '24px', 'important');

              // Inflow bottom for body padding (resolves to bottom-nav-clearance since webview-padding-bottom is 0)
              root.style.setProperty('--df-inflow-bottom', inflowClearance + 'px', 'important');
            },

    onViewportChange: function () {
      // Re-apply insets on orientation change or keyboard toggle
      if (typeof window !== 'undefined') {
        this._viewportWidth = window.innerWidth || document.documentElement.clientWidth || this._viewportWidth;
        // Prefer layout viewport (clientHeight) over visual viewport (innerHeight) for Android WebView edge-to-edge.
        this._viewportHeight = (typeof document !== 'undefined' && document.documentElement.clientHeight > 0)
            ? document.documentElement.clientHeight
            : (window.innerHeight || this._viewportHeight);
      }
      this.applyCSSVariables(this.currentInsets);
    },

    getInsets: function () {
      return Object.assign({}, this.currentInsets);
    }
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = SovereignInsetsCalibrator;
  }
  global.SovereignInsetsCalibrator = SovereignInsetsCalibrator;

  // Auto-initialize on DOM ready so CSS variables are ready before first paint
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', function () {
        SovereignInsetsCalibrator.init();
      }, { once: true });
    } else {
      SovereignInsetsCalibrator.init();
    }
  }
})(typeof window !== 'undefined' ? window : (typeof global !== 'undefined' ? global : this));