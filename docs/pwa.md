# Standalone browser installation

Serve the complete `web/` directory on a verified HTTPS host (or localhost for development).
The Notebooks homepage has **Install app**. Chromium/Edge may provide a user-initiated
native install prompt. Where available the feature-detected `navigator.install()`
is used first, otherwise a retained `beforeinstallprompt` event is used. Other
browsers show exact install instructions when the user clicks; Safari commonly uses
File → Add to Dock on macOS or Share → Add to Home Screen on iOS/iPadOS. A browser can
decline installability; the button never claims installation when only instructions
were shown. It hides in the installed window and on the active browser page after
successful installation or `appinstalled`. Browser tabs on later visits cannot all
detect a previously installed copy reliably; uninstalling must not leave a stale
permanent "installed" flag.

The install controls and shell worker do not run inside Capacitor or the embedded
Learn editor. The home-only **Society of Mind | Learn** link uses the existing native
HTTPS external-link bridge on mobile. No deep-link interception or app-store
installation is assumed.

`notebooks-sw.js` caches **only the generated public static shell allowlist** within
the installed app scope. Large public speech runtime assets may be cached on first explicit use, but are not fetched at installation. Cloud traffic, model-weight downloads, user documents, arbitrary
URLs and authenticated requests remain outside the service worker. Cached app
shell versions are namespaced to the scope and old shell versions are discarded
only after a new worker activates. Existing IndexedDB and external user storage
are not removed. New app versions become active using the browser's normal worker
lifecycle, after old app windows close.

After changing public app source, regenerate the shell manifest:
```
node scripts/pwa-shell-assets.mjs
node scripts/pwa-shell-assets.mjs --check
```
Chromium local browser verification, with the existing Playwright runner:
```
CHROMIUM_PATH=/path/to/chromium node tests/pwa-install-browser.cjs
```
The test exercises the actual homepage, offline restart, native/embedded guards,
layout, manifest and browser installability errors. Prompt responses and native
link calls are intentionally synthetic, not evidence of a real OS PWA installation
or physical-device support. Windows/macOS/Linux and Safari installation still
require verification on those platforms.

There is no verified standalone production hostname yet. Publish only after the
host and OAuth origin are configured and verified; then configure Learn's
`SOM_NOTEBOOKS_WEB_URL` to the verified destination.
