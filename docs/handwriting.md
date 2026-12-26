# Handwriting to text

- **Android and iPhone:** Gemma 4 E4B, the model that also writes meeting notes. The page is split into lines (`web/page-cleanup.mjs`), each line's ink alone is drawn as a small picture, and the model copies it. PDF pages, typed text and photos are never part of the picture. `web/src/phone-gemma.js` holds the request, `GemmaNative.java` + `GemmaEngine.kt` and `GemmaNative.swift` run it through Google's LiteRT-LM on the graphics processor, or on the CPU where that fails.
- **Computers:** Gemma 4 E4B with its picture part (560 MB), on a graphics card or without one, in the background. Browsers have no reader.
- A drawing, an equation or a line that cannot be read stays ink. Converted lines keep the pen's colour and place, and Undo brings the ink back.
- Text converted by an earlier version is ordinary text in the notebook. It does not depend on any reader.

## What a phone needs
The file is 3,659,530,240 bytes; about 4.5 GB must be free. Google's own app offers this model on phones with 12 GB of memory, so Android phones below that get a clear message instead of a download. iPhones from 8 GB are let in, but the model only starts while 3.9 GB are free for the app; Google measured 3.4 GB in use on an iPhone 17 Pro.

## Checks
- `tests/phone-gemma.test.mjs`, `tests/handwriting.test.mjs`: what is sent, what is accepted, refusals. No model.
- `tests/phone-model-check.py`: the real file, on a Linux computer, asked what the app asks.
- `tests/android-journey.cjs`: the installed app on an emulator, download included, then offline.
- Not covered by any of these: speed, heat and memory on real phones, and real people's handwriting.
