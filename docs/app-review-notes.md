# Notes for Apple's reviewer (draft)

Google is the only sign-in in this app. Guideline 4.8 asks for a second, privacy-focused
sign-in where Google sets up or authenticates "the user's primary account with the app".
These notes say why it does not here. Apple decides, and may disagree.

## Text to paste

> Notebooks needs no account. A person can write, record a meeting, get its transcript and
> summary, turn handwriting into text, import and mark up PDFs, search, lock, export and
> share without signing in to anything. Speech, handwriting and summaries run on the device.
>
> "Google Drive" in the list of notebooks is optional. It connects the person's own Google
> Drive, so that the app can keep copies of their notebooks and recordings there and open
> them on their other devices. The app asks Google for access to the files it makes
> (`drive.file`) and no others. It goes straight from the device to Google: we run no server
> for notebooks and never receive them. Disconnecting is in the same place.
>
> To try it: open the app, write on the first page, then Insert, Meeting, Record. Nothing
> has to be signed in to. The transcription model downloads by itself on Wi-Fi (575 MB).

## What has to be true before it is pasted

- Without sign-in: everything in the first paragraph. The iPhone run of our tests does all of
  it without an account, except lock and share.
- With sign-in: only copies in Google Drive and the same notebooks on other devices.
- **The Society of Mind account.** The app also has an optional account window, signed in to
  with Google. That is an account with us, so 4.8 can apply to it. It unlocks nothing until
  payments arrive. The text above is only true if that window is left out of the first
  iPhone and iPad version, or if Apple's sign-in is switched on for it.

## If Apple refuses

Set `appleSignIn` in `web/src/config.js` to true, add `com.apple.developer.applesignin` back to
`ios/App/App/App.entitlements`, and switch Sign in with Apple on for the App ID. The code is
still there.
