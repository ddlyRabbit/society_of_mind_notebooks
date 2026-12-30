# Putting the iPhone and iPad app on TestFlight

An installer on a web page does not open on an ordinary iPhone or iPad. People get the
app through TestFlight, and later the App Store. These steps belong to the owner of the
Apple account and are done once.

1. Join the [Apple Developer Program](https://developer.apple.com/programs/) (99 US dollars a year).
2. In [App Store Connect](https://appstoreconnect.apple.com/), make a new app: iOS, bundle ID
   `co.societyofmind.notebooks`. Register that ID first under Identifiers, with the
   increased memory limit switched on, and `co.societyofmind.notebooks.meeting-status` and
   `co.societyofmind.notebooks.share` beside it. The first and the last also need App Groups, with the
   group `group.co.societyofmind.notebooks`, which hands over links from the Share menu.
3. Under Users and Access, Integrations, make a team key with the App Manager role and
   download its `.p8` file. Apple offers it once.
4. In this repository, Settings, Environments, make `notebooks-ios-release`, allow only `main`,
   and add four secrets: `APPLE_TEAM_ID`, `APP_STORE_CONNECT_KEY_ID`,
   `APP_STORE_CONNECT_ISSUER_ID` and `APP_STORE_CONNECT_KEY_P8` (the text of the file).
5. Run **iPhone app to TestFlight** from the Actions page on `main`.
6. In App Store Connect, under TestFlight, make a group and switch on its public link. Apple
   reviews the first build before people outside your team can join.

## What App Store Connect asks

- **SDK:** from April 2027 an upload must be built with the version 27 SDK. The build uses Xcode 26.3 until then.
- **App Privacy:** the first iPhone version has no account of ours, no ads and no analytics. Notes, sound and text
  stay on the device, and go to the person's own Google Drive if they connect it. The answers are the owner's to give.
- **Permissions:** microphone, camera (scanning) and Face ID (a locked notebook). Their texts are in `Info.plist`.
- **Background audio:** only while the person records. A Live Activity shows it, with Pause and Stop.
- **Review notes:** say that the speech model (575 MB) and Gemma 4 (3.7 GB, devices with 8 GB or more) are downloaded
  after install and run on the device, that no sign-in is needed, and how to record a short meeting.
- **Sign in with Apple:** guideline 4.8 may ask for it beside Google. The code is there, switched off (`web/src/config.js`).
