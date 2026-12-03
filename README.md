# Scripture Live

Church presentation app for Windows. It listens to the sermon through the mixer
feed and brings up the Bible verse the preacher mentions. The operator confirms
it, and the verse goes out full-screen on the HDMI screen.

- **Bibles (offline):** KJV, WEB (World English Bible), ASV — all public domain.
- **AI listening (offline):** whisper.cpp speech recognition runs on the laptop. No internet is
  needed after the one-time model download.
- **Understands:** "John chapter three verse sixteen", "Romans 8 28", "First Corinthians 13
  verses 4 to 7", "Psalm a hundred and twenty one", follow-ups like "look at verse 18",
  and version switches like "in the King James" / "American Standard".
- **Songs:** type or import lyrics (.txt). A blank line starts a new slide.
- **Themes:** colour, gradient, image or looping video backgrounds; fonts, shadow, lower-third
  (green-screen) layout.

## Using it during service

1. Connect the HDMI screen. In the top bar, choose it under **Output**.
2. Plug the mixer's aux/line out into the laptop (a USB audio interface is best).
3. In **⚙ Settings**, pick the audio input and download a speech model once:
   - `small.en` (466 MB): most laptops (i5/Ryzen 5, 8 GB RAM)
   - `large-v3-turbo-q5_0` (547 MB): most accurate, for strong CPUs (i7/Ryzen 7, 16 GB)
   - `base.en` (142 MB): old/slow laptops
4. Press **Start listening**. Detected verses appear under *AI detection* and load into
   **Preview**. Press **Enter** (or *Show*) to put the verse on screen.

| Key | Action |
|---|---|
| Enter | Show preview on screen |
| → / ↓ / Space | Next verse / slide |
| ← / ↑ | Previous verse / slide |
| Esc | Clear text (keeps background) |
| B | Black screen |
| Ctrl+F | Search (e.g. `jn 3 16`, `1 cor 13`, or words) |

## Development

```bash
npm install
npm test          # reference-parser tests
npm start         # run the app
```

For speech recognition in development, put a `whisper-server` binary in `vendor/whisper/`,
or set its path in Settings → Advanced.

The Windows installer is built by GitHub Actions (`.github/workflows/build-windows.yml`).
It compiles whisper.cpp and packages everything with electron-builder. Download it from the
run's **Artifacts**, or from Releases when you push a `v*` tag.

Bible data: KJV & ASV from scrollmapper/bible_databases; WEB from the `world-english-bible`
package (public domain). Speech engine: whisper.cpp (MIT).
