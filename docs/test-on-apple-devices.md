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

1. **Transcription:** stay on Wi-Fi. In the list of notebooks, under Local AI, it should say
   Getting transcription ready, then Transcription is ready, with nothing pressed (575 MB).
2. **Handwriting:** write two or three lines, then **Draw**, **Ink to text**. The first time it
   asks to download Gemma 4 (3.7 GB, needs a device with 8 GB of memory).
3. **A meeting:** **Text**, **Add meeting**, Record for two minutes, lock the device for part of it and
   press Pause and Resume on the lock screen, then Stop. A transcript should appear, then a summary.
   A phone call during a recording should only pause it.
4. **Which chip:** stay in the app for five minutes after transcription is ready, then open **How fast it
   runs here** under Local AI and take a screenshot. It says which chip did each job, and how fast, and
   whether the Neural Engine is used.
5. **Downloads:** lock the device while Gemma 4 downloads. It should go on.
6. **iPad:** write fast with the Pencil, shade with the pencil tool held flat, and with a keyboard hold Command.
7. **Sharing:** in Safari, share a page and choose Notebooks Test (the first time it may be under More), then open
   Notebooks Test and press Add to page: the link should be on the open page. In Files or Mail, share a PDF and choose Notebooks Test.
8. **Google Drive:** press Google Drive in the list of notebooks and sign in. It should say
   Synced, and the same notebooks should open on your other devices.
9. **No internet:** in Airplane Mode, close and open the app, and do 2 again.
10. **Local AI off and on:** the models go and transcription stays.

On an iPhone or iPad with less than 8 GB, step 2 shows a message instead, and the
summary is made by copying the transcript into ChatGPT or Claude.

## Different from the real app

- Google Drive uses the test copy's own Google client, for the ID `co.societyofmind.notebooks.test`. If Apple says that this ID is taken, the command adds your team's ID to it and Google Drive stays hidden.

## Not tested yet

Our build servers have no Apple account and no real iPhone. They prove that the test copy
builds. Signing it with a free account, installing it, and the extra memory that Gemma asks
iOS for are first tried on your Mac. If Apple refuses the extra memory for a free account,
the command builds without it and says so.

## The Mac app

**Ready-made, without Xcode.** Each run of the **Mac app** workflow keeps a disk image, `mac-app`,
at the bottom of its page. Unzip it, open the disk image and drag Notebooks to Applications.
It isn't signed by an Apple account, so the first time macOS refuses: press **Done**, then open
**System Settings, Privacy & Security**, scroll down and press **Open Anyway**. Every new copy
asks this again, and asks again for the microphone.

It has no Google sign-in file inside. For Google Drive, quit Notebooks, put the desktop client
file you made for Ubuntu in `~/Library/Application Support/som-notebooks/` under the name
`google-client.json`, and open Notebooks again.

**Built on your Mac.** It can be built and opened on your own Mac without any Apple account. It needs Apple
silicon, and 8 GB of memory for Gemma. With the Google desktop client file that you made
for Ubuntu, Google Drive works too:

```
bash scripts/install-mac-test.sh ~/Downloads/<the client file>.json
```

It installs **Notebooks Test** and opens it. Try the same steps.
