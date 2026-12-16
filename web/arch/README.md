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
      Canvas 2D ← rig + viseme + DSP ← PCM ← Piper ←─┘
                                         └──> Web Audio
```

## Data flow

- **Installation** runs from a secure context on loopback or HTTPS. `serve.py` generates `app/sw.js` from `service-worker.js` using SHA-256 hashes, file lengths and a version key. An install downloads two files at a time and checks their contents. A new cache becomes active only after all entries succeed. A returning controlled page checks cached keys before enabling the interface. Installed fetches are cache-only, with one explicit exception for loopback site capture. Browser update probes are outside this fetch handler.
- **Creation** uses the CPU delegates for MediaPipe Face Landmarker and person segmentation in WebAssembly. Creator segments each new portrait, even with existing alpha, keeps the person at the detected face, refines the edges and intersects them with the input alpha. The PNG and its facial landmarks are reused at playback. Older portraits are processed in memory when opened. Save or export to keep their new mask. The optional `matte` field marks prepared portraits in the version 1 format.
- **Rendering** uses a software mesh in `core/raster.js`. It maps the original portrait into triangles, interpolates pixels with transparency, then draws the mouth using Canvas 2D. Motion never depends on a previous rendered frame. The avatar, stage and page background are transparent. Browser window composition is controlled by the browser and OS.
- **Head pose** follows the local facial animation. The renderer applies a single translation and rotation to the crown, hair and articulated face, preserving their relative distances during nods. Pitch and yaw drive small shifts along the portrait's own axes. The resting chin anchors the rotation so a tilt places less strain on the neck.
- **Jaw and neck motion** uses the eye axis, jaw width and chin position to limit lip and cheek deformation to the lower face. At the sides of the jaw, the lower curls follow the same rotation and translation as the crown. This extra motion applies only to head pose. The jaw and cheeks retain their own limits. The upper throat can move in a narrow area under the chin. The sides of the neck and the collar behind them stay anchored to the original portrait. The renderer copies stationary mesh cells directly from the source, including their alpha values. Breathing starts below the collar.
- **Expression** uses [LongCat Video’s single-audio driver](https://github.com/meituan-longcat/LongCat-Video/blob/main/run_demo_avatar_single_audio_to_video.py) and [avatar pipeline](https://github.com/meituan-longcat/LongCat-Video/blob/main/longcat_video/pipeline_longcat_video_avatar.py) as design references. Five neighboring audio samples guide expression timing. A continuous posture clock carries performance across audio chunks. Our local `core/motion.mjs` estimates stressed syllables and pauses from pitch, energy and accents, schedules brow movement ahead of stress and nods after, and eases back to rest. Phoneme closures retain their original timing. The implementation uses no LongCat model weights, diffusion inference or remote video service.
- **CPU budget** targets 30 frames per second while speaking and 10 at rest. Frame spacing adapts to the measured rendering cost. Sampling the playback clock keeps the mouth synchronized even on slower machines.
- **Knowledge** stays as a sequence of text passages with source names, PDF page numbers or URLs. PDF.js extracts selectable PDF text. DOCX uses fflate and the document XML. Saved HTML is parsed in an inert template. A JSON snapshot uses `{"pages":[{"url":"https://example.com/","title":"Home","text":"Saved information"}]}`. Website capture limits include 1,000 attempted pages, 4 MB per downloaded body, 10 million extracted characters and a 15-minute crawl budget. Each URL is validated, resolved and restricted to a public address. The server uses Python's default TLS verification.
- **Search** runs the desktop answer engine in a dedicated worker. Section references use an ordered index and page offsets so chapters and verse ranges can span chunks. General questions use term matching with local MiniLM cross-encoder ranking and BERT SQuAD 2 answer checks when needed. Broad queries can join passages with citations. These models extract information from the saved text. There is no cloud LLM, local Qwen model or chat-history reasoning.
- **Speech input** uses one explicitly requested audio capture at a time. It stops on silence, a second click, cancellation or the time limit. The recording is resampled to 16 kHz. English Vosk Small is the default and Whisper Base Q5_1 is optional. Both run in local workers. The app does not invoke a browser speech recognition service.
- **Speech output** uses eSpeak NG phonemes and ONNX Runtime Web for the bundled Kristin and Joe voices. Before synthesis, the speech worker adjusts Kristin’s pronunciation of “library” without changing the displayed answer. Both voices use the long “i” and close the lips on “b” in the animation. One segment can be prepared during playback of the previous segment. Audio and phoneme estimates drive the lip shapes, expression and blink animation. Muting stops automatic speech while retaining text and microphone input.
- **Storage** uses IndexedDB database `avatar-studio`, store `avatars`. Local storage holds the active ID, engine preference and mute state. The exported format is UTF-8 JSON with `format: "avatar-web"`, version 1, name, voice, speed, portrait (base64 PNG, points and height), and book (passages). The 64 MB file limit applies before saving and importing. No application code, model weights, private signing keys or chat transcripts travel inside the avatar.

## Build and deployment

Use the included launcher for the full feature set. Running `python -B serve.py --prepare` regenerates the offline manifest without starting a server. Run it after any change under `app/`. For a static HTTPS deployment, publish only `app/` with the MIME types and response headers in `serve.py`, including COOP same-origin and COEP require-corp. Serve the model archive as raw bytes without automatic gzip decoding. The optional website importer is disabled on hosted origins. Never expose the local capture process as a public proxy. The entire model bundle must fit the browser's storage quota. Chromium with WebAssembly SIMD, Canvas 2D, service workers and cross-origin isolation is the target.

## Verification

Run `python -B tests/test_website.py` and, with Node 22 available, `node tests/check.mjs`. The tests cover crawler boundaries, integrity, full chapters, ranges, letter names, speech splitting, expression continuity and file parsing. For the optional browser test, install Chrome and playwright-core in the test environment. With the launcher running, execute `node tests/browser.cjs`. It disables GPU and WebGL, then checks offline animation and PNG exports with real speech and three image types.

For an end-to-end check, use a fresh Chrome profile. Wait for Offline ready. Stop the launcher, close the browser, disable networking and reopen the same URL. Check audio on Mira's first suggestion. Mute and use a microphone question, import a saved avatar, ask about a long numbered section and check its final line. In Creator, add a portrait and source, test a question, export, import, open player mode and reload. Clear only the test profile afterwards. Browser storage controls installation persistence.
