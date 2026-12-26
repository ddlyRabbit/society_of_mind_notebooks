# Putting the iPhone and iPad app on TestFlight

An installer on a web page does not open on an ordinary iPhone or iPad. People get the
app through TestFlight, and later the App Store. These steps belong to the owner of the
Apple account and are done once.

1. Join the [Apple Developer Program](https://developer.apple.com/programs/) (99 US dollars a year).
2. In [App Store Connect](https://appstoreconnect.apple.com/), make a new app: iOS, bundle ID
   `co.societyofmind.notebooks`. Register that ID first under Identifiers, with Sign in with
   Apple and the increased memory limit switched on, and `co.societyofmind.notebooks.meeting-status` beside it.
3. Under Users and Access, Integrations, make a team key with the App Manager role and
   download its `.p8` file. Apple offers it once.
4. In this repository, Settings, Environments, make `notebooks-ios-release`, allow only `main`,
   and add four secrets: `APPLE_TEAM_ID`, `APP_STORE_CONNECT_KEY_ID`,
   `APP_STORE_CONNECT_ISSUER_ID` and `APP_STORE_CONNECT_KEY_P8` (the text of the file).
5. Run **iPhone app to TestFlight** from the Actions page on `main`.
6. In App Store Connect, under TestFlight, make a group and switch on its public link. Apple
   reviews the first build before people outside your team can join.
