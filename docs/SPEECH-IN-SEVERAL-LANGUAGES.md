# Meetings in more than one language

Whatever is spoken, the transcript and the summary are in English.

The speech model writes a piece of sound of up to 30 seconds in the one language it takes it to be in. Speech in another language it leaves out without a sign, in both directions, or spells by sound. The text model can only translate what was written, so this has to be put right before it.

`web/src/meeting-unheard.js` does that, for every app: Ubuntu, Windows and Mac (`meeting-native-inference.js`), iPhone and iPad (the same) and Android (`meeting-native-android-speech.js`). The engines themselves are asked nothing new. After a piece was heard it looks for

- speech, by Silero's measure for every 512 samples, that no words lie over,
- words the engine was very unsure of, or far too few for their time,
- doubt about the language of the whole piece.

What is missing is then heard once more on its own. If that is most of the piece, or the language is in doubt, the piece is cut at its longest pause and each side is heard. That goes on within the parts, at most eight more hearings for one piece. New words are kept only if the engine is sure of them and they are not there already. A side that comes back with far fewer letters than were there before has lost a sentence: it is taken apart further, or keeps the words it had. A piece in one language shows none of the signs and is heard once.

After that Gemma translates each paragraph that is not in English. A device without it keeps the words that were spoken.

`meeting-sustained-switch.js` is the earlier way, still in the engine for browsers, which the app does not offer.
