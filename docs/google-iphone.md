# The Google client for the iPhone and iPad app

Google Drive needs one more client in the same Google Cloud project as Android's and
Ubuntu's. The button appears by itself once the client's ID is in the app.

1. Open [Google Cloud, Clients](https://console.cloud.google.com/auth/clients) in the project that has the Android client.
2. **Create client**, type **iOS**.
3. Name: `Notebooks iPhone and iPad`. Bundle ID: `co.societyofmind.notebooks`.
4. Leave App Store ID and Team ID empty for now. Add the Team ID once Apple approves the account.
5. **Create**, then copy the **Client ID**. It ends in `.apps.googleusercontent.com` and is not a secret.

For us: `python3 scripts/set-ios-google-client.py <client ID>` puts it in `Info.plist`.
