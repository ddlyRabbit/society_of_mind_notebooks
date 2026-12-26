# Website screens

Takes the pictures and short films on the Notebooks website from the running app, with invented notes only.
Pushing to `website-capture` runs `.github/workflows/website-screens.yml` and saves the results on `website-shots`.

- `scene.py` makes the sample notes (`scene.json`), `pdf.py` the sample PDF.
- `desktop.cjs` drives the packaged Ubuntu app. `phone.cjs` drives the same screens at phone and tablet sizes.
- `talk.txt` is an invented meeting, spoken by computer voices. The app records it and writes the transcript and summary itself.
