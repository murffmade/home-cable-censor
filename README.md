# Home Cable Censor

A home television server with live channel lineups, a movie/episode library, web and Roku on-demand playback, shared resume positions, and local AI-assisted scene review.

**Experimental preview.** The scanner can miss graphic violence and flag harmless footage. A parent must review and approve each title before Censor Mode permits it to play. This is not a certified child-safety filter. The Linux container passed an automated build and synthetic scan/playback check on GitHub; it has not been tested on an actual DS1821+.

## Choose your installation

| Where you want to run it | Start here |
| --- | --- |
| Synology DS1821+ | [Synology setup, including Tony's step-by-step guide](docs/SYNOLOGY.md) |
| Windows PC | [Windows installation](docs/INSTALL.md#windows) |
| Linux PC or server | [Linux installation](docs/INSTALL.md#linux) |
| Another x86-64 Docker host | [Docker installation](docs/INSTALL.md#docker) |
| Roku player | [Roku installation and controls](docs/ROKU.md) |

Download an installation ZIP from [Releases](https://github.com/murffmade/home-cable-censor/releases), or clone the source. This is a **private repository**; collaborators must sign in to access the code and downloads. No media, model weights, accounts, passwords, private viewing history, or personal server configuration are included.

## First-run sequence

1. Install the app using the guide for your platform.
2. Open `http://localhost:8791`, or `http://YOUR-SERVER-IP:8791` on your home network.
3. Import your own videos through **Tape Library → Folders & library settings → Scan folders for new videos**. In Docker, the mounted media path is `/app/media`.
4. Create a channel in **Channel Control** and add tapes, linked folders, or TV series.
5. Watch the channel or browse **On Demand**.
6. To use filtering, follow the [Censor Mode review workflow](docs/CENSOR-MODE.md). Scan suggestions alone do not approve a title.

## What Censor Mode does

- Local models examine full frames and selected close-up regions for gore and violent context. No frames are uploaded for inference. Initial setup downloads pinned model files.
- Parents can use AI suggestions or enter their own start/end times, choosing **Blur picture**, **Mute audio**, or **Skip / hide scene**.
- Protection is rendered into a separate MP4 before playback. Original media is unchanged; fullscreen or seeking does not remove the baked-in protection.
- On-demand players jump over skip intervals. Those intervals are already black and silent in the rendered file. Live playback retains them as black/silent intervals to preserve channel timing.
- With Censor Mode on, unreviewed or changed source files are blocked. Existing original-file and old compatibility-stream requests are denied. Stop active players before changing protection: already downloaded video cannot be recalled.

See [scanner behavior, limits, and measured results](docs/CENSOR-MODE.md). The latest development test recovered three previously missed scenes in *Halloween II* and removed two known false alarms, but still produced false positives. That same movie was used for tuning; this is not an independent accuracy benchmark.

## Access and deployment scope

The supplied launcher uses **port 8791**, with remote gateway, DNS/HTTPS integration and automatic discovery disabled. No router, firewall, public relay or scheduled service is configured automatically.

The app is a **trusted-home-network preview**. The optional NAS parent password protects Censor Mode settings, scans, reviews and original previews; it does not turn the entire LAN app into a login-protected service. The supplied installation does not provision family/kids accounts. Do not forward port 8791 to the internet. See [access boundaries and configuration](docs/INSTALL.md#access-boundaries).

## Requirements

- Node.js **22+**; Python **3.11+** for scanning.
- FFmpeg and ffprobe on PATH; FFmpeg **6.1+** for compatibility playback (`libx264` and AAC support required). The Docker image supplies FFmpeg from Debian Trixie.
- Space for originals plus rendered copies and model files. Initial models occupy roughly **180 MB**; rendered films can consume several GB each.
- Synology package: DS1821+, Container Manager and `linux/amd64`. The Compose file starts with a two-core / 2 GB limit; actual NAS performance and memory suitability need testing with its other workloads.

## Development and verification

```sh
npm ci
npm test
npm run package:roku
```

Scanner setup and tests are in [the installation guide](docs/INSTALL.md). The suite currently contains **123 Node tests**; five Python scoring tests and real local inference have also been checked. Tests cover original preservation, rendered pixels/audio, seek/resume, stale-source invalidation, parent authentication, cancellation, existing permission logic and private-media isolation. These checks do not establish model accuracy or physical Roku/iPhone/NAS compatibility.

## Documentation

- [Complete installation and configuration](docs/INSTALL.md)
- [Synology DS1821+ setup](docs/SYNOLOGY.md)
- [Censor Mode, review and scanner evaluation](docs/CENSOR-MODE.md)
- [Roku setup](docs/ROKU.md)
- [Troubleshooting, backups and updates](docs/OPERATIONS.md)
- [Third-party notices](THIRD_PARTY_NOTICES.md)

No project-wide redistribution license has been selected. Model and bundled font licenses are documented separately in the third-party notices.
