# Web architecture

The service worker and browser storage provide the installation. The Creator and player share the same local inference workers. A separate Python process serves static files on loopback and handles explicit website captures.

```text
    web/serve.py       ── first load ──> app/sw.js ──> Cache Storage
        │                                      │
   POST /_capture                      verified local assets
        │                                      │
   website.py ── saved page text ──> Creator ──┬──> IndexedDB
                                              ├──> .avatar file
                                              └──> Chat / player
                                                     │
   mic → AudioWorklet → Vosk or Whisper → question ───┤
                                                     ↓
          answer.js → MiniLM + BERT → passages and sources
                                                     │
          WebGL ← rig + viseme + DSP ← PCM ← Piper ←─┘
                                         └──> Web Audio
```

## Data flow

- **Installation** runs from a secure context on loopback or HTTPS. `serve.py` generates `app/sw.js` from `service-worker.js` using SHA-256 hashes, file lengths and a version key. An install downloads two files at a time and checks their contents. A new cache becomes active only after all entries succeed. A returning controlled page checks cached keys before enabling the interface. Installed fetches are cache-only, with one explicit exception for loopback site capture. Browser update probes are outside this fetch handler.
- **Creation** uses MediaPipe Face Landmarker and person segmentation in WebAssembly. A transparent input can skip segmentation. The renderer uses the portrait, landmarks and derived facial geometry. WebGL provides deformation and canvas compositing. If rendering cannot start, the player keeps the portrait still.
- **Knowledge** stays as a sequence of text passages with source names, PDF page numbers or URLs. PDF.js extracts selectable PDF text. DOCX uses fflate and the document XML. Saved HTML is parsed in an inert template. A JSON snapshot uses `{"pages":[{"url":"https://example.com/","title":"Home","text":"Saved information"}]}`. Website capture limits include 1,000 attempted pages, 4 MB per downloaded body, 10 million extracted characters and a 15-minute crawl budget. Each URL is validated, resolved and restricted to a public address. The server uses Python's default TLS verification.
- **Search** runs the desktop answer engine in a dedicated worker. Section references use an ordered index and page offsets so chapters and verse ranges can span chunks. General questions use term matching with local MiniLM cross-encoder ranking and BERT SQuAD 2 answer checks when needed. Broad queries can join passages with citations. These models extract information from the saved text. There is no cloud LLM, local Qwen model or chat-history reasoning.
- **Speech input** uses one explicitly requested audio capture at a time. It stops on silence, a second click, cancellation or the time limit. The recording is resampled to 16 kHz. English Vosk Small is the default and Whisper Base Q5_1 is optional. Both run in local workers. The app does not invoke a browser speech recognition service.
- **Speech output** uses eSpeak NG phonemes and ONNX Runtime Web for the bundled Kristin and Joe voices. One segment can be prepared during playback of the previous segment. Audio and phoneme estimates drive the lip shapes, expression and blink animation. Muting stops automatic speech while retaining text and microphone input.
- **Storage** uses IndexedDB database `avatar-studio`, store `avatars`. Local storage holds the active ID, engine preference and mute state. The exported format is UTF-8 JSON with `format: "avatar-web"`, version 1, name, voice, speed, portrait (base64 PNG, points and height), and book (passages). The 64 MB file limit applies before saving and importing. No application code, model weights, private signing keys or chat transcripts travel inside the avatar.

## Build and deployment

Use the included launcher for the full feature set. Running `python -B serve.py --prepare` regenerates the offline manifest without starting a server. Run it after any change under `app/`. For a static HTTPS deployment, publish only `app/` with the MIME types and response headers in `serve.py`, including COOP same-origin and COEP require-corp. Serve the model archive as raw bytes without automatic gzip decoding. The optional website importer is disabled on hosted origins. Never expose the local capture process as a public proxy. The entire model bundle must fit the browser's storage quota. Chromium with WebAssembly SIMD, WebGL, service workers and cross-origin isolation is the target.

## Verification

Run `python -B tests/test_website.py` and, with Node 22 available, `node tests/check.mjs`. The tests cover crawler boundaries, integrity, full chapters, ranges, letter names, speech splitting and file parsing.

For an end-to-end check, use a fresh Chrome profile. Wait for Offline ready. Stop the launcher, close the browser, disable networking and reopen the same URL. Check audio on Mira's first suggestion. Mute and use a microphone question, import a saved avatar, ask about a long numbered section and check its final line. In Creator, add a portrait and source, test a question, export, import, open player mode and reload. Clear only the test profile afterwards. Browser storage controls installation persistence.
