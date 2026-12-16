# High-level design of Avatar Desktop

[Architecture index](README.md) · [Implementation details](architecture.md) · [Offline checks](offline-checks.md)

## Purpose

An author creates one Windows avatar from a portrait, a voice selection and selected sources. A recipient opens one portable EXE, asks questions by typing or speaking, and reads or hears the answers. The avatar is a transparent, movable desktop window. The recipient has no authoring controls.

## System context

```mermaid
flowchart TB
  subgraph build["Author computer · Avatar Desktop Creator"]
    direction TB
    Setup["First setup and asset checks"]
    Face["Portrait preparation"]
    Sources["Import files, pasted text or websites"]
    Preview["Preview questions against selected content"]
    Pack["Electron and NSIS packaging"]
    Setup --> Face
    Setup --> Pack
    Sources --> Preview
    Sources --> Pack
    Face --> Pack
    Voice["Windows voice name"] --> Pack
    Sample["Optional uploaded or recorded voice"] --> Tone["Local speaker profile"] --> Pack
  end
  Hosts["Package and model hosts"] -->|Initial downloads| Setup
  Web["Public websites"] -->|When an author imports a URL| Sources
  Pack --> Exe["Portable Windows EXE"]
  subgraph run["Recipient computer · offline operation"]
    direction TB
    Launch["Extract and launch the player"]
    Ask["Type a question or record one"]
    Search["Find answers in the packaged snapshot"]
    Reply["Show answer and source"]
    Speak["Optional local speech and lip sync"]
    Launch --> Ask --> Search --> Reply
    Reply --> Speak
  end
  Exe --> Launch
```

The arrows into the Creator describe authoring dependencies. The exported player has no live website connection, remote chat endpoint, model download step or local HTTP service. Its window loads local files and communicates with Electron’s main process through a restricted preload bridge.

## Responsibilities

| Stage | What happens | Output |
| --- | --- | --- |
| Provision | Install Node dependencies and cache verified models, recognition tools, the importer and packaging tools. Compile the Windows speech helper. | Build assets on the author’s PC |
| Prepare portrait | Detect one face with MediaPipe Face Landmarker, refine mouth points and remove the background when needed. Preserve an existing alpha channel. | Transparent PNG and rig coordinates |
| Collect evidence | Extract readable document text and pasted notes. For URLs, the Creator fetches public pages and records the source of each text block. | Ordered text chunks with source labels |
| Preview | Use the same lookup code, ranker and local microphone implementation that the player uses. | An answer and its source for author review |
| Export | Select the player files, include the processed portrait, voice name, knowledge and inference assets, and compress the Windows runtime. | One portable EXE for one avatar |
| Run | Extract the app locally, open the transparent player, prepare its search index and voice, and process questions on demand. | Text, citations when available, optional speech and motion |

## Network and data boundaries

| Operation | Internet needed? | Data involved |
| --- | --- | --- |
| First Creator setup | Yes, with an empty cache | Packages, model weights and build tools |
| Import or refresh a website | Yes, the requested site must be reachable | The importer requests the selected public pages. Coverage depends on crawl limits and page accessibility. |
| Prepare local files, preview a saved snapshot and export | No, once dependencies are present and no URL import is pending | Portrait, file text, notes and cached models |
| Start a finished export, ask questions and hear replies | No | Embedded content, local microphone audio and a Windows desktop voice |
| Add a missing Windows voice | May require Windows downloads | The player falls back to the default installed voice if it cannot select the requested one. |

**Offline operation and confidentiality are separate concerns.** Anyone with a copy of the EXE can recover the processed image, face coordinates, extracted text, source names and URLs. Give the EXE only to recipients authorized to see that material. The app uses temporary extraction storage and a per-avatar Electron profile. An offline deployment still needs writable local storage.

The player does not save question recordings as WAV files. It captures one question on demand, passes the audio to a local process and releases the microphone. No application network connection is necessary for these features. Operating-system services, antivirus, drivers and third-party voice providers have their own behavior. A deployment requiring zero network traffic should enforce and verify that policy on the target PC.

## Design decisions and trade-offs

- **Snapshot at export time.** Answers remain available during a network outage. An updated site or document requires a new export. The snapshot can omit unvisited, blocked or dynamically rendered pages.
- **Extractive answers.** Source excerpts and numbered passages keep wording close to the original. Ranking can still choose the wrong text. The player does not perform open-ended reasoning, browse for new facts or learn from conversations.
- **Conditional inference.** Direct references, greetings and some summaries avoid neural scoring. Whisper runs only for voice input. The two answer model sessions load on demand, which can make the first factual query slower.
- **Local rendering and speech.** The portrait is prepared once. Windows synthesizes audio. For a personal voice, OpenVoice V2 converts the tone on the CPU. JavaScript animates the prepared face. The EXE includes a reusable profile for personal voices and leaves out the recording. Restrict distribution to trusted recipients. The voice can differ between computers, and a missing microphone does not prevent typed chat.
- **Standalone distribution.** Bundling the models and native libraries increases EXE size and extraction time. Recipients do not need to install Node.js, Python, Ollama or a separate model server.

## Implementation map

Start with [Creator setup](../setup.js), [portrait preparation](../creator/prepare.mjs), [source selection](../creator/app.mjs) and [packaging](../creator/build.js). At runtime follow [player startup](../player/main.js), [answer selection](../player/answer.js) and [chat controls](../player/ui/chat.js). The [runtime architecture](architecture.md) gives the request sequence and model limits.
