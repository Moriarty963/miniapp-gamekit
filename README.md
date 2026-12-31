# MiniApp GameKit

Small, framework-independent runtime helpers for mobile web games and Telegram Mini Apps. **Experimental v0.1.0**. No runtime dependencies, tracking, network requests or credentials required. Runs outside Telegram; it doesn't replace the official WebApp SDK.

**[Try the live browser demo](https://moriarty963.github.io/miniapp-gamekit/demo/)** — move the marker using the joystick and inspect live frame timing.

## Why
A browser game often needs reliable viewport and safe-area sizing, graceful fullscreen support, input cancellation when a mobile app loses visibility, and actionable frame timing. This package provides focused modules to handle that UI plumbing independently of Three.js, Babylon.js or Canvas.

## Getting started
Clone this repository and serve it over HTTP (ES modules don't load from file URLs):
```sh
npm test
python3 -m http.server 8080
```
Open `http://localhost:8080/demo/`. This package is not published to npm yet.

For actual Telegram integration load Telegram's official WebApp script before initializing your application. Call `Telegram.WebApp.ready()` from your app once UI is available. See [official Telegram Mini Apps documentation](https://core.telegram.org/bots/webapps). Don't use client host signals for authentication; validate init data on your backend independently. The demo omits the remote SDK, so it is offline-friendly.

```js
import {
  observeViewport, setViewportCSS, requestFullscreen,
  createJoystick, observeLifecycle, createFrameSampler
} from './src/index.js';

const root = document.querySelector('#game');
const stopViewport = observeViewport(s => setViewportCSS(root, s));
const joystick = createJoystick(document.querySelector('#joystick'), {
  radius: 64, deadzone: 0.1
});
const sampler = createFrameSampler({ capacity: 120 });
const life = observeLifecycle({
  onResetInput: () => joystick.reset(),
  onPause: () => sampler.discardGap()
});
// Call from a trusted gesture only. Result means dispatched, not accepted.
const fullscreen = document.querySelector('#fullscreen');
const enterFullscreen = () => requestFullscreen();
fullscreen.addEventListener('click', enterFullscreen);

let frame;
function loop(time) {
  if (!life.paused) {
    const dt = sampler.tick(time);
    const {x, y} = joystick.value;
    // Game logic: advance by Math.min(dt ?? 0, 50) ms, render as needed.
  }
  frame = requestAnimationFrame(loop);
}
frame = requestAnimationFrame(loop);
function teardown() {
  cancelAnimationFrame(frame);
  stopViewport();
  life.destroy();
  joystick.destroy();
  fullscreen.removeEventListener('click', enterFullscreen);
}
```

Use the safe area CSS variables on your game UI, without disabling browser pinch/scroll globally:
```css
#joystick { touch-action: none; user-select: none; }
#game {
  min-height: var(--mgk-stable-height, 100dvh);
  padding-top: max(12px, env(safe-area-inset-top),
    var(--mgk-safe-top, 0px), var(--mgk-content-top, 0px));
}
```
Actual content inset requirements depend on host chrome; the example avoids summing overlapping insets. Keep normal page scrolling, links and buttons accessible.

## API behavior
- `detectHost(window?)` reports fullscreen capability and host platform. A nonempty Telegram initData signals a launch context only, not verified identity.
- `readViewport` / `observeViewport` report visible and stable heights separately, plus system and content safe areas. For controls use stable height; draw canvas against current available height as appropriate. CSS uses `--mgk-width`, `--mgk-height`, `--mgk-stable-height`, `--mgk-safe-{top,right,bottom,left}`, and `--mgk-content-{top,right,bottom,left}`.
- `requestFullscreen` tries Telegram's v8.0+ method or standard browser API, only when invoked. Telegram may emit `fullscreenFailed` or `fullscreenChanged` later; inspect observed viewport fullscreen state. Unsupported hosts stay inline. Avoid auto-retry.
- `observeLifecycle` combines visibility, page and Telegram activation; resets inputs on blur or transition to pause. Use onResume to restart your simulation, and clamp time steps after resuming.
- `createJoystick` yields bounded normalized x/y, each instance captures a single pointer, and releases on up, cancel, lost capture or reset. Connect reset to lifecycle; window-level release also clears matching pointers if capture is unavailable. Keyboard controls and accessibility alternatives remain app responsibilities.
- `createFrameSampler` stores a bounded rolling set of frame intervals, reports mean FPS, nearest-rank p50/p95 interval and count of intervals > long-frame threshold. This measures callback timing, not GPU rendering latency. Ignore repeated or backward timestamps. Call discardGap() before resuming after backgrounding; snapshot at low frequency.

## Tests and scope
`npm test` runs deterministic Node tests including Telegram host event mocks and two-pointer cancellation. Tests are not a guarantee of native Telegram support. v0.1.0 requires manual verification on actual iOS and Android clients, especially safe-area and fullscreen behavior.

## License
MIT. No third-party code or game assets are bundled.
