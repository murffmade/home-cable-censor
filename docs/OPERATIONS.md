# Troubleshooting, updates and backups

## Common problems

| Symptom | Check |
| --- | --- |
| Page will not open | Server/container is running; address includes `:8791`; device is on the same network; host firewall permits that trusted network. |
| Port already in use | Stop the conflicting instance or map a different Docker host port. The bundled Roku requires a `:8791` URL, so changing the host port also requires changing that client restriction before building a matching Roku package. |
| Docker build fails | Read the build log. Check internet/DNS access to Debian, npm, PyPI and Hugging Face; model checksum errors require a clean retry, not bypassing verification. The image built in Linux CI; actual NAS compatibility still needs its first-device check. |
| Compose says media path is missing | Set `MEDIA_FOLDER` in `.env` to an existing absolute NAS/host path. A missing folder is deliberately not created silently. |
| `EACCES` / permission denied | Set the correct PUID/PGID; give that account read/write on app `data`, read on media and the parent password file. Avoid root/everyone-write workarounds. |
| No imported videos | In the UI use `/app/media` for Docker; scan the connected folder and inspect import warnings. Native installs need an accessible absolute local folder. |
| Local scanner not installed | Run setup using the venv Python, or rebuild the Docker image. Both the gore and context models plus prompt embeddings are required. |
| Module not found / wrong Python | Reinstall from `scripts/scanner-requirements.txt` in `.venv-scan`; verify `CENSOR_PYTHON` if overridden. |
| Scan failed / partial decode | Check FFmpeg/ffprobe, source readability and duration. Retry after fixing the source. A partial decode is not reported as a complete scan. |
| Unreviewed title cannot play | Expected with Censor Mode on. Scan/review, explicitly set Reviewed, then prepare. A completed AI scan alone is insufficient. |
| Protected copy is preparing | Wait for the parent editor's ready message. Large films can take a long time; retry playback afterward. |
| Source replaced / old protected URL fails | Rescan/review the changed cut and prepare again. Source fingerprints invalidate stale results. |
| Parent controls redirect/error | On native installs use localhost. On Docker visit `/censor-admin`, username `parent`, and use the configured password file. Wrong/missing credentials cannot access original previews. |
| No captions or alternate audio | Protected playback intentionally disables captions and outputs the first audio track in stereo. |
| Black interval during skip/live | A skip interval is already black/silent. On Demand jumps; live TV keeps that time slot to maintain the broadcast clock. |
| Slow scans/rendering/streams | Check CPU/RAM/disk, competing NAS jobs and active converters. Run preparation/scans off-hours. Direct-compatible MP4 avoids real-time compatibility conversion. |
| Works at home but not remotely | Expected. The supplied fork disables public gateway/discovery/DNS integration and is not a remote-access product. |

The scanner can still miss violence and flag harmless scenes. More sensitive adds review work; fewer flags can increase misses. Do not use “no detections” as a safety guarantee.

## Logs

Native app logs appear in the terminal used for `npm start`. Docker users can inspect Container Manager Project/container logs or run:

```sh
docker compose ps
docker compose logs --tail=100
```

When reporting a problem, include the app version/commit, host model/OS, relevant error text, whether it is native/Docker, and the steps that triggered it. Remove passwords, cookies, authorization headers, usernames/private paths, runtime tokens and private media details. Do not upload whole movies or evaluation screenshots to issues.

## What to back up

Stop active playback and jobs, then stop the app/container before copying data for a consistent backup.

| Path | Contents |
| --- | --- |
| `data/library.json` | Titles, channels and schedules. |
| `data/sources.json` | Connected source paths; deployment-specific. |
| `data/watch-progress.json` | Shared on-demand resume state. |
| `data/censor.json` | Mode settings, reviewed status and scene markers. |
| Other `data` files/folders | Artwork, subtitles, metadata, scan results and service state. Back up the directory as a whole. |
| `.env`, `parent-password.txt` | Docker path/user configuration and parent secret. Store privately. |
| Your media | Originals; back up independently of the app. |

Generated model files can be downloaded again. Generated protected MP4s can be rebuilt, but rebuilding takes time. Do not put backups or the contents of `data` into GitHub.

## Disk cleanup

Stop the app/container. To reclaim generated protected-video space, remove only **`data/censor-cache`**. Keep library/review/progress JSON and originals. The next protected viewing needs a new preparation. `data/censor-scans` contains reusable AI suggestions; deleting it requires rescanning but does not remove parent reviews.

Never delete a computed or ambiguous path. Confirm the selected directory is the app's cache before removing it. The application currently has no automatic protected-copy eviction policy.

## Updating

### Native PC

1. Stop the app and privately back up `data`.
2. Get the new source release/commit. Retain `data`, local media folders and private configuration.
3. Run `npm ci`.
4. If models or Python requirements changed, reinstall requirements and rerun scanner setup with the venv Python.
5. Start and test a short reviewed title, a blocked unreviewed title and resume behavior.

### Synology / Docker

1. Stop the Project and back up `data`, `.env`, and `parent-password.txt`.
2. Replace source files with the new release; retain private configuration/data.
3. Rebuild and start the Project. New model files are installed during the image build.
4. Check logs, health and a short playback/scan test before family use.

The Compose restart policy restarts the container unless it was explicitly stopped. It does not update images automatically. Native automatic recovery/service installation is not included.

## Restore / moving machines

Restore the backed-up data folder into a compatible app version and reconnect media under the correct paths. Native Windows paths are not valid Linux/container paths. Do not blindly copy another machine's source paths or network configuration. Reviews refer to a specific source file/cut and are invalidated by changed source fingerprints; verify and re-review when required.

If an update fails, stop it and restore the prior source/image **and its matching data backup**. Back up current files first if they contain changes you need. There is no guaranteed cross-version data rollback/migration system.
