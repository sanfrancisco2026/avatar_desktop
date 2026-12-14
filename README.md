# Avatar Desktop

Build a portable Windows x64 Electron chatbot from a portrait, an installed voice and your own documents. The creator runs locally. Each exported EXE opens directly into a transparent, draggable avatar with a chat box. The editor, file pickers and build tools stay on the creator's PC.

## Start the creator

To check pronunciation in a newly exported avatar, type **Pronounce B, P, M, Y**. The player uses US English phoneme timings when the Windows voice supplies compatible events. Otherwise it estimates timing from the reply and its audio. Rebuild older EXEs to include the new speech helper.

1. Use Windows 10 or 11 x64 with .NET Framework 4.8 and [Node.js x64](https://nodejs.org/) 22.22 or newer.
2. [Download the source ZIP](https://github.com/sanfrancisco2026/avatar_desktop/archive/refs/heads/main.zip) and extract it.
3. Double-click **Start Creator.cmd**. The first launch needs internet for npm packages, Electron, MediaPipe models and NSIS. Allow about 2 GB of free disk space. The setup script checks SHA-256 hashes for the models and NSIS.

Or run these commands from the extracted directory in PowerShell.

```powershell
npm.cmd ci
npm.cmd start
```

## Create and save an avatar

1. Choose a JPG, PNG or WebP with one clear, front-facing face. Review the background removal in the preview. A transparent PNG works too.
2. Choose a Windows desktop speech voice and click **Listen**. The EXE remembers the voice name. If that voice is unavailable on another PC, Windows uses its default voice.
3. Import a public website, add text-based PDF, DOCX, TXT, Markdown or CSV documents, or paste notes. You can combine all three. Scanned PDFs require OCR before import. Use UTF-8 for plain text.
4. Click **Generate & save EXE** and choose a filename. Wait for compression to finish, then click **Show in folder**. The local save dialog is the download step.
5. Open the EXE on a Windows x64 PC. No Node.js, API key or server is required. The unsigned launcher may trigger a Windows warning. It unpacks Electron in the temporary folder before opening the avatar.

Drag the avatar to move it. Type a question and press Enter. The speaker toggles speech. Esc dismisses an answer. Use the minus button to minimize and the side × to exit.

The player prepares the passage index, Windows voice and audio device when it opens. Long answers appear in full while the avatar starts speaking a short opening phrase. It prepares the following audio and lip movements in the background. Ask another question to interrupt playback. Rebuild earlier exports to include these changes.

## Website snapshots

Enter a public URL under **Knowledge base**. Choose **This page only** or a site limit, then click **Import site**. Review the page counts and expand **View URLs** to inspect the sources and up to ten errors. Remove a snapshot with ×. Importing the same starting page again replaces its previous snapshot on success.

The creator uses a hash-checked Windows Python runtime downloaded during setup. It reads public HTML and plain text, follows links within the same hostname (including its www variant), checks robots.txt and looks for sitemaps. The default is 200 page requests, with up to 1,000 selectable. Imports also have limits of 4 MB per response, 10 million text characters, 16 sitemap files and approximately 15 minutes. The creator reports partial imports. Use individual URLs for missed pages, or upload downloadable documents separately. Pages behind sign-in, client-rendered text, multimedia and blocked pages may be missing.

The portable player receives text, page titles and URLs. It does not need the crawler, Python or a live website connection. It selects related sentences from multiple passages and shows source URLs. Try a specific topic with “Give me detailed information about …” or “Briefly describe …”. Reimport and rebuild to refresh outdated content. Review source URLs for sensitive parameters and use only material you may redistribute.

## Privacy and limitations

The build uses local face detection, segmentation and document extraction. The exported app contains the processed portrait, extracted text and source filenames in recoverable form. Anyone with the EXE can extract them. Share only content you have permission to distribute. No photo, book or prebuilt chatbot is included in this repository.

For complete numbered passages, try “Read Psalm 91”, “John 3:16”, “Psalm 91 verses 5–8” or “Read chapter 4”. The player follows recognizable headings across pages and speaks long answers in successive segments. Verse ranges require sequential numbered verses in the source. Rebuild existing EXEs to pick up player updates. Other answers use BM25 search and sentence extraction with source labels. This works best with specific keywords and English text. Questions are independent. There is no generative model or microphone input. Voice synthesis uses Windows desktop voices through System.Speech. The player animates speech with the upstream rig, audio analysis and viseme code.

## Development

- `creator/` contains the Electron creator, MediaPipe preparation, PDF.js and DOCX import, and portable build pipeline.
- `creator/build.js` stages an explicit list of player files plus the generated profile, cutout, points and knowledge base. It packages an ASAR and compiles the NSIS launcher in an isolated temporary directory.
- `player/` contains the transparent chat runtime. Generate it through the creator before running it.
- `setup.js` provisions build dependencies under `.cache/` and compiles `Speech.cs` using the Windows .NET Framework compiler.

Run `npm.cmd test` for retrieval and chunking tests. After setup, run `node node_modules/electron/cli.js tests/formats.js` for in-memory PDF and DOCX extraction tests. For a manual smoke test, add “The observatory opens at noon on Saturdays.” as notes and ask “When does the observatory open?” in the exported app.

## Credits

Adapted from [Avatar_binary at 97a0ea5](https://github.com/sanfrancisco2026/Avatar_binary/tree/97a0ea5ba0fe70db0be5fbf7cd17f3fd420cb895), including the animation, lip refinement, matte and icon assets. Search adapts the extractive path in rag.py. Other components include Electron, MediaPipe Tasks Vision, PDF.js, fflate, NSIS, 7-Zip and rcedit. See their upstream licenses before redistribution.
