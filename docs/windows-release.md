# Publishing the Windows app

Until the Microsoft Store shows the app, people get our own installer from the website. It has no signature, so
Windows warns them, and a PC with Smart App Control on refuses it. Once the Store has the app, the website offers
Microsoft's small installer and the app's Store page instead. The Store signs the app, so there is no warning, and
keeps it up to date. All addresses are in `site-src/releases.json`, under `windows`.

1. Put the new version in `desktop/package.json`.
2. Run **Release** (`releases.md`). It runs **Windows app**, which builds the app for Intel, AMD and Snapdragon PCs, adds the
   Google sign-in file and tests all of it. The file for the Store is on the release as
   `Notebooks-<version>-windows-store.msixbundle`. Our own installer stays in the run's download `windows-installer`.
3. In Partner Center open **SoM Notebooks**, start a submission and upload that file under Packages. The texts
   and pictures are in `docs/microsoft-store/`. The age rating questions, the prices and the submission itself
   are the owner's.
4. When both Microsoft addresses open the app, set `windows.inStore` in `site-src/releases.json` to `true`. Approved
   and visible in the Store are two steps, and up to a day can lie between them.

## What is different on Windows

The screens are Ubuntu's, unchanged. `desktop/src/windows.cjs` has what is around them.

- **Notes** are in `.societyofmind\notebooks` in the person's folder. The Store's copy and one from the installer
  use the same notes, and only one of them is open at a time. Removing the app leaves them there.
- **Models** are in the app's own folder and go with the app.
- **Graphics chips**: Vulkan for NVIDIA, AMD and Intel, OpenCL for Snapdragon, there for Gemma only: the speech engine's
  OpenCL crashed and then froze the screen on an Android tablet with Qualcomm's chip. Try it on a real PC before it is
  switched on, see `speechGPU` in `desktop/src/model-runtime.cjs`. Every chip of the PC is tried after the
  download. Transcription uses the quickest that heard the same words. Gemma uses a card that answers
  right, or a chip that shares the processor's memory when that is quicker than the processor.
- **NPUs**: the largest part of transcription, on Windows 11 24H2 or later. `desktop/native/npu` has it. It is
  tried when the PC has nothing else to do, and kept when it hears the same words sooner. Microsoft's
  Windows ML fetches the part for the PC's own NPU from Intel, AMD or Qualcomm. That library has
  Microsoft's license for whoever ships it, so it is only in a package made with
  `build-native.py --windows-ml`, after the owner has accepted it.
- **Neither:** the program made for NPUs may still run on the processor, through ONNX Runtime (MIT license), on a PC
  with 12 GB of memory. It is tried in the same way and kept only when it is clearly quicker.
- **Gemma does not run on NPUs.** Intel's needs a separate build of the model and was slower than the graphics chip of
  the same PC. AMD's needs another engine and its own copy of the model. Qualcomm's part of llama.cpp is not
  signed for people's PCs. The graphics chip of those PCs does it.
