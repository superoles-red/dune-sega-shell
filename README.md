# Dune Sega Web

The installable shell for the touch-friendly Sega Genesis adaptation. The
player's personal ZIP supplies the verified, prebuilt game and its resources.
The shell keeps those files on the device, separate from shell updates.

On iPhone, open the site in Safari and add it to the Home Screen. Open that
icon while online and choose `Dune Sega.zip` once in Files. Installed
copies can run offline. Use **Options → Files & Offline → Load Save File** to
restore a save exported from the prior Dune Sega build. To retry a package
import, reopen the install URL with `?package=replace`.

## Recover an installed game

Keep the Home Screen icon and connect to the internet. Open the game and
give it time to repair missing interface files. If the old error screen
remains, close the app from the app switcher and reopen the same icon.
Choose the original **Dune Sega.zip** only if the game asks for it.
Clearing website data can erase local progress.

The worker checks the shell on launch and verifies downloaded files against
the current build. If the package marker is missing, the importer verifies
the surviving files on the device before restoring it. Missing personal files
require the local ZIP. The repair never downloads personal files or edits saves.

## Share a build

Use **Options → Share** to send the installation link. Choose **Prepare ZIP**,
then **Share ZIP** on iPhone or **Save ZIP to Downloads** on Android. The
recipient imports it once in the installed shell. Saves use their own export in **Files & Offline**.

The current archive is **1.0**. Its verified profile is retained in
`web/package-versions.json`. Register later profiles alongside it. Before
releasing the shell, verify both a fresh 1.0 import and an update with 1.0
already installed. Import a locally exported ZIP on a second installation
and launch it offline.

## Build and test

```sh
python3 tools/build.py shell /tmp/dune-shell-preview
python3 -m http.server --bind 127.0.0.1 --directory /tmp/dune-shell-preview 8080
```

Build the personal ZIP locally from the Dune Sega engine source at revision
`9c4e33c`. Apply [the browser camera patch](tools/native-overscan.patch) in
that checkout and run its `tools/build.sh` with Emscripten 3.1.74. The package
command verifies each file against the current profile.

```sh
python3 tools/build.py package /path/to/dune-source/web "/path/to/Dune Sega.zip"
```

See the [credits](web/CREDITS.txt) and [licenses](web/licenses/README.txt).
