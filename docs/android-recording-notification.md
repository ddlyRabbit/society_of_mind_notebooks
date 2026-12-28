# Android recording controls

Start recording in a meeting. Allow the microphone and notifications when asked.
If the recording channel is off, enable **Meeting recording** under the app's Android notification settings.

Use the recording notification to pause, resume or stop. Tap it to return to the active meeting.
The meeting card keeps its timer and controls. The native Android app leaves the paper clear and needs no permission to draw over other apps.

On Android 16 and later the service always requests a [Live Update](https://developer.android.com/develop/ui/views/notifications/live-update).
Android and the phone maker choose whether to show it at the top of the screen. Some phones leave it off for each app until
the person allows it. Android has no permission question for this, and may report yes while the phone's own switch is off,
so the app asks once itself, during the first recording, and **Open settings** leads to the switch.
The notification is posted again when the app comes back, so the choice counts for the recording in progress.
The same notification works without it.
The system chronometer counts recorded time, excludes pauses and never displays notebook names or meeting contents.

## Device checks

- Start on a fresh install. Decline notification permission and check that the microphone stays off. Allow notifications, then try again.
- With a running meeting, open a different notebook and tap the notification. Verify that the correct meeting opens.
- Lock the device. Pause, wait and resume from the notification. Compare elapsed time with the meeting card.
- Stop using the notification. Confirm the notification clears, the saved audio plays and transcription starts when enabled.
- Repeat with Live Updates enabled and disabled on a supported device, and with the standard notification on an older Android version.
