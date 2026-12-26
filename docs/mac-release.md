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

## What only a signed app on a real Mac can show
- That another Mac opens it without a warning.
- The system's own questions for the microphone and camera.
- Gemma on the graphics chip, for notes and handwriting. The test Macs have 7 GB of memory, and Gemma needs 12 GB.
- Real speed: test Macs are virtual, with a slowed graphics chip.
- Google sign-in in the real browser, and the key kept in the Keychain.
