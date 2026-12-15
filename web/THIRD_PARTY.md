# Components and sources

Application logic is adapted from the local copies of [Avatar Desktop](https://github.com/sanfrancisco2026/avatar_desktop) and [Avatar Binary](https://github.com/sanfrancisco2026/Avatar_binary). See [bundled notices](app/licenses/) for the licenses and model cards. The links below are for source attribution only. The app loads the distributed files locally.

| Component | Use and source |
| --- | --- |
| ONNX Runtime Web 1.22 | [Microsoft ONNX Runtime](https://github.com/microsoft/onnxruntime/tree/v1.22.0), MIT. See the ORT license and third-party notices. |
| MS MARCO MiniLM L6 v2 and deepset BERT SQuAD 2 | Quantized ONNX model attribution and licenses are in [MODEL-NOTICES](app/licenses/MODEL-NOTICES.txt). |
| MediaPipe Tasks Vision 0.10.14 | [Google MediaPipe](https://github.com/google-ai-edge/mediapipe), face landmarker and selfie segmentation, Apache 2.0. |
| English Vosk | [Vosk API](https://github.com/alphacep/vosk-api), [small-en-us-0.15](https://alphacephei.com/vosk/models), [vosk-browser 0.0.8](https://github.com/ccoreilly/vosk-browser), Apache 2.0. The archive is repacked as a model directory in tar.gz format. The WebAssembly worker was separated, redundant synchronization disabled and dynamic bindings replaced with static JavaScript in [tools/vosk.py](tools/vosk.py). |
| Whisper Base Q5_1 | [whisper.cpp](https://github.com/ggml-org/whisper.cpp) via [@transcribe/shout 1.0.7](https://github.com/transcribejs/transcribe.js), MIT. See [VOICE-NOTICES](app/licenses/VOICE-NOTICES.txt) and [shout](app/licenses/shout.txt). |
| Piper speech | [vits-web 1.0.3](https://github.com/diffusionstudio/vits-web) and [piper-phonemize](https://github.com/rhasspy/piper-phonemize) are MIT. The [piper-wasm 1.0.0](https://www.npmjs.com/package/@diffusionstudio/piper-wasm) phonemizer uses [eSpeak NG](https://github.com/espeak-ng/espeak-ng), [GPL v3 or later](app/licenses/gpl-3.0.txt). Check corresponding source requirements before redistribution. |
| Piper models | [Kristin](app/licenses/kristin.md) and [Joe](app/licenses/joe.md) are US English medium voices. Their cards identify public-domain LibriVox and CC0 source datasets, respectively. [Piper voices](https://huggingface.co/rhasspy/piper-voices) |
| Documents | [PDF.js](https://github.com/mozilla/pdf.js), Apache 2.0. [fflate](https://github.com/101arrowz/fflate), MIT. |
| Fonts | DM Sans and Manrope via [Fontsource](https://fontsource.org/), SIL Open Font License. |

The [Apache License 2.0](app/licenses/MiniLM-LICENSE.txt) is bundled along with component-specific notices.
