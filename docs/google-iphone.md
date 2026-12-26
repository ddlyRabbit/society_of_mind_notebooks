# The Google clients for the iPhone and iPad app

Google Drive needs two more clients in the same Google Cloud project as Android's and
Ubuntu's: one for the app and one for the test copy, because Google ties a client to one
app ID. The Google Drive button appears by itself once the client's ID is in the app.

1. Open [Google Cloud, Clients](https://console.cloud.google.com/auth/clients) in the project that has the Android client.
2. **Create client**, type **iOS**, name `Notebooks iPhone and iPad`, bundle ID `co.societyofmind.notebooks`. Leave App Store ID and Team ID empty.
3. Do it once more with the name `Notebooks iPhone test` and the bundle ID `co.societyofmind.notebooks.test`.
4. Copy both **Client IDs**. They end in `.apps.googleusercontent.com` and are not secrets.

For us: `python3 scripts/set-ios-google-client.py app <client ID>`, and the same with `test`.
