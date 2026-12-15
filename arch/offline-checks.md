# Offline verification for a generated Windows avatar

[Architecture index](README.md) · [High-level design](HLD.md) · [Runtime architecture](architecture.md)

## What the claim covers

A completed, microphone-enabled Electron export can open, look up saved content, transcribe speech, synthesize replies and animate the avatar without internet access. This statement covers the exported application on a supported Windows PC with local audio components. Initial Creator provisioning and public website imports have separate network requirements.

**Offline-capable** describes a functional requirement. A guarantee of zero traffic from an entire PC requires a separate network audit. A renderer request log cannot measure Windows, drivers, native processes, endpoint protection or third-party voice packages.

## Repeatable acceptance test

Use a disposable test machine or VM with a local Windows desktop voice. Prepare the export on the author machine first. Include a document with a known factual answer, a numbered section spanning more than one chunk, and optionally a website with a distinctive sentence. Record the expected answer and source for each case. Use non-sensitive test content.

1. Copy only the generated EXE to the test machine. Start with a fresh Windows user profile, enough writable temporary storage and no Creator installation. Disconnect external networking in the test environment before first launch.
2. Open the EXE. Confirm that the transparent avatar and question box appear without a sign-in, configuration wizard, download or request for an API key.
3. Run the following checks. Record the EXE hash, Windows version, voice name, expected source and observed outcome.
4. Close and reopen the app with networking still disconnected. Repeat a direct factual question to distinguish installed resources from a service that was available only on a previous run.

| Check | Expected observation |
| --- | --- |
| Ask for the complete numbered section | The answer crosses source chunks when necessary, ends at the next recognized heading and cites the saved location |
| Ask a specific question beginning with *Who* or *When* | A relevant excerpt or an insufficient-evidence response appears. Compare against a known positive fixture to exercise ranking. |
| Ask about the saved site | The saved text is searchable and the URL identifies the source without reopening the site |
| Click the mic and ask a known question | Listening ends after a pause, the recognized words appear briefly and the same question path is used as for typing |
| Start another recording and press Escape | The mic stops and no stale question is submitted |
| Mute the speaker and ask by voice | A red slash overlays the speaker. The spoken question is accepted and the reply is silent. |
| Unmute, then enter a long question and interrupt the reply | The speaker and face follow the current response. Superseded audio stops. |
| Try an unsupported fact | The app should avoid claiming evidence it does not have. Record any irrelevant excerpt as a retrieval error. |

A physical microphone check matters. A generated WAV can test recognition and playback handling, but cannot establish real microphone quality, permissions, accent coverage or background noise performance.

## Checks performed on the reference build

The following observations apply to a Windows export built from the microphone-enabled player at [8df5d54](https://github.com/sanfrancisco2026/avatar_desktop/commit/8df5d541b0015d8f222bcd67e9a463f8193172f1). Personal avatar data and the executable are excluded from the repository.

- Verified that the staged player and inference resources matched the files inside the compressed EXE by SHA-256. Checked the ASAR player source against the checkout and the model digests against [setup.js](../setup.js).
- Loaded the packaged ASAR and its native resources in Electron with an isolated profile, offline network emulation and a request filter that rejected external web and WebSocket requests.
- A typed chapter request returned the final verse without calling either ONNX scorer. A synthetic voice question passed through the mic controller and local recognizer. The direct-answer path scored 40 candidates and checked seven finalists. The player prepared a nonempty audio buffer and a phoneme-aligned animation track.
- The Electron session filter observed zero external requests during those cases. The harness muted speaker output. The test covered the packaged application. It did not measure full-machine traffic or use the physical microphone.

## Inspecting a build

For a local staging directory, inspect the resource paths in [the package layout](architecture.md#artifact-layout). In PowerShell, replace the example paths with paths to the build under test.

```powershell
Get-FileHash -Algorithm SHA256 -LiteralPath 'C:\Test\Avatar.exe'
$resources = 'C:\Test\release\resources'
Get-FileHash -Algorithm SHA256 -LiteralPath @(
  (Join-Path $resources 'ggml-base-q5_1.bin')
  (Join-Path $resources 'ranking\reranker.onnx')
  (Join-Path $resources 'ranking\qa.onnx')
)
```

The Creator removes its temporary staging directory when the build finishes. Inspect a retained test copy or the extracted application while it is running. Different exports have different hashes because the generated profile contains a new identifier and the content can vary. Compare each model hash with its entry in the setup script for the relevant source revision.
