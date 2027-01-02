# Releases

All apps of a release are on one GitHub release. The workflow **Release** makes it, started once from `main`:

1. Set the new version in `desktop/package.json` (Ubuntu, Mac and Windows) through a pull request.
2. Run **Release** with *publish* on, the notes, and the new Android version with its code. Untick an app that has nothing new.
3. It builds and tests every ticked app from that commit. Only when all passed are the files public, all at once. If one app fails, *Re-run failed jobs* goes on from there.
4. It starts "Newest downloads" (the website's addresses) and "Ubuntu source" (updates on Ubuntu).
5. By hand: the `.msixbundle` goes to Partner Center and the `.aab` to Google Play Console.

With *publish* off it is a rehearsal: everything happens, on a draft that is taken away at the end.

| On the release | For |
|---|---|
| `Notebooks-<v>-ubuntu-amd64.deb`, `-mac-apple-silicon.dmg`, `Notebooks-<v>.apk` | People |
| `Notebooks-<v>-remarkable-setup-….zip` | People with a reMarkable, by the computer they connect it to |
| `Notebooks-<v>-windows-store.msixbundle`, `Notebooks-<v>-play-<code>.aab` | The two stores. They don't install from here |
| `notebooks-update.json`, `SHA256SUMS` | Installed Android apps, and checksums |

An app that wasn't built is there with its newest file.

## The tag

With a new Android app it is `notebooks-android-<its version>`. Every installed Android app goes through the list of releases, takes the highest tag of that form and reads the APK and `notebooks-update.json` there, so that name can't change. It leaves other files alone. Without a new Android app the tag is `notebooks-<version>`, and "latest" stays where it is.

Those apps read at most 2 MB for 100 releases. `scripts/one-release.py` stops before the list gets that long.

## What stays

- **Earlier releases of single apps.** The website and the Ubuntu source link to some of them.
- **`remarkable-v…` and `remarkable-channel`.** A change under `remarkable/` still publishes by itself, because installed tablets have those addresses in their signed update list. The next release takes the installers over. To add them sooner, run **Release** with every app unticked and no Android version.
- **`notebooks-downloads` and `notebooks-apt`.** They hold the website's fixed addresses and Ubuntu's list.

`scripts/newest-downloads.py` and `scripts/ubuntu-source.sh` find an app's newest file on either kind of release. `versions.json` names the release each file is on, and the website links there.
