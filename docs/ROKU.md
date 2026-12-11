# Roku installation and use

The supplied Roku package is a development/sideloaded application, not a Roku Channel Store listing. A Roku permits only one sideloaded development app at a time; installing this ZIP replaces that device's current development app. Use a spare/test Roku first.

## Requirements

- A running Home Cable Censor server on the same trusted home network.
- A computer/browser that can reach the Roku's local address.
- Roku developer mode enabled. Follow Roku's current [developer setup documentation](https://developer.roku.com/docs/developer-program/getting-started/developer-setup.md) for the remote sequence, developer agreement, restart and installer-password steps.

Do not send the developer password to someone else or put it in this repository. The installer username is normally `rokudev`.

## Install

1. Download **`home-cable-censor.zip`** from the latest GitHub release. Keep this ZIP zipped. Do not upload the Synology source ZIP to Roku.
2. Enable developer mode on the Roku and note the installer URL shown on its developer settings screen.
3. Open that URL from a computer on the same network. Sign in to the development installer.
4. Choose the **home-cable-censor.zip** file and install/upload it.
5. When the app opens, press **\*** and enter the server's address, including the port:

```text
http://YOUR-SERVER-IP:8791
```

For Tony, that is the Synology's IP. Automatic discovery and remote sign-in are disabled. The package has separate `HomeCableCensor` registry namespaces and does not carry another installation's saved server, credentials or playback history.

## Viewing

Live TV remains the main experience. Use the app's On Demand entry to browse channels and choose movies or series/seasons/episodes. On-demand Play/Resume/Start Over use shared server progress. FF/REW and skip controls use the original-file timeline.

Prepare reviewed protected copies on the parent computer before enabling Censor Mode for Roku viewing. The Roku does not perform AI analysis. A first protected playback request can start preparation and ask for a retry; preparing ahead avoids that delay.

The NAS parent password is for browser Censor Mode administration, not the Roku developer installer or the app's existing directional/PIN controls. Do not enter that password as the server URL.

## Updating

Install a newer Roku ZIP through the same developer installer. Keep the server address on port 8791 and retain the server's data folder. Backend scanner improvements generally require updating the server/container, not reinstalling Roku, unless a release explicitly changes the Roku client.

To build the ZIP from source:

```sh
npm ci
npm run package:roku
```

The result is `dist/home-cable-censor.zip`, with the manifest at the ZIP root. No developer password or TV address is required to build it.

## First-device test

Test a compatible MP4, a protected reviewed title, direct seeking into a marked interval, an unreviewed title while mode is enabled, and resume after switching to/from the web app. If playback fails, check the server/container logs and test the title in the web app first. Do not assume a compile test proves physical-device playback: this fork has not been deployed to the household Rokus or validated on Tony's devices.
