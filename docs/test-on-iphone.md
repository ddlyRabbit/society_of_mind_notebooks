# Test on your own iPhone and iPad, before Apple approves the account

A free Apple Account can put a test copy on your devices from your Mac. It sits beside
the App Store app as **Notebooks Test**, with its own IDs and its own notes.

Apple's limits for a free account: 3 devices, and the app opens for 7 days. Running the
command again renews it, and your notes stay.

## Once, by hand

1. On the Mac, install **Xcode** 26 or later from the App Store and open it once, so that it finishes installing.
2. In Xcode, open **Settings**, then **Accounts**, press **+** and sign in with your Apple Account.
3. Install the two tools the build needs: `brew install node cmake`
4. Connect the iPhone or iPad by cable, unlock it and tap **Trust**.
5. On the device, open **Settings, Privacy & Security, Developer Mode** and turn it on. It restarts.
   If the row isn't there, open Xcode's **Window** menu, then **Devices and Simulators**, with the device connected.

## The command

```
git clone https://github.com/ddlyRabbit/society_of_mind_notebooks.git ~/notebooks-test; cd ~/notebooks-test && git pull && bash scripts/install-on-iphone.sh
```

The same line installs, updates and renews. Connect both devices to do both. The first
time it builds the speech engine too, which is the slow part.

The first time the app opens, the device may refuse it: open **Settings, General, VPN &
Device Management**, tap your Apple Account, then **Trust**.

## What to try

1. **Transcription download:** stay on Wi-Fi. The app fetches it by itself (575 MB). See Account, Local AI.
2. **Handwriting:** in Account, Local AI, download Gemma (3.7 GB, needs a device with 8 GB of memory). Write three lines, select them and choose handwriting to text.
3. **A meeting:** record two minutes with someone, lock the phone for part of it, stop, and choose Create notes. Check the transcript and the summary.
4. **No internet:** turn on Airplane Mode and do 2 and 3 again.
5. **Which chip:** open Account, Local AI and read "How fast it runs here". It says graphics chip or processor for each job, and how long each took. Send a picture of that.
6. **Local AI off and on:** the models go away and transcription stays.

On an iPhone or iPad with less than 8 GB, step 2 shows a message instead, and the
summary is made by copying the transcript into ChatGPT or Claude.

## Different from the real app

- No Sign in with Apple. Apple gives it to paid accounts only. Sign in with Google is there.
- No purchases.
- Google Drive appears once the iPhone's own Google client exists.

## Not tested yet

Our build servers have no Apple account and no real iPhone. They prove that the test copy
builds. Signing it with a free account, installing it, and the extra memory that Gemma asks
iOS for are first tried on your Mac. If Apple refuses the extra memory for a free account,
the command builds without it and says so.

## The Mac app

It can be built and opened on your own Mac without any Apple account:

```
bash scripts/build-notebooks-macos.sh unsigned && open macos/dist/Notebooks.app
```

This needs a Mac with Apple silicon.
