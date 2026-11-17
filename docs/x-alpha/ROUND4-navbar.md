# ROUND4 item 8 — Android system nav bar inside the PWA

No device/adb/emulator run this round (Surya: web checks only). This note records the
decision and its limits; nothing here is a claim of measured on-device behaviour.

## What the browser draws

On gesture-navigation Pixels the gesture handle is drawn by Android and is always
present; a web page cannot remove it. Chrome's WebAPK can theme the strip behind it.
Chrome M1xx+ themes the nav bar from the manifest `theme_color` / `background_color`
(the old bug 40759522 is fixed in recent Chrome; the Pixel in question runs Chrome 157).
The runtime `<meta name="theme-color">` is still repainted by the app to `#000000` or
`#ffffff` per resolved theme (`components/hacx.tsx`), so in browsers that follow the
live meta the strip tracks the in-app theme too.

## Options considered

- **(a) Standalone + matched colours + edge-to-edge (chosen).** Keep
  `display: "standalone"`; set manifest `theme_color` and `background_color` to
  `#000000` (Hacx is dark-first on device, and this makes Chrome's generated system
  splash seamless with the in-app splash). `viewport-fit=cover` is already set;
  `html`/`body` already paint `var(--bg)` (`#000` dark / `#fff` light) so there is no
  off-colour strip behind the gesture bar, and the floating nav uses
  `bottom: calc(16px + env(safe-area-inset-bottom))` so content clears the handle.
  This is how X itself looks and keeps the clock/status bar.
- **(b) Immersive `display_override: ["fullscreen", "standalone"]`.** Hides the status
  and nav bars until a transient swipe-in. It also hides the clock and does not match
  X, so it was **not** adopted. `window-controls-overlay` stays first in
  `display_override` (desktop-only, harmless on Android).

## What changed in this checkout

- `public/manifest.webmanifest`: `theme_color` / `background_color` = `#000000`;
  `display` = `standalone`; `display_override` = `["window-controls-overlay", "standalone"]`.
- `app/layout.tsx`: runtime theme metas are unchanged (both are painted with the
  resolved theme by `hacx.tsx`); `viewport-fit=cover` was already present.
- Safe-area padding on the bottom chrome was already present in `app/x-nav.css`; no
  change was needed there.

## Limits / unverified

- No physical Pixel, adb or emulator was used. Expected Chrome 157 behaviour is
  documented above, not observed.
- OEM skins, Chrome versions before the fix, and light-mode runtime meta handling
  can differ; in those cases the strip may keep the manifest `#000000`.
- iPhone home-screen apps use `apple-mobile-web-app-status-bar-style` and do not
  expose Android's nav-bar theming; this note does not apply to them.
