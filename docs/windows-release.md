# Publishing the Windows app

People get it from the Microsoft Store, in two ways the website offers: Microsoft's own small installer,
which fetches the app from the Store, and the app's Store page. The Store signs the app, so Windows
shows no warning, and it keeps the app up to date. The Store page and the product ID are in
`site-src/releases.json`, under `windows`.

1. Put the new version in `desktop/package.json`.
2. Run **Windows app** from `main` with *store* on. It builds the app for Intel, AMD and Snapdragon PCs, adds the
   Google sign-in file and tests all of it. The file for the Store is `Notebooks-<version>-store.msixbundle`,
   in the run's download `windows-store`.
3. In Partner Center open **SoM Notebooks**, start a submission and upload that file under Packages. The texts
   and pictures are in `docs/microsoft-store/`. The age rating questions, the prices and the submission itself
   are the owner's.
4. When Microsoft has approved the first version, set `windows.state` in `site-src/releases.json` to `out`.

`windows-installer` in the same run is an ordinary installer for trying a version before the Store has it.
It has no signature, so Windows asks before it opens, and a PC with Smart App Control on refuses it. It is
not on the website.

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
