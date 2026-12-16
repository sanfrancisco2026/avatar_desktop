# Avatar Studio for web

Create a talking avatar, give it saved sources and ask questions by voice or text. The browser runs the models and facial animation locally on the CPU. No dedicated GPU or WebGL is required. This folder is independent of the two desktop applications.

![Chat with the built-in guide](docs/studio.png)

## Get the complete app from GitHub

Install [Git LFS](https://git-lfs.com/) and clone the repository to include the speech, search and face models. GitHub's source ZIP may contain small pointer files in place of those assets.

```powershell
git lfs install
git clone https://github.com/sanfrancisco2026/avatar_desktop.git
cd avatar_desktop/web
git lfs pull
python -B serve.py --open
```

If you already have a clone, run `git pull --ff-only` and `git lfs pull` before starting the updated version. The complete standalone Avatar Studio Web ZIP already includes the models.

## Run on Windows

1. If you received a ZIP, extract the whole folder first. Use a normal Edge or Chrome browser profile, with Python 3.10 or newer available on the computer.
2. Double-click **Start Web.cmd**. Alternatively, run `python -B serve.py --open` from this directory. The launcher binds only to this computer.
3. Open [Avatar Studio](http://127.0.0.1:7878/) and wait for **Offline ready**. Keep the launcher running until setup finishes. The first visit copies about 443 MB of files from this folder into the browser. Allow extra space for your library and model updates.
4. Bookmark that address or use the browser's **Install app** action. After setup you can stop the launcher and reopen the bookmark offline in the same profile. Use the same address and port every time. Each browser profile and origin has separate storage.

Opening `index.html` from the filesystem skips the local web origin required for offline installation. No account, API key, npm install or remote model download is required to run the included build.

## Try it

- Click a suggestion to ask Mira about the app. Click **Open avatar** for a saved `.avatar` package. Importing saves a copy in **Library**.
- For a Bible avatar with the corresponding text, try “Please provide Psalm 91”, “Psalm 91 verses 1 through 16” or “John 3:16”. Click **Sources** under a reply for the location. Long answers scroll, and the player reads consecutive sections until stopped.
- Click the microphone, allow access and speak in English. Pause or click again to finish. Escape cancels. Click **Offline ready** to switch between Vosk and Whisper Base. On a narrow screen the green dot opens these settings.
- Mute disables automatic reading. **Replay** requests speech for one answer. **Stop** interrupts a long answer. Try “Pronounce B, P, M, Y” for an articulation check.
- Click the expand button on the portrait or choose **Open player** on a Library card to show the conversation without the editor. Escape returns to Chat. [Player view](http://127.0.0.1:7878/#player) reopens the active avatar. The web player uses a browser window. A transparent, draggable Windows desktop overlay is a feature of the separate Electron app.

## Make and share an avatar

1. Open **Creator** and choose a JPG, PNG or WebP portrait of one person, or keep the sample. The Creator removes the background automatically. **Save PNG** downloads the transparent portrait. A regular browser window can show white behind transparent pixels. Choose a name, voice and speed. Use **Listen** for a preview.
2. Add one or more documents, notes or website snapshots. Use a text-based PDF, DOCX, TXT, Markdown, CSV, HTML or a saved site JSON file. Scans need OCR before import. The document limit is 30 MB per file and portraits can be up to 20 MB.
3. For fresh online content, start the launcher, enter the public HTTP or HTTPS address under **Website**, choose a page limit and click **Import site**. Only this explicit action uses the launcher to reach an external website. It checks robots rules and reads public HTML or plain text, following in-scope links and sitemaps for multipage imports. Authentication, JavaScript-only pages, blocked paths and crawl limits can leave content out. Review page counts, then open the source list in Chat to inspect the captured addresses. The text is saved as a snapshot. There is no background refresh.
4. Test a typed or spoken question. **Save & chat** stores the avatar in this browser. **Export .avatar** downloads a copy you can open on another device with this web app installed. Library also supports edit, export and delete.

A web avatar package contains the portrait, facial landmarks, voice name, speed and extracted source text. The shared runtime and editor are separate. Open an older web avatar and export it again to keep the updated background removal. Facial expression improvements apply automatically to every avatar. A package is readable data, so share it only with people who should see its contents. Keep exported backups. Site data can be lost if a browser clears storage. Offline settings lets you request persistent storage.

## Offline behavior

Search selects passages and checks relevance against the saved sources. It can miss an answer or return an incomplete match. It does not run a free-form language model or browse at question time. The browser keeps the chat transcript in memory. Recording starts only when you use a microphone button. A short recording stays in memory for transcription.

The installed service worker serves app requests from its verified cache. Browser-controlled service worker update checks can still contact the launch address when it is available. Chat and local imports keep working when the server and internet are unavailable. To replace app files with a newer local build, close other tabs, start the updated launcher and use **Offline ready → Reinstall app files**. Export backups first.

See [architecture and verification](arch/README.md), [third-party components](THIRD_PARTY.md), and [the sample artwork](ART.md).
