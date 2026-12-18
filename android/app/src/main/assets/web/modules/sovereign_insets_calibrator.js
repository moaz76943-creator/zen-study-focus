/**
 * DEEP FOCUS — SovereignInsetsCalibrator (v611.0.0)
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
    version: '611.0.0',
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
             // Base clearance = capsuleHeight + 142 (covers FAB top + 12px gap). HTML fallback clearance = 380px (minimum).
             // NEW LOGIC: Floating stack (Studios pill, FAB) does NOT expand for minimum clearance.
             // Studios pill bottom = capsuleHeight + 20 (8px gap above capsule). FAB = Studios pill + 56.
             // Expansion ONLY happens when IME/keyboard opens (handled at runtime via updateInsets).
             var fallbackCapsuleHeight = 56;
             var baseClearance = fallbackCapsuleHeight + 142;
             var minSafeClearance = 380;
             var fallbackClearance = baseClearance > minSafeClearance ? baseClearance : minSafeClearance;
             // Floating stack positions (no IME expansion in fallback):
             var fallbackStudiosPillBottom = fallbackCapsuleHeight + 20;
             var fallbackFabBottom = fallbackStudiosPillBottom + 56;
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
              * @param {number} baseClearance The base clearance without IME (capsuleHeight + 142 = FAB top + 12px gap)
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
              * FAB height = 54px. Gap between Studios pill TOP and FAB bottom = 8px.
              * Studios pill height = 48px. Studios pill top = studiosPillBottom + 48.
              * FAB bottom = Studios pill top + gap(8) = studiosPillBottom + 48 + 8 = studiosPillBottom + 56.
              * @param {number} studiosPillBottom Studios pill bottom position
              * @returns {number} FAB bottom position in px
              */
             _computeFabBottom: function (studiosPillBottom) {
               // Studios pill bottom + Studios pill height(48) + gap(8) = studiosPillBottom + 56.
               return studiosPillBottom + 56;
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
                         *   Highest floating element top = FAB top = capsuleHeight + 130
                         *   Base clearance = FAB top + 12 = capsuleHeight + 142.
                         * When IME opens, clearance expands to keyboard height; floating stack shifts up.
                         * @param {number} capsuleHeight Computed capsule height
                         * @param {number} actualNavBottom ACTUAL reported nav bar height (NO defensive floors)
                         * @param {number} paddingBottom Floored padding bottom (max of floored navBottom and IME) — this IS the native parent padding-bottom in dp.
                         * @returns {number} Bottom nav clearance in px for in-flow content
                         */
                        _computeBottomNavClearance: function (capsuleHeight, actualNavBottom, paddingBottom) {
                           // Base clearance = capsuleHeight + 142 (covers FAB top + 12px gap).
                           // The 380px comfort floor is enforced via Math.max below.
                           var baseClearance = capsuleHeight + 142;

                           // Four distinct cases for paddingBottom (native parent padding-bottom in dp):
                           // 1. IME open: paddingBottom >> actualNavBottom (keyboard taller than nav bar).
                           //    Typical IME: 200-450dp. Non-Xiaomi floor: 100dp (3-button) or 32dp (gesture).
                           // 2. Genuinely tall 3-button nav bar (Xiaomi HyperOS large fonts/accessibility):
                           //    paddingBottom is large (> 350) AND actualNavBottom is also large (>= 200).
                           //    The native parent padding ALREADY constrains the WebView viewport above the nav bar.
                           //    In-flow clearance only needs to clear the floating stack (baseClearance), floored at 380px.
                           // 3. Xiaomi HyperOS accessibility floor: paddingBottom >= 500dp BUT actualNavBottom <= 200dp.
                           //    The native padding over-reports; use 380px minimum clearance to avoid gap.
                           //    No upper bound on paddingBottom to cover extreme accessibility scaling (up to 800dp+).
                           // 4. Xiaomi total detection failure floor: actualNavBottom == 0 (system completely misses
                           //    the 3-button nav bar) AND paddingBottom >= 200dp (MainActivity's 200dp absolute floor).
                           //    This is NOT IME — it's a defensive floor for missing nav bar detection. Treat like
                           //    tall nav bar: native padding already constrains viewport, use baseClearance.
                           // 5. Xiaomi partial detection failure floor: actualNavBottom > 0 but implausibly small
                           //    (< 200dp for 3-button nav) while paddingBottom >= 200dp (MainActivity's floor for
                           //    implausibly small reported values). Treat same as total failure floor.
                           // 6. Xiaomi OVER-REPORTING (capped): actualNavBottom capped at ~200dp by MainActivity
                           //    BUT paddingBottom also capped at ~200dp (MainActivity caps both for calibrator).
                           //    This case now falls through to normal logic since both are capped together.
                           // 7. NORMAL CASE: Gesture nav or standard 3-button nav with accurate reporting.
                           //    Use actual nav height (capped at 100dp) + small gap, floored at 380px.
                           var isTallNavBar = paddingBottom > 350 && actualNavBottom >= 200;
                           var isXiaomiHyperOsFloor = paddingBottom >= 500 && actualNavBottom <= 200;
                           var isXiaomiTotalFailureFloor = actualNavBottom === 0 && paddingBottom >= 200;
                           var isXiaomiPartialFailureFloor = actualNavBottom > 0 && actualNavBottom < 200 && paddingBottom >= 200;
                           var isImeOpen = !isXiaomiHyperOsFloor && !isXiaomiTotalFailureFloor && !isXiaomiPartialFailureFloor && !isTallNavBar && paddingBottom > actualNavBottom + 100;

                           var inflowClearance;
                           if (isImeOpen) {
                             // Keyboard open: clearance expands to keyboard height (capped at 450dp).
                             inflowClearance = Math.min(paddingBottom, 450);
                           } else if (isTallNavBar || isXiaomiTotalFailureFloor || isXiaomiPartialFailureFloor) {
                             // Genuinely tall nav bar OR total/partial detection failure floor:
                             // native parent padding already shrinks WebView viewport.
                             // In-flow clearance only needs to clear floating stack (baseClearance), floored at 380px.
                             inflowClearance = baseClearance;
                           } else if (isXiaomiHyperOsFloor) {
                             // Xiaomi HyperOS accessibility floor: paddingBottom is huge but actual nav bar is normal.
                             // Use comfort floor (380px) to avoid excessive gap, but don't exceed paddingBottom.
                             inflowClearance = Math.min(Math.max(baseClearance, 380), paddingBottom);
                           } else {
                             // Normal case (gesture nav or standard 3-button): use actual nav height (capped at 100dp) + small gap.
                             inflowClearance = Math.min(actualNavBottom, 100) + 12;
                           }

                           // Minimum clearance: HTML fallback for --df-inflow-bottom is 380px; enforce as absolute floor.
                           // This is the IDEAL clearance for comfortable content spacing. Viewport protection in
                           // applyCSSVariables will cap it if the viewport is compressed (e.g. by large native padding).
                           return Math.max(baseClearance, inflowClearance, 380);
                         },

                        /** Computes the floating stack expansion (Studios pill, FAB shift) for IME and viewport compression.
                         * The floating stack (Studios pill, FAB) shifts UP when:
                         *   1. IME opens (keyboard taller than nav bar)
                         *   2. Viewport is compressed so inflowClearance < baseClearance (extreme compression)
                         *   3. Viewport is compressed so inflowClearance < comfortFloor (380px) but >= baseClearance
                         *      (moderate compression - maintains visual relationship with content)
                         * @param {number} inflowClearance The computed in-flow clearance (capped, may be < baseClearance)
                         * @param {number} baseClearance The base clearance without IME (capsuleHeight + 142 = FAB top + 12px gap)
                         * @param {number} paddingBottom Native parent padding-bottom in dp (floored, includes IME)
                         * @param {number} actualNavBottom Actual reported nav bar height in dp (NO floors)
                         * @param {number} actualViewportHeight Current WebView layout viewport height in dp
                         * @param {number} capsuleHeight Current capsule height in dp (may be reduced for viewport)
                         * @returns {number} Expansion in px (positive = up for IME or viewport compression, 0 otherwise)
                         */
                        _computeFloatingStackExpansion: function (inflowClearance, baseClearance, paddingBottom, actualNavBottom, actualViewportHeight, capsuleHeight) {
                          // Case 1: IME open — keyboard taller than nav bar, not Xiaomi floor/tall nav bar.
                          // Case 6: Xiaomi OVER-REPORTING (capped) — both actualNavBottom and paddingBottom
                          // capped at ~200dp by MainActivity, so paddingBottom !> actualNavBottom + 100.
                          // Falls through to normal logic (no expansion).
                          var isTallNavBar = paddingBottom > 350 && actualNavBottom >= 200;
                          var isXiaomiHyperOsFloor = paddingBottom >= 500 && actualNavBottom <= 200;
                          var isXiaomiTotalFailureFloor = actualNavBottom === 0 && paddingBottom >= 200;
                          // Match _computeBottomNavClearance: partial failure floor threshold is 200dp
                          var isXiaomiPartialFailureFloor = actualNavBottom > 0 && actualNavBottom < 200 && paddingBottom >= 200;
                          var isImeOpen = !isXiaomiHyperOsFloor && !isXiaomiTotalFailureFloor && !isXiaomiPartialFailureFloor && !isTallNavBar && paddingBottom > actualNavBottom + 100;

                          if (isImeOpen) {
                            // Keyboard open: floating stack shifts up by the clearance expansion amount.
                            return Math.max(0, inflowClearance - baseClearance);
                          }

                          // Case 2: Viewport compression — inflowClearance < baseClearance.
                          // The capsuleHeight has already been reduced to minimum (48px) in applyCSSVariables.
                          // Shift the floating stack UP so the LOWEST floating element that overlays content
                          // (Studios pill top) clears content end with 12px gap.
                          // Stack geometry (from viewport bottom):
                          //   Capsule bottom = 12 (dock gap), height = capsuleHeight, top = 12 + capsuleHeight
                          //   Studios pill bottom = capsule top + 8 = capsuleHeight + 20, height = 48, top = capsuleHeight + 68
                          //   FAB bottom = Studios pill top + 8 = capsuleHeight + 76, height = 54, top = capsuleHeight + 130
                          // Base clearance = capsuleHeight + 142 = FAB top + 12.
                          // Studios pill top = capsuleHeight + 68. FAB top = capsuleHeight + 130.
                          // Studios pill is 62px LOWER than FAB top, so it overlaps content FIRST.
                          // Protect Studios pill top: need (capsuleHeight + 68 + expansion) - inflowClearance >= 12
                          // => expansion >= inflowClearance - capsuleHeight - 56.
                          if (inflowClearance < baseClearance) {
                            var requiredExpansionForStudiosPill = inflowClearance - capsuleHeight - 56;
                            if (requiredExpansionForStudiosPill > 0) {
                              return Math.max(0, requiredExpansionForStudiosPill);
                            }
                            // Studios pill already clears content; check FAB top as well (defensive).
                            var gapAtBaseFab = baseClearance - inflowClearance - 12;
                            if (gapAtBaseFab < 12) {
                              var expansionForFab = 12 - gapAtBaseFab; // = inflowClearance - baseClearance + 24
                              return Math.max(0, expansionForFab);
                            }
                            return 0;
                          }

                          // Case 3: Moderate viewport compression — inflowClearance capped below comfort floor (380px)
                          // but still >= baseClearance. The floating stack base positions are anchored to
                          // baseClearance (capsuleHeight + 142). When inflowClearance >= baseClearance,
                          // the FAB top (baseClearance - 12) is already at or above content end (inflowClearance)
                          // with at least 12px gap. Studios pill top = baseClearance - 74, gap >= 74px.
                          // NO shift needed — the comfort floor (380px) is for comfortable spacing only,
                          // not overlap prevention. Overlap prevention floor is baseClearance.
                          // Only shift if inflowClearance < baseClearance (handled in Case 2).
                          var comfortFloor = 380;
                          if (inflowClearance < comfortFloor && inflowClearance >= baseClearance) {
                            return 0;
                          }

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

              // Base clearance (without IME) = capsuleHeight + 142 (covers FAB top + 12px gap).
              var baseClearance = capsuleHeight + 142;

              // Bottom nav clearance for in-flow content: must clear the highest floating layer
              // (FAB top) + gap(12).
              // Also handle IME: insets.paddingBottom = max(flooredNavBottom, IME height).
              // When keyboard opens, content must clear the keyboard.
              // Xiaomi 3-button nav floor is 200dp; typical IME is 200-500dp.
              // If paddingBottom > 500dp, treat as nav bar floor (not IME) and use fixed minimum.
              // The clearance is additional body padding INSIDE the WebView viewport (which is
              // already reduced by native parent padding). It must always be at least
              // baseClearance to clear the FAB.
              // Pass actual nav height (insets.bottom, NO floors) for non-IME clearance to avoid
              // double-counting the Xiaomi 3-button floor already applied in native parent padding.
              var paddingBottom = insets.paddingBottom || insets.bottom || 120;
              var inflowClearance = this._computeBottomNavClearance(capsuleHeight, insets.bottom, paddingBottom);

              // VIEWPORT PROTECTION: Ensure inflow clearance fits within the layout viewport.
              // The WebView layout viewport height = document.documentElement.clientHeight (after native
              // parent FrameLayout padding). Body padding (inflowClearance) must leave at least 160px
              // for content (increased from 120px for safer card rendering on Xiaomi Android 15).
              // The floating stack (capsule, Studios pill, FAB) has base clearance baseClearance = capsuleHeight + 142 (FAB top + 12px gap).
              // Strategy: reduce capsuleHeight first so baseClearance <= maxInflowClearance.
              // Then compute inflowClearance = clamp(desired, baseClearance, maxInflowClearance).
              // desired = max(baseClearance, 380px comfort floor).
              // This order prevents the comfort floor from forcing inflowClearance above the viewport cap.
              // CRITICAL: Use layout viewport (clientHeight), not visual viewport (innerHeight).
              var actualViewportHeight = this._viewportHeight;
              if (typeof document !== 'undefined' && document.documentElement.clientHeight > 0) {
                  actualViewportHeight = document.documentElement.clientHeight;
              } else if (typeof window !== 'undefined' && window.innerHeight > 0) {
                  actualViewportHeight = window.innerHeight;
              }
              if (actualViewportHeight > 0) {
                  var maxInflowClearance = actualViewportHeight - 160; // Increased from 120px for safer card rendering
                  var minCapsuleHeight = 48;

                  // Reduce capsuleHeight so baseClearance fits within maxInflowClearance.
                  // baseClearance = capsuleHeight + 142 <= maxInflowClearance
                  // => capsuleHeight <= maxInflowClearance - 142
                  var maxCapsuleHeightForViewport = maxInflowClearance - 142;
                  if (maxCapsuleHeightForViewport < minCapsuleHeight) {
                      // Even minimum capsule doesn't fit with 160px content.
                      // Keep capsule at minimum; inflowClearance will be < baseClearance,
                      // and floating stack expansion will shift Studios pill/FAB up to maintain gap.
                      capsuleHeight = minCapsuleHeight;
                  } else {
                      capsuleHeight = Math.min(capsuleHeight, maxCapsuleHeightForViewport);
                  }
                  baseClearance = capsuleHeight + 142;
                  root.style.setProperty('--df-capsule-height', capsuleHeight + 'px', 'important');

                  // Inflow clearance: at least baseClearance (to clear floating stack at base position),
                  // ideally >= 380px (comfort floor for tall viewports), at most maxInflowClearance.
                  var desiredInflowClearance = Math.max(baseClearance, 380);
                  inflowClearance = Math.min(desiredInflowClearance, maxInflowClearance);
                  // Note: inflowClearance >= baseClearance unless maxInflowClearance < baseClearance
                  // (extreme compression), in which case floating stack expansion handles the gap.
                  
                  // XIAOMI ANDROID 15 EXTRA SAFETY: Ensure inflowClearance never exceeds the
                  // available space above the floating stack. The FAB top is at baseClearance - 12
                  // (when capsule at base). Content must end at least 12px below FAB top.
                  // So max inflowClearance = baseClearance - 24. But we already enforce this via
                  // maxInflowClearance = viewportHeight - 160. Add extra 8px safety margin.
                  var safetyMargin = 8;
                  if (inflowClearance > actualViewportHeight - 160 - safetyMargin) {
                      inflowClearance = actualViewportHeight - 160 - safetyMargin;
                  }
                  // Ensure inflowClearance never drops below baseClearance unless extreme compression
                  if (inflowClearance < baseClearance && maxInflowClearance >= baseClearance) {
                      inflowClearance = baseClearance;
                  }
              }

              root.style.setProperty('--df-bottom-nav-clearance', inflowClearance + 'px', 'important');

              // Floating stack expansion: for IME (keyboard) AND viewport compression.
              // The floating stack (Studios pill, FAB) shifts up when IME opens OR when the
              // viewport is so compressed that inflowClearance must drop below baseClearance.
              var floatingStackExpansion = this._computeFloatingStackExpansion(inflowClearance, baseClearance, paddingBottom, insets.bottom, actualViewportHeight, capsuleHeight);
              var totalFloatingStackShift = floatingStackExpansion;

              // Studios pill position: docked above capsule at base position (capsuleHeight + 20),
              // shifts up when IME opens OR when viewport compression requires it.
              var studiosPillBottom = capsuleHeight + 20 + totalFloatingStackShift;
              // Hard cap: the floating stack must never leave the (already native-padded)
              // viewport or float over the topmost card on short/landscape/split-screen
              // viewports. FAB top = studiosPillBottom + 56 (gap+FAB offset) + 54 (FAB
              // height) = studiosPillBottom + 110. Keep FAB top at least 12px above
              // content end (inflowClearance).
              // Studios pill bottom <= inflowClearance - 110 - 12 = inflowClearance - 122.
              // This content-based cap ONLY applies when inflowClearance >= baseClearance
              // (no upward shift). When inflowClearance < baseClearance (extreme compression),
              // the floating stack shifts UP and the content cap would incorrectly push it down;
              // in that case the viewport cap and base position are the only limits.
              // ALSO cap by viewport: actualViewportHeight - 122 (existing guard).
              if (actualViewportHeight > 0) {
                var maxStudiosPillBottomByViewport = Math.max(capsuleHeight + 20, actualViewportHeight - 122);
                var maxStudiosPillBottom = maxStudiosPillBottomByViewport;
                // Content-based cap only when floating stack is at base position (no upward shift)
                if (inflowClearance >= baseClearance) {
                  var maxStudiosPillBottomByContent = inflowClearance - 122;
                  maxStudiosPillBottom = Math.min(maxStudiosPillBottom, maxStudiosPillBottomByContent);
                }
                if (studiosPillBottom > maxStudiosPillBottom) studiosPillBottom = maxStudiosPillBottom;
              }
              root.style.setProperty('--df-studios-pill-bottom', studiosPillBottom + 'px', 'important');

              // FAB position: above Studios pill with 8px gap.
              // bottom = studiosPillBottom + gap(8) + FABHeight(54) = studiosPillBottom + 62.
              // Studios pill height = 48px. Studios pill top = studiosPillBottom + 48.
              // FAB bottom = Studios pill top + 8 = studiosPillBottom + 56.
              var fabBottom = studiosPillBottom + 56;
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

              // Scratchpad trigger horizontal dock gap from viewport left edge.
              // FAB sits at left: 24px (width 54px). Place scratchpad to the right of FAB
              // with a 12px gap: 24 + 54 + 12 = 90px. This avoids horizontal overlap
              // between the scratchpad trigger (z-index 150) and FAB (z-index 80).
              root.style.setProperty('--df-scratchpad-left-dock', '90px', 'important');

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