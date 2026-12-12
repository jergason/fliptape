# FlipTape

A two-player reverse name game for one phone. Pick a name out of earshot of the guesser. Record it, listen backward and record yourself mimicking the sound. Pass the phone so the guesser can hear the imitation reversed and guess aloud. Reveal the original, compare the recordings and swap roles.

## Play on a phone

[Open FlipTape](https://jergason.github.io/fliptape/) in Safari or Chrome and allow microphone access when you tap Record. You can add the site to the home screen.

The production build caches its files on the first successful visit in browsers with service workers enabled. The game can then reload offline while that cache remains available. The development server doesn't install the offline cache.

## Run locally

Use Node 22.18+ and npm.

```sh
npm ci
npm run dev
```

Open the localhost URL printed by Vite. To test the production build locally, run `npm run build`, then `npm run preview`.

## Publish

Pushing to `main` runs the unit tests and builds the app in GitHub Actions. A successful build publishes `dist/` to GitHub Pages. For self-hosting, serve that folder over HTTPS so phones can use the microphone.

## Audio and privacy

The app uses an AudioWorklet to capture up to eight seconds of mono audio per take. It trims quiet edges, adjusts gain and reverses samples in memory. Starting a new round or reloading clears the takes. The service worker caches only build files. The app has no backend, analytics, external fonts or recording uploads.

## Tests

```sh
npm test
npm run build
npx playwright install chromium webkit
npm run test:browser
```

The browser suite serves the last build from disposable loopback ports. It uses generated tones, stops the static server before reloading for the offline round, and compares audio samples during the reveal.
