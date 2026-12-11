# Synology DS1821+ installation

These instructions let Tony install the app on his own network. No connection to another household's server is needed. His media and app data stay on his NAS.

The Linux image has passed a GitHub-hosted container build and a synthetic scan/render/playback test. No actual Synology deployment or performance test is claimed.

The DS1821+ uses an x86-64 AMD Ryzen V1500B and shipped with 4 GB RAM. The package targets `linux/amd64` and CPU inference. Check actual free RAM and other NAS workloads before starting; no DS1821+ performance measurements have been made. The Compose defaults reserve up to 2 GB RAM and two CPU cores for the app. [Synology CPU reference](https://kb.synology.com/en-ca/DSM/tutorial/What_kind_of_CPU_does_my_NAS_have)

## Before starting

- A DSM version for which **Container Manager** is available in Package Center. The current DSM Project/Compose interface is used below; exact labels may vary by DSM/Container Manager version.
- Access to this private GitHub repository and its [latest release](https://github.com/murffmade/home-cable-censor/releases).
- The actual media folder path, such as `/volume1/video` or `/volume1/Plex`.
- A Synology account with read permission on media and read/write permission on a new app-data folder.
- Space for model files plus generated protected copies; a rendered film can use several GB.

## 1. Install Container Manager

In DSM, open **Package Center**, search for **Container Manager**, and install it. If it is not offered, check DSM/package compatibility for the DS1821+ before continuing. [Synology package information](https://www.synology.com/en-global/dsm/packages/ContainerManager)

## 2. Upload the app

1. Download and extract the Synology release ZIP on your computer.
2. In **File Station**, create `/volume1/docker/home-cable-censor`.
3. Upload the extracted contents into that folder.
4. Check that `Dockerfile`, `compose.yaml`, `.env.example`, and the `server`, `public`, `roku`, `scripts` folders are directly inside it—not inside an extra nested ZIP folder.
5. Ensure a `data` folder exists beside compose.yaml. Give the chosen Synology account read/write access to it.

Do not put movie files into the app folder; their existing folder will be mounted read-only.

## 3. Find the account's numeric IDs

The container needs the numeric user/group IDs for the chosen account. The sample `1026:100` is not guaranteed to match Tony's account.

One method is DSM SSH:

1. Open **Control Panel → Terminal & SNMP** and temporarily enable SSH.
2. On your computer, open PowerShell or Terminal:

```text
ssh YOUR_USERNAME@YOUR_NAS_IP
```

3. Sign in privately and run:

```sh
id
```

4. Note the numbers after `uid=` and `gid=`. Do not copy the whole output into the configuration—only the numbers.
5. Type `exit`. Disable SSH afterward if you do not normally use it.

## 4. Configure paths and parent password

Copy `.env.example` to a file named exactly **`.env`** in the app folder. Edit it to match the NAS:

```dotenv
MEDIA_FOLDER=/volume1/video
PUID=1026
PGID=100
TZ=America/Chicago
```

Replace the media path, user/group IDs and time zone with the real values. The media path must already exist. File Station may show a shared folder by name; use its actual `/volume.../folder` path in this file.

Create **`parent-password.txt`** beside compose.yaml. It must contain a single line with a unique password of 12–256 characters. Do not reuse a DSM administrator password. Keep this file out of GitHub and screenshots. It is read by the container as a secret file.

Check that the account matching `PUID`/`PGID` can read media, read the password file, and write `data`. Do not solve permission errors by running the app as root or giving everyone write permission.

## 5. Create the Project

1. Open **Container Manager → Project → Create**.
2. Give the Project a name such as `home-cable-censor`.
3. Choose `/volume1/docker/home-cable-censor` as its folder and select the existing `compose.yaml`.
4. Build and start the Project.
5. Watch its logs. The first build installs dependencies and downloads pinned local models, roughly 180 MB of weights. It can take several minutes and requires internet access. No movie is uploaded.
6. Check that the container stays running and eventually reports healthy. A health check confirms the server responds, not that every codec or scanner feature works.

If the Project interface rejects Compose options, check Container Manager's version and logs before editing options blindly. The file uses standard Compose settings for bind mounts, secrets, resource limits and restart behavior. This deployment has not been validated on Tony's NAS yet.

## 6. Open the app and import videos

From a computer on Tony's home network, open:

```text
http://YOUR_NAS_IP:8791
```

In **Tape Library → Folders & library settings**, select **Scan folders for new videos**. For the mounted media folder, the app's path is **`/app/media`**. `/volume1/video` is a host path used by Compose, not the app's container path.

Wait for import. Then open **Channel Control**, create a channel, and add tapes, linked folders or series. Try **On Demand** with a compatible MP4 before attempting large scans or compatibility conversions.

## 7. Sign in to parent controls

Open **Censor Mode → Parent sign-in**, or visit:

```text
http://YOUR_NAS_IP:8791/censor-admin
```

The browser asks for:

- Username: **`parent`**
- Password: the contents of **`parent-password.txt`**

The browser caches this Basic-auth login. Use a separate parent browser profile and close it after administration. There is no dedicated in-app logout for Basic authentication.

Choose a title → **Scan locally** → review/add suggestions → set **Reviewed** → **Prepare protected video**. Wait for preparation to finish before turning Censor Mode on for viewing. Follow [the full review workflow](CENSOR-MODE.md).

## 8. Connect a Roku

Follow [the Roku installation guide](ROKU.md). Use the release's `home-cable-censor.zip` as the Roku development upload. Once the app opens, press **\*** and enter `http://YOUR_NAS_IP:8791`. Do not enter a Windows PC address or a public relay URL.

## 9. Verify before relying on it

Test plain MP4 playback, seeking/resume, one short scan, protected playback, and unreviewed-title blocking. Check NAS CPU/RAM usage while doing so. Avoid running a scan, protected render and multiple compatibility streams together until you know its capacity. No simultaneous-stream or scanning-speed guarantee is made for this NAS.

## Restart, update and backup

- Manage the app through Container Manager. `restart: unless-stopped` restarts a crashed container or starts it after NAS reboot unless you explicitly stopped it.
- Back up **`data`**, **`.env`**, and **`parent-password.txt`** privately. Keep your media backup separately.
- Before updating, stop the Project and back up those files. Replace source files from the new release, retain configuration/data, and rebuild the Project.
- To free generated-video space, stop the Project and remove only `data/censor-cache`. Do not delete library/review/progress JSON files. The next playback needs a new preparation.
- For a clean uninstall, stop/delete the Project. Keep media. Delete app data only if you deliberately want to discard the library, reviews and progress.

See [troubleshooting](OPERATIONS.md) for EACCES, path errors, missing models, blank playback, login problems and slow jobs. Do not expose port 8791 publicly; the supplied app port is a trusted-LAN preview rather than a complete authenticated public service.
