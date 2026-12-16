# Electron player architecture

[Architecture index](README.md) · [High-level design](HLD.md) · [Offline verification](offline-checks.md)

## Artifact layout

[The builder](../creator/build.js) stages a fixed list of player files plus the selected avatar data. [NSIS](../portable.nsi) compresses the release directory into a single EXE. The outer launcher extracts it to a temporary directory and waits for the inner application to exit. The important files inside the extracted application are shown below.

```text
Desktop Avatar.exe                     Electron host for the player
resources/
  app.asar/                            JavaScript and data archive
    package.json
    main.js                            Window, IPC and the speech process
    bridge.js                          Narrow renderer API
    recognition.js                     Microphone permission and Whisper invocation
    answer.js                          Retrieval, evidence selection and citations
    rerank.js                          Model loading, tokenization and scoring
    profile.json                       ID, Windows voice name and optional speaker profile
    voice.js                           Optional voice conversion
    book.json                          Ordered knowledge snapshot
    ui/
      portrait.png                     Prepared face with transparency
      points.js                        Face landmarks and portrait height
      index.html, style.css            Transparent window controls
      chat.js, mic.js                  Questions, cancellation and playback
      dsp.js, viseme.js                Audio features and mouth targets
      motion.js, rig.js                Speech emphasis, facial expression and pose
      raster.js, render.js             CPU mesh drawing and lip compositing
  Speech.exe                           .NET System.Speech helper
  ggml-base-q5_1.bin                   Whisper model
  stt/                                 whisper-cli.exe and required DLLs
  ranking/
    reranker.onnx, qa.onnx             Local answer models
    openvoice-*.onnx                   Optional reference encoder and tone converter
    reranker-vocab.txt                 Shared WordPiece vocabulary
    node_modules/                      Native Windows x64 ONNX Runtime and bindings
    MODEL-NOTICES.txt                  Model attribution and license references
  VOICE-NOTICES.txt                    Speech recognition and optional voice model notices
```

Native executables, libraries and models reside outside the ASAR archive so the operating system and model runtimes can open them directly. The Creator, Python crawler, document parsers and MediaPipe preparation models stay on the build machine. The package contains a processed portrait and extracted text. It can run after the original files have been moved.

## Process boundaries

```mermaid
flowchart LR
  subgraph renderer["Sandboxed renderer"]
    Controls["Chat, mic, mute and cancel"]
    Audio["Web Audio playback"]
    Canvas["Canvas and face rig"]
    Worker["DSP worker"]
    Audio --> Worker --> Canvas
  end
  Bridge["Preload bridge"]
  subgraph main["Electron main process"]
    Host["Window and IPC handlers"]
    Index["In-memory source index"]
    Models["ONNX Runtime on CPU"]
    Host --> Index
    Index -->|Candidate scoring| Models
  end
  Controls <-->|Requests and results| Bridge
  Bridge <--> Host
  Bridge -->|WAV and timing| Audio
  Host <-->|One recording per process| Whisper["whisper-cli.exe"]
  Host <-->|Persistent pipes| Speech["Speech.exe"]
  Speech --> Voice["Installed Windows voice"]
  Data["book.json"] --> Index
```

[The main process](../player/main.js) opens a transparent, always-on-top window, prevents navigation and new windows, and starts a persistent Windows speech helper. It initializes the book and numbered-section index while the UI loads. The two ONNX sessions remain lazy. It uses an Electron profile keyed by the avatar ID and a single-instance lock.

The renderer runs with context isolation and sandboxing, without Node integration. [The preload](../player/bridge.js) exposes only the operations below. [The recognition handler](../player/recognition.js) restricts media access to audio on the expected local page and checks the sender before it starts recognition.

| Operation | Input and result | Important limit |
| --- | --- | --- |
| `ask` | Question text → answer text, optional display formatting and source | Player forwards at most 400 characters |
| `transcribe` | PCM WAV and language → plain text | One recognition job at a time, 45-second helper timeout |
| `cancelMic` | Abort active transcription | The renderer also stops capture and ignores stale results |
| `speech` | One text segment → WAV bytes and optional phoneme times | 600-character IPC ceiling, 18-second helper timeout |
| `control` | Stop speech, minimize, close or change pointer handling | Only the implemented commands have an effect |

## Request sequence

```mermaid
sequenceDiagram
  actor User
  participant UI as Player window
  participant Main as Electron main
  participant STT as Whisper
  participant KB as Local index
  participant Rank as ONNX models
  participant TTS as Windows speech
  alt Spoken question
    User->>UI: Click mic and ask
    UI->>UI: Stop reply, capture, release mic
    UI->>Main: PCM WAV and language
    Main->>STT: Pipe audio to one local process
    STT-->>Main: Transcript
    Main-->>UI: Recognized question
  else Typed question
    User->>UI: Enter text
  end
  UI->>Main: Ask question
  Main->>KB: Route and retrieve
  opt Direct question with candidates
    KB->>Rank: MiniLM relevance scores
    Rank-->>KB: Scores for up to 40 candidates
    opt Eligible factual question
      KB->>Rank: BERT answer evidence
      Rank-->>KB: Scores for up to 7 finalists
    end
  end
  KB-->>Main: Answer or insufficient evidence
  Main-->>UI: Text and available citations
  UI-->>User: Display complete answer
  opt Spoken replies enabled
    loop One segment at a time
      UI->>Main: Synthesize segment
      Main->>TTS: Text via existing helper
      TTS-->>Main: WAV and optional timing
      Main-->>UI: Prepare motion and audio
      UI-->>User: Speak and animate
    end
  end
```

### 1. Capture and transcription

[The microphone controller](../player/ui/mic.js) opens the mic only after a click. It uses an AudioWorklet where available and a compatibility path otherwise. It measures signal energy, finishes after a pause of about one second, stops after eight seconds without speech and limits the recording to about 30 seconds. A second click finishes a question. Escape, typing or hiding the window cancels capture.

The renderer releases the mic before recognition, averages samples into a 16 kHz mono 16-bit PCM WAV and sends it over IPC. The main process validates the format and bounds, then pipes the recording into whisper.cpp. The recognizer takes a two-letter language hint from the UI locale and returns text on stdout. No cloud recognizer or audio upload is used by either Electron page. Both supply the local transcription callback, so the shared module’s browser recognition branch is inactive. No speech is captured for a typed request.

### 2. Knowledge and routing

[The importer](../creator/content.mjs) creates ordered records with `t` for text and `loc` for the source. Website entries also use `title` and `web`. Web addresses are evidence labels during playback. [The answer engine](../player/answer.js) builds in-memory term counts, inverse document frequencies, website groupings and numbered-section offsets. There is no hosted vector database.

| Question path | How the answer is produced |
| --- | --- |
| Greetings or letter practice | Return a built-in response |
| Numbered chapter, passage or verse range | Find the heading, join text across chunks and preserve page offsets. Use sequential verse markers for ranges. |
| Website summary, general overview or multiple requested aspects | Score terms and structure, select complementary excerpts, remove duplicates and cite the included sources |
| Direct factual question | Collect candidate sentences with lexical and contextual rules, rerank them and check answer evidence where applicable |
| Weak or missing evidence | Report that a reliable answer could not be found. A model runtime failure has its own error response. |

**Numbered passages bypass the model input window.** The player can return an entire section without sending every verse to an ONNX model. The displayed passage stays complete as the player divides it into speech segments. Each question is evaluated independently.

### 3. Model inventory and limits

| Packaged file | Bytes | Role |
| --- | ---: | --- |
| `ggml-base-q5_1.bin` | 59,707,625 | Multilingual Whisper base Q5_1 via whisper.cpp. Transcribes one recording. |
| `ranking/reranker.onnx` | 23,143,499 | Quantized MS MARCO MiniLM L6 v2 cross-encoder. Scores question–passage pairs. |
| `ranking/qa.onnx` | 110,075,318 | Quantized BERT base uncased trained on SQuAD 2.0. Compares answer-span evidence with the no-answer score. |

[The scorer](../player/rerank.js) runs ONNX Runtime 1.22.0 with the CPU provider. It reuses sessions, encodes up to 96 question tokens and 192 passage tokens per pair, sorts by size and runs batches of up to eight pairs. The current direct-answer path sends up to 40 candidates. For matching question forms such as *who*, *where* and *when*, it checks up to seven finalists. The QA scorer considers spans up to 40 tokens long. It contributes a confidence score, while the displayed answer uses source text. These internal limits are distinct from the chat field’s character limit.

See [model provenance](../MODEL-NOTICES.txt), [voice notices](../VOICE-NOTICES.txt) and [the pinned asset hashes](../setup.js). The CPU runtime, speech helper and face renderer are software components separate from the three standard model files.

### 4. Speech and motion

The [voice picker](../creator/voice.mjs) accepts microphone PCM or decoded audio and resamples it to 22,050 Hz mono. The [local converter](../player/voice.js) validates a 4 to 20 second sample and derives a 256-value embedding. Custom exports store this sensitive, reusable profile in the readable archive. They exclude the sample. Questions go to Whisper only and never train or update the profile. Both capture modes prefer a built-in array and fall back to the Windows default when necessary.

Custom profiles add the OpenVoice V2 reference encoder (836,521 bytes) and converter (32,664,984 bytes). The player derives a source embedding from Windows speech for each segment, converts to the target tone on CPU and retains the sample count at 22,050 Hz. This preserves phoneme timing. Shorter text segments limit the wait for converted speech. The built-in voice path skips both models.

[Speech.cs](../Speech.cs) selects the installed voice, warms it silently and stays available for successive segments. Each request is a Base64 line containing UTF-8 text. The response has two little-endian 32-bit lengths followed by WAV data and optional timing JSON. Supported US English voices can provide phoneme timing. The player checks timing against decoded audio duration and falls back to estimated alignment if necessary.

[Chat playback](../player/ui/chat.js) prefers a short opening phrase, then prepares longer segments of up to 440 characters. While one segment plays, the player prepares the next. [DSP](../player/ui/dsp.js) and [visemes](../player/ui/viseme.js) drive the [rig](../player/ui/rig.js) and [renderer](../player/ui/render.js) using the audio clock. Worker failure falls back to local processing. A new question stops playback, invalidates stale work and cancels queued speech. Muting keeps the speaker visible under a red slash and leaves voice input available.

The Creator's **Listen** preview and the player both use the [motion planner](../player/ui/motion.js). It uses pitch, energy and pauses to time brow raises, blinks and nods. Lip closures follow the phoneme timing directly. A continuous posture clock bridges speech segments. The [CPU renderer](../player/ui/raster.js) moves the hair and head together and limits jaw deformation to the face. These controls use the existing audio and landmarks without an extra model or network call.

## Failure boundaries

| Symptom | First check |
| --- | --- |
| A recent website change is missing | Reimport the site, review the saved pages and build a new EXE |
| A chapter is incomplete | Check extraction order, heading recognition and sequential verse markers in the source |
| Typed input works but recording fails | Check Windows microphone access, the input device and the packaged speech-recognition assets |
| A direct question fails but a numbered reference works | Check both ONNX files, the vocabulary and the native CPU runtime in the same export |
| Speech sounds different on another computer | Check which Windows desktop voices are installed |
| Text appears without speech | Check the mute control, Windows audio output and the local speech helper |

For an end-to-end check see the [offline verification procedure](offline-checks.md).
