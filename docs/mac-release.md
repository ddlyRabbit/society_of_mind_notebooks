# Publishing the Mac app

The Mac app is a disk image on GitHub, for Macs with Apple silicon and macOS 13.3 or later.
Without Apple's check every Mac stops it the first time, and again after each update, until its
owner presses **Open Anyway** in System Settings, Privacy & Security. After an update macOS may also
ask for the login password for the Keychain, where the Google sign-in is kept, and for the microphone.

**Until the Apple account is approved:** run **Publish the Mac app** from `main` with *apple* off.
It adds the Google sign-in file, tests the app, publishes it and starts "Newest downloads", which
puts it at the address the website links to. The app itself says when a newer version is out.

**Signed and notarized** needs the paid Apple Developer account, once it is approved.

Only the account's owner can do these, once:

1. In Xcode: **Settings, Accounts**, your team, **Manage Certificates**, **+**, **Developer ID Application**.
2. In the same list, right-click the new certificate and choose **Export Certificate**. Save it as `developer-id.p12` with a password.
3. In the repository's settings make the environment `notebooks-mac-release`, for the branch `main` only, and store:
   - `MAC_DEVELOPER_ID_P12_B64`: `base64 -i developer-id.p12 | pbcopy`, then paste
   - `MAC_DEVELOPER_ID_P12_PASSWORD`: the password from step 2
   - `APPLE_TEAM_ID`, `APP_STORE_CONNECT_KEY_ID`, `APP_STORE_CONNECT_ISSUER_ID` and `APP_STORE_CONNECT_KEY_P8`: the same as for TestFlight, see ios-release.md
   - `GOOGLE_DESKTOP_CLIENT_JSON`: the same file as for Ubuntu

Then run **Publish the Mac app** with *apple* on, and set `mac.signed` in `site-src/releases.json` to `true`,
so the website leaves out the steps with Open Anyway. With publish off it only makes the file.

## What is different on a Mac

The screens are the ones in `web/`, unchanged. `desktop/src/mac.cjs` adds what is around them:

- The window's buttons sit in the app's own surface, and the window opens where it was.
- The menu bar holds only the app's own menu; macOS always shows that one. File, Edit and the others aren't shown, and their shortcuts work. Tooltips say ⌘ instead of Ctrl.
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

From macOS 14 the Neural Engine is a third way to transcribe. It does the largest part, the
encoder, and the graphics chip the rest. Its model is not downloaded or published: the app holds
the program without its weights (`desktop/native/neural`) and copies the weights out of the
speech model that the Mac already has. That takes 1.3 GB on the disk. The trial starts when the
Mac has had nothing to do for a minute, and macOS needs minutes the first time. It is kept only
when it heard the same words in at least a tenth less time; else its files are deleted. After an
update of macOS it is tried again. Account, How fast it runs here, shows all three times.

Gemma runs on Macs from 8 GB. A Mac's graphics chip works in the ordinary memory, and the parts
of Gemma that are only looked up stay in its file. With less than 12 GB only one engine is open
at a time, it closes a few seconds after its work, and Gemma stops with a short message when macOS
says for about ten seconds that memory is critical. There it never falls back to the processor.

## What only a signed app on a real Mac can show
- That another Mac opens it without a warning.
- The system's own questions for the microphone and camera.
- Gemma on the graphics chip, for notes and handwriting. The test Macs have 7 GB of memory and a graphics chip that can't do it.
- The Neural Engine: test Macs have none, so only its words are compared there.
- Real speed: test Macs are virtual, with a slowed graphics chip.
- Google sign-in in the real browser, and the key kept in the Keychain.
