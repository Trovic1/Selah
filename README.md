# Selah

**Church presentation for Windows that hears the sermon and puts the verse on screen.**

[![Build](https://github.com/Trovic1/Selah/actions/workflows/build-windows.yml/badge.svg)](https://github.com/Trovic1/Selah/actions/workflows/build-windows.yml)
[![Release](https://img.shields.io/github/v/release/Trovic1/Selah)](https://github.com/Trovic1/Selah/releases/latest)
![Windows](https://img.shields.io/badge/Windows-10%20%7C%2011-0f1012)
[![License: MIT](https://img.shields.io/badge/license-MIT-f0a830)](LICENSE)

**[Download Selah for Windows (0.3.0, 305 MB)](https://github.com/Trovic1/Selah/releases/download/v0.3.0/Selah-Setup-0.3.0.exe)** · [all releases](https://github.com/Trovic1/Selah/releases)

![Selah operator console](docs/console.png)

The preacher says "turn with me to Psalm one twenty one". Selah hears it, loads the verse into
Preview, and you press **Enter** to put it on the HDMI screen. Everything runs on the laptop:
no accounts, no API keys, no internet during service.

- **Six Bibles, offline:** KJV, BSB (Berean Standard), WEB, ASV, YLT (Young's Literal) and Darby. All public domain.
- **Speech recognition built in:** whisper.cpp ships inside the installer. Nothing to download.
- **Understands how people speak:** "John chapter three verse sixteen", "First Corinthians 13
  verses 4 to 7", "Psalm a hundred and twenty one", "look at verse 18", "in the Berean".
- **Songs:** type or paste lyrics. A blank line starts a new slide.
- **Themes:** animated backgrounds, glass cards, lower thirds for live streams.

![Theme gallery](docs/themes.png)

## Install

1. Download [Selah-Setup-0.3.0.exe](https://github.com/Trovic1/Selah/releases/download/v0.3.0/Selah-Setup-0.3.0.exe).
2. Run it. Windows may say *"Windows protected your PC"* because the app isn't code-signed yet:
   click **More info → Run anyway**.
3. Open Selah. Plug in the projector or TV, pick it next to the monitor icon in the top bar.

## Use it in service

1. Press **Start listening** (top bar). It uses the default microphone; pick the mixer feed in
   Settings if you have one.
2. When the preacher mentions a verse it appears under **AI detection** and in **Preview**.
3. Press **Enter** to show it. The red tally light means it's on screen.

| Key | Action |
|---|---|
| Enter | Show preview on screen |
| → / ↓ / Space | Next verse or slide |
| ← / ↑ | Previous verse or slide |
| Esc | Clear the text, keep the background |
| B | Black screen |
| Ctrl+F | Search: `jn 3 16`, `1 cor 13`, or words |

![Selah on a 1366×768 laptop](docs/small-screen.png)

## Development

```bash
npm install
npm test
npm start
```

For speech in development, put a `whisper-server` binary in `vendor/whisper/` and a model in
`vendor/whisper/models/`, or set the engine path in Settings → Advanced.

The installer is built by GitHub Actions (`.github/workflows/build-windows.yml`): it compiles
whisper.cpp, downloads the `small.en-q5_1` model and packages everything with electron-builder.
Every push to `main` publishes the installer as a release named after the version in `package.json`.

Bible text: KJV, ASV, BSB, YLT and Darby from scrollmapper/bible_databases; WEB from the
`world-english-bible` package. Speech: whisper.cpp (MIT). Fonts: IBM Plex, Inter and others (OFL).

## License

[MIT](LICENSE)
