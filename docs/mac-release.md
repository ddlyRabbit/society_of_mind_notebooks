# Publishing the Mac app

The Mac app is a disk image on GitHub, for Macs with Apple silicon and macOS 13.3 or later.
Every other Mac opens it only when it is signed with a Developer ID and notarized by Apple.
That needs the paid Apple Developer account, once it is approved.

Only the account's owner can do these, once:

1. In Xcode: **Settings, Accounts**, your team, **Manage Certificates**, **+**, **Developer ID Application**.
2. In the same list, right-click the new certificate and choose **Export Certificate**. Save it as `developer-id.p12` with a password.
3. In the repository's settings make the environment `notebooks-mac-release`, for the branch `main` only, and store:
   - `MAC_DEVELOPER_ID_P12_B64`: `base64 -i developer-id.p12 | pbcopy`, then paste
   - `MAC_DEVELOPER_ID_P12_PASSWORD`: the password from step 2
   - `APPLE_TEAM_ID`, `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID` and `APP_STORE_CONNECT_KEY_P8`: the same as for TestFlight, see ios-release.md
   - `GOOGLE_DESKTOP_CLIENT_JSON`: the same file as for Ubuntu

Then run **Publish the Mac app**. With publish off it only makes the file.

## What is different on a Mac

The screens are the ones in `web/`, unchanged. `desktop/src/mac.cjs` adds what is around them:

- The window's buttons sit in the app's own surface, and the window opens where it was.
- A menu bar with the usual shortcuts, and the Dock's menu. Tooltips say ⌘ instead of Ctrl.
- The red button puts the window away and a recording goes on. Quit ends the app, and asks first while something is being recorded.
- PDFs open from Finder and from the Dock icon.
- Two fingers on the trackpad zoom the page about the pointer.
- Text gets the system's spelling, Look Up and clipboard menu.
- The Mac doesn't fall asleep during a recording, a summary or a download, and the Dock icon shows a download.
- After a refused microphone or camera the app opens the right page of System Settings.
- An iPhone can be the camera for a photo, with Switch camera.

Speech and Gemma run on the graphics chip (Metal). After its download the speech model is tried
on the processor and on the graphics chip in two ways, and the fastest one that heard the same
words is kept. Work left to the processor uses the fast cores only.

## What only a signed app on a real Mac can show
- That another Mac opens it without a warning.
- The system's own questions for the microphone and camera.
- Gemma on the graphics chip, for notes and handwriting. The test Macs have 7 GB of memory, and Gemma needs 12 GB.
- Real speed: test Macs are virtual, with a slowed graphics chip.
- Google sign-in in the real browser, and the key kept in the Keychain.
