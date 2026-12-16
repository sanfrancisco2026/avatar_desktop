# Avatar Desktop architecture

**A finished Windows avatar can answer typed and spoken questions without internet access.** It searches text saved at export time. The microphone, answer scoring, speech synthesis and face animation all run on the recipient’s computer.

| Read this | To understand |
| --- | --- |
| [High-level design](HLD.md) | What the Creator builds, what the recipient runs and where data crosses a network |
| [Runtime architecture](architecture.md) | Components, model selection, process boundaries, sequence diagrams, data formats and failure handling |
| [Offline verification](offline-checks.md) | How to check a particular export, reproduce a voice test and interpret results |

## Which models run?

| Task | Implementation | When it runs |
| --- | --- | --- |
| Understand speech | Whisper **base**, multilingual, Q5_1 quantization, via whisper.cpp | Once for a spoken question after recording ends |
| Rank saved passages | MS MARCO MiniLM L6 v2 cross-encoder | When a direct question has candidate passages to score |
| Check answer evidence | BERT base uncased, fine-tuned on SQuAD 2.0 | For selected factual questions after reranking |
| Speak | Windows desktop voice through System.Speech | When spoken replies are enabled |
| Approximate a sample voice | OpenVoice V2 reference encoder and tone converter on CPU | Only for a personal voice, at setup and when speaking |
| Move the face | Audio analysis, phonemes, visemes and a 2D rig | During playback, with a separate idle animation |

The three standard model files total **192,926,442 bytes** before compression. Custom voices add 33,501,505 bytes of model weights and a reusable 256-value speaker profile. The EXE also includes Electron, native libraries, the player, the knowledge snapshot and the processed portrait. The selected Windows voice is referenced by name. The target PC supplies the voice.

**No generative chat model is required.** Answers come from source excerpts, numbered passages and a few built-in replies. For example, a recognized chapter request can bypass both answer models. If a page changes online, import it again and export a new avatar.

This directory describes the microphone-enabled Electron player introduced in [8df5d54](https://github.com/sanfrancisco2026/avatar_desktop/commit/8df5d541b0015d8f222bcd67e9a463f8193172f1). Older exports can contain different components. The [Talking Avatar Studio architecture](https://github.com/sanfrancisco2026/Avatar_binary/tree/main/arch) describes a separate Python application with optional generative models and online services.
