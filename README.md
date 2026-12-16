# Avatar Desktop

For the offline browser version, see [Avatar Studio for web](web/README.md). It includes Creator, chat, local speech and portable `.avatar` files. Clone with Git LFS to get the bundled models.

Read the [architecture overview and model inventory](arch/README.md), [high-level design](arch/HLD.md), [runtime architecture](arch/architecture.md) and [offline verification procedure](arch/offline-checks.md).

Build a portable Windows x64 Electron chatbot from a portrait, a built-in or personal voice and a website, uploaded content or both. The creator runs locally. Each exported EXE opens directly into a transparent, draggable avatar with a chat box. The editor, file pickers and build tools stay on the creator's PC.

## Start the creator

After selecting a portrait, click **Listen** to preview the selected voice with the same facial expressions and lip movements as the exported avatar. The eyebrows, gaze and head respond to stresses and pauses. The lower curls move with the head while the collar stays anchored.

To check pronunciation in a newly exported avatar, type **Pronounce B, P, M, Y**. The player uses US English phoneme timings when the Windows voice supplies compatible events. Otherwise it estimates timing from the reply and its audio, including the long “i” and “b” closure in “library.” Rebuild older EXEs to include the new animation and speech helper.

1. Use Windows 10 or 11 x64 with .NET Framework 4.8 and [Node.js x64](https://nodejs.org/) 22.22 or newer.
2. [Download the source ZIP](https://github.com/sanfrancisco2026/avatar_desktop/archive/refs/heads/main.zip) and extract it.
3. Double-click **Start Creator.cmd**. The first launch needs internet for npm packages, Electron, MediaPipe models, the offline search and speech recognition models, and NSIS. Allow about 3 GB of free disk space. The setup script checks SHA-256 hashes for the models and NSIS.

Or run these commands from the extracted directory in PowerShell.

```powershell
npm.cmd ci
npm.cmd start
```

## Create and save an avatar

1. Choose a JPG, PNG or WebP with one clear, front-facing face. Review the background removal in the preview. A transparent PNG works too.
2. Choose **Built-in**, **Upload audio** or **Record** under **Avatar voice**. Click **Listen** to hear a sample reply.
3. Under **Knowledge sources**, choose **Web link** for public pages, **Upload content** for files or pasted text, or **Both** to include at least one of each. Switching modes preserves your inputs during the session. Only sources in the selected mode are used for answers and saved in the EXE.
4. Enter a public URL, upload text-based PDF, DOCX, TXT, Markdown or CSV files, or paste notes as appropriate. Scanned PDFs require OCR before import. Use UTF-8 for plain text.
5. Open **Test a question before exporting** to check the answer and its sources. You can test without choosing a portrait or voice. Testing and exporting automatically import any pending link in the selected mode. A failed import stops that operation so you can fix or clear the link.
6. Click **Generate & save EXE** and choose a filename. Wait for compression to finish, then click **Show in folder**. The local save dialog is the download step.
7. Open the EXE on a Windows x64 PC. No Node.js, API key or server is required. The unsigned launcher may trigger a Windows warning. It unpacks Electron in the temporary folder before opening the avatar.

Drag the avatar to move it. Type a question and press Enter, or click the microphone beside the question box. The speaker toggles spoken replies. A red slash over the speaker means answers appear as text only. Voice input still works when replies are muted. Use the minus button to minimize and the side × to exit.

### Choose the reply voice

- **Built-in** uses a Windows desktop voice directly. This is the fastest option.
- **Upload audio** takes a WAV, MP3, OGG, WebM or FLAC file up to 25 MB. Use at least 4 seconds. The Creator uses at most the first 20 seconds.
- **Record** opens the microphone when you click **Start recording**. Speak for 4 to 20 seconds, then click **Stop recording**. It stops automatically at 20 seconds. Use **Cancel** or Esc to discard the take.

Use only your own voice or one you have permission to use. Aim for 10 to 20 seconds with one speaker and little background noise. Both custom modes create a local voice profile. **Listen** previews a new sentence. Change the base Windows voice to adjust pronunciation and rhythm. The result approximates the sample's tone. The target PC uses its default voice if the chosen Windows voice is missing. Removing the voice, switching modes or closing the Creator clears the current selection.

The first setup downloads about 33.5 MB of additional [OpenVoice V2 models](https://huggingface.co/moonbox-dev/OpenVoiceV2-ONNX). Only custom-voice EXEs include these models. Conversion uses the CPU and can delay spoken replies. The EXE contains a reusable voice profile that someone can extract and use to synthesize other speech. **Share it only with trusted recipients.** The Creator does not save microphone recordings to disk or embed the source audio in the EXE. Uploaded files remain where you selected them.

### Ask by voice

Question input works independently of the reply voice. The Creator and player prefer the built-in microphone array when Windows identifies it, otherwise they use the default recording device. Click the microphone in **Test a question before exporting** or in the exported avatar. Wait for **Listening** and ask one question. Pause for a second or click the red stop button to send it. The recognized question appears briefly above the input. Press **Esc** to cancel recording or recognition. Typing a new question also cancels it. When the mic is idle, Esc dismisses the player’s answer.

Recording begins only on a click, times out after eight seconds of silence and is limited to 30 seconds. The Windows player and preview use the computer’s language setting and process audio locally with whisper.cpp and Whisper base. They pass the recording through memory and discard it after use. A transcription can be wrong, especially for names or numbers. Type the question to correct it. If access fails, check **Windows Settings → Privacy & security → Microphone** and desktop app access.

The first Creator setup downloads the hash-checked recognizer and model. The build PC needs the Microsoft Visual C++ x64 Redistributable. The exported application includes the runtime, the model and the licenses in `VOICE-NOTICES.txt`. Rebuild previous exports to get the microphone.

The preview and avatar use the same offline search. Ask “What are the membership costs, benefits and eligibility requirements?” to get related passages from the selected sources, or “Summarize both sources” for an overview. Add “briefly” to request a shorter answer. Click **Expand** to read long answers. Numbered references identify the origin of each paragraph when multiple sources contribute. The avatar speaks the answer without reading the reference list. Search selects excerpts and removes repeated sentences. It cannot infer missing facts or resolve conflicting statements.

The player prepares the passage index, Windows voice and audio device when it opens. Long answers appear in full while the avatar starts speaking a short opening phrase. It prepares the following audio and lip movements in the background. Ask another question to interrupt playback. Rebuild earlier exports to include these changes.

## How the avatar selects an answer

For a named website, the avatar checks the site name, homepage, feature sections and relevant audience pages before searching individual sentences. FAQ answers keep their conditions and exceptions. Specific factual questions use sentence-level search and local relevance scoring. For questions about people, dates and similar facts, a second model checks for a possible answer in highly ranked sentences. When the evidence is weak, the avatar can say it could not find an answer. Some questions may still match the wrong passage, especially when the material is ambiguous or a page layout is difficult to read.

The two English search models run locally with ONNX Runtime. The creator downloads them during setup and includes them in each EXE. A first search can take longer while the models load. No questions or saved passages are sent to a model service. See MODEL-NOTICES.txt for model sources and license information.

## Website snapshots

Enter a public URL under **Knowledge sources**. Choose **This page only** or a site limit, then click **Import site**. Review the page counts and expand **View URLs** to inspect the sources and up to ten errors. Remove a snapshot with ×. Importing the same starting page again replaces its previous snapshot on success.

The creator uses a hash-checked Windows Python runtime downloaded during setup. It reads public HTML and plain text, follows links within the same hostname (including its www variant), checks robots.txt and looks for sitemaps. The default is 200 page requests, with up to 1,000 selectable. Imports also have limits of 4 MB per response, 10 million text characters, 16 sitemap files and approximately 15 minutes. The creator reports partial imports. Use individual URLs for missed pages, or upload downloadable documents separately. Pages behind sign-in, client-rendered text, multimedia and blocked pages may be missing.

The portable player receives text, page titles and URLs. It does not need the crawler, Python or a live website connection. It selects related sentences from multiple passages and shows source URLs. Try a specific topic with “Give me detailed information about …” or “Briefly describe …”. Reimport and rebuild to refresh outdated content. Review source URLs for sensitive parameters and use only material you may redistribute.

## Privacy and limitations

The build uses local face detection, segmentation and document extraction. The exported app contains the processed portrait, extracted text and source filenames in recoverable form. Anyone with the EXE can extract them. Share only content you have permission to distribute. No photo, book or prebuilt chatbot is included in this repository.

For complete numbered passages, try “Read Psalm 91”, “John 3:16”, “Psalm 91 verses 5–8” or “Read chapter 4”. The player follows recognizable headings across pages and speaks long answers in successive segments. Verse ranges require sequential numbered verses in the source. Rebuild existing EXEs to pick up player updates. Questions are independent. The player uses local retrieval to answer questions. Voice synthesis uses Windows desktop voices through System.Speech with optional offline tone conversion. The player animates speech with the upstream rig, audio analysis and viseme code.

## Development

- `creator/` contains the Electron creator, MediaPipe preparation, PDF.js and DOCX import, and portable build pipeline.
- `creator/build.js` stages an explicit list of player files plus the generated profile, cutout, points and knowledge base. It packages an ASAR and compiles the NSIS launcher in an isolated temporary directory.
- `player/` contains the transparent chat runtime. Generate it through the creator before running it.
- `setup.js` provisions build dependencies under `.cache/` and compiles `Speech.cs` using the Windows .NET Framework compiler.

Run `npm.cmd test` for retrieval, chunking and speech tests. After setup, run the following Electron tests for document extraction and for all three source modes, including preview and export selection. The voice test uses a synthetic Windows voice and a simulated input device with networking disabled.

```powershell
node node_modules/electron/cli.js tests/formats.js
node node_modules/electron/cli.js tests/creator-sources.cjs
node node_modules/electron/cli.js tests/creator-voice.cjs
```

## Credits

Adapted from [Avatar_binary at 97a0ea5](https://github.com/sanfrancisco2026/Avatar_binary/tree/97a0ea5ba0fe70db0be5fbf7cd17f3fd420cb895), including the animation, lip refinement, matte and icon assets. Search adapts the extractive path in rag.py. Other components include Electron, MediaPipe Tasks Vision, PDF.js, fflate, NSIS, 7-Zip and rcedit. See their upstream licenses before redistribution.
