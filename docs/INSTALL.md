# Installation and configuration

This guide installs a separate Home Cable Censor instance with an empty library. It does not migrate another Home Cable installation, its users, or its configuration.

## Obtain the files

Sign in to GitHub with an account that has access to this private repository. Download the latest release ZIP, or:

```sh
git clone https://github.com/murffmade/home-cable-censor.git
cd home-cable-censor
```

For Synology, continue with [the Synology guide](SYNOLOGY.md). For a native PC installation, follow the instructions below. Do not copy an existing installation's `data`, `.env`, credentials, certificates or service scripts into a fresh installation.

## Windows

### 1. Install prerequisites

Install Node.js 22 or newer, Python 3.11 or newer, and an FFmpeg distribution that includes ffprobe, `libx264` and AAC. Use FFmpeg 6.1 or newer. Reopen your terminal after adding tools to PATH.

In PowerShell, verify:

```powershell
node --version
npm --version
python --version
ffmpeg -version
ffprobe -version
```

If Windows opens the Microsoft Store when you type `python`, install/configure Python first and confirm its executable is on PATH.

### 2. Install the app and scanner

Open PowerShell in the extracted app folder:

```powershell
npm ci
python -m venv .venv-scan
.\.venv-scan\Scripts\python.exe -m pip install -r scripts/scanner-requirements.txt
.\.venv-scan\Scripts\python.exe scripts/setup-local-scanner.py
```

Setup downloads pinned, checksum-verified local model weights and license files, then generates English prompt embeddings locally. It needs internet access for this first setup. Model inference afterward uses local files. No API key is required. Do not disable certificate verification if a download fails; check your clock, proxy and trusted certificates.

The small gore component can use DirectML on supported Windows graphics hardware. The context component deliberately uses the quantized CPU model for consistent behavior with the Linux/Synology package. The displayed device refers to the context component.

### 3. Start

```powershell
npm start
```

Leave that terminal running. Open **http://localhost:8791** on the PC. Use **Ctrl+C** in the terminal to stop it. This does not install a Windows service or automatic startup task. Avoid PC sleep while people are watching or rendering protected copies.

For another device on the same home network, use `http://YOUR-PC-LAN-IP:8791`. Permit access only on your trusted home network if Windows Firewall prompts. The native Censor Mode parent controls remain restricted to the server PC by default.

## Linux

Use a current x86-64 Linux distribution with Node.js 22+, Python 3.11+, Python venv support and FFmpeg 6.1+. Check your distribution's FFmpeg version; some older distributions provide an incompatible version.

```sh
npm ci
python3 -m venv .venv-scan
.venv-scan/bin/python -m pip install -r scripts/scanner-requirements.txt
.venv-scan/bin/python scripts/setup-local-scanner.py
npm start
```

Open **http://localhost:8791**. Run as a normal account with read access to media and write access to the app's `data` directory. Linux scanning uses ONNX Runtime's CPU provider. Native ARM Linux is not validated; the supplied container targets x86-64.

The launcher is foreground-only. For unattended startup, the supplied Docker deployment includes a restart policy. A native systemd service is not included or installed automatically.

## Docker

The supplied Dockerfile and Compose file build a `linux/amd64` image. GitHub Linux verification built and ran this image, checking local scanning, parent authentication, review enforcement, protected rendering, Range playback and shared resume with synthetic media. Docker was unavailable on the development Windows PC. The image still needs its first build/playback check on the actual target NAS.

1. Copy `.env.example` to `.env`.
2. Set `MEDIA_FOLDER` to an **existing absolute host path** containing your own videos.
3. Set `PUID` and `PGID` to an account that can read that folder and write the new app data folder. Example IDs are not universal.
4. Create `data` beside compose.yaml and give that account read/write permission.
5. Create `parent-password.txt` beside compose.yaml with a unique 12–256-character password on one line, with no additional text. Do not put the password in Git, the YAML, a screenshot or an issue.
6. Build and start:

```sh
docker compose up -d --build
docker compose ps
docker compose logs --tail=100
```

Open **http://YOUR-DOCKER-HOST-IP:8791**. For Censor Mode administration, visit `/censor-admin`, or choose **Parent sign-in**. Use username **parent** and the password from the file. The browser caches HTTP Basic credentials; use a separate browser profile for parent administration and close it when finished. There is no in-app Basic-auth logout.

The container mounts media read-only at `/app/media`, writes only to `/app/data` and temporary storage, drops capabilities and runs with the configured user IDs. The root filesystem is read-only. The build downloads model files; running the scanner does not upload frames. Features such as optional metadata lookup and local weather use their respective online services when requested.

The default limits are two CPU cores, 2 GB RAM, and one compatibility converter. Increase these only after checking available resources. Protected-copy rendering and scanning each allow one job within their own service, so starting both can still create competing workloads; schedule those jobs while nobody is watching on a busy NAS.

### Settings reference

| Setting | Meaning |
| --- | --- |
| `.env` → `MEDIA_FOLDER` | Absolute host media folder; mounted read-only as `/app/media`. |
| `.env` → `PUID`, `PGID` | Container's numeric user/group; must match the chosen account's permissions. Defaults in the sample are examples. |
| `.env` → `TZ` | Container time zone, e.g. `America/Chicago`; configure channel schedules as needed in the app. |
| `parent-password.txt` | Parent Basic-auth secret, mounted at `/run/secrets/parent_password`. Required by Compose. |
| `compose.yaml` → `cpus`, `mem_limit` | CPU and memory limits. |
| `compose.yaml` → `MAX_TRANSCODERS` | Number of compatibility playback converters; default 1. This is not a cap on direct MP4 viewers. |
| `CENSOR_PYTHON` | Optional native override for the scanner Python executable; Docker sets `/opt/scanner/bin/python`. |
| `FFMPEG_PATH`, `FFPROBE_PATH` | Optional executable overrides when tools are not on PATH. |
| `CENSOR_ADMIN_PASSWORD_FILE` | Optional native parent-password file. Without it, parent controls are loopback-only. Docker sets this automatically. |

`npm start` deliberately fixes port 8791 and uses the app folder's `data` and `media` directories. It disables the remote gateway, local DNS/HTTPS integration, discovery, automatic metadata enrichment, automatic promo prewarming and startup auto-import. Folder imports can be started manually in the UI. Do not expect changing `PORT` alone to change the supplied launcher.

## First library and channel

1. Open **Tape Library → Folders & library settings**.
2. On Docker, use **Scan folders for new videos** on the default connected folder. If a folder path is required, enter **`/app/media`**. Host paths such as `/volume1/video` are translated by Compose and are not available inside the app under their host name.
3. On a native PC, add/connect the absolute local folder containing your videos, then scan it. Originals stream in place; they are not uploaded or moved.
4. Wait for import to finish. Check names, durations, series/episode grouping and artwork. Network metadata lookup is optional.
5. Open **Channel Control**, create a channel, and add tapes, linked folders or TV series. Set schedules/frequency as needed.
6. Use **Watch TV** for the running channel experience; **On Demand** is a separate section for choosing a title.

Before using Censor Mode, read [the review workflow](CENSOR-MODE.md). A successful scan does not make an unreviewed title playable in that mode.

## Access boundaries

This installation is for a trusted home network. It does not provide a complete authenticated multi-user service on its raw LAN port. The copied mature/hidden and viewer permission code is regression-tested, but the supplied launcher does not run the account gateway, create viewer accounts or import family accounts.

Parent authentication protects `/api/censor` management operations and original parent previews. It does not protect every other library-management endpoint. Basic authentication over HTTP is not suitable for an untrusted network. Do not publish port 8791 or place it behind a public tunnel as-is. A separately designed authenticated HTTPS deployment would be required for remote use.

## Verify an installation

1. Confirm the home page loads and an imported compatible MP4 plays in On Demand.
2. Seek forward/backward, pause, close and resume the title.
3. Scan a short video and confirm **AI-scanned** does not automatically change it to **Reviewed**.
4. Save a reviewed scene, prepare the protected copy, and enable Censor Mode. Confirm the interval is protected when seeking directly into it.
5. Confirm an unreviewed title is blocked.
6. On Docker, confirm an unauthenticated browser cannot open Censor Mode settings/reviews or the original preview.
7. Test a Roku separately using [the Roku guide](ROKU.md).

For development checks, `npm test` runs the Node suite. After scanner setup, run the Python scoring checks and a synthetic, offline inference smoke test:

```powershell
# Windows
.\.venv-scan\Scripts\python.exe scripts/check-context-scoring.py
node scripts/check-local-scanner.mjs
```

```sh
# Linux
.venv-scan/bin/python scripts/check-context-scoring.py
node scripts/check-local-scanner.mjs
```

The smoke test creates temporary synthetic media and removes it afterward. No real movie, private library or account is required. Test results do not prove the detector will find every violent scene.
