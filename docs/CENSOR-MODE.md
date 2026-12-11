# Censor Mode and local scanning

## Workflow

1. On a native installation, open **Censor Mode** on the server PC at `localhost`. On a NAS, use **Parent sign-in** first.
2. Select a movie or episode. The parent preview is the **original, unedited** video. Some codecs require a desktop video player for manual review.
3. Choose a sensitivity and Standard/Thorough scan, then click **Scan locally**. One scan runs at a time. It can continue if you leave the page; reopen the title to see its status/results. Cancel stops that scan's decoder/model processes.
4. Preview suspected intervals. Use **Add all suggested scenes** or add individual suggestions. Adjust or remove mistakes. You can also add scenes manually or mark the preview's current time.
5. Choose the action for each interval. Start/end values are seconds from the **original file**, not a shortened edited timeline.
6. After checking the title, select **Reviewed** and save. A reviewed title with no marked scenes is permitted unchanged. Importing new suggestions resets the editor to Not reviewed; saving a scan never approves a title.
7. Click **Prepare protected video**. It saves the current review and creates a separate MP4. Wait for the ready message. First preparation can be slow; later playback reuses the copy.
8. Enable **Censor Mode**. It applies to every player in this instance, including Roku. Unreviewed or replaced sources cannot play. Prepare the required titles before family viewing.

Scanning does not modify original media, saved scene markers or an existing parent approval. New suggestions take effect only after you import/edit them, approve the review and render the protected copy.

## Actions

| Action | Protected picture/audio | Timing |
| --- | --- | --- |
| Blur picture | Full-frame blur; sound remains unless a mute marker overlaps. | Original duration retained. |
| Mute audio | Sound removed; picture remains. | Original duration retained. |
| Skip / hide scene | Picture black and audio silent underneath the player jump. | On Demand jumps ahead. Live playback holds the hidden interval to preserve broadcast timing. |

Combine overlapping Blur and Mute markers to apply both. A 150 ms guard band pads marked boundaries. Blur does not track individual objects. The system does not automatically detect profanity or censor captions.

## Why protection survives seeking

The server completes the protected MP4 before handing it to the player. Fullscreen and native seeking decode the altered pixels/audio, rather than bypassing a browser overlay. A skip interval is already black/silent even if a client shows a moment of it before jumping.

Protected MP4s remain the original duration. Shared resume positions and seek targets therefore use the original-file clock on web and Roku. A resume within a skip scene advances beyond it. Live channels retain their broadcast clock.

With mode enabled, original `/media` requests and old compatibility HLS streams are denied. Protected-file requests validate the current source fingerprint and review. Stop existing players before changing mode, reviews or files: previously downloaded bytes cannot be recalled. Changing an already-streaming review is not an instantaneous revocation mechanism.

## Scan settings

| Setting | Candidate frame threshold | Required scene peak |
| --- | --- | --- |
| More sensitive | 0.40 | 0.65 |
| Balanced | 0.50 | 0.80 |
| Fewer flags | 0.65 | 0.90 |

**Standard** samples one frame per second; **Thorough** samples two. More detail costs more time and still does not analyze every frame. Brief shots can fall between samples.

The scanner combines a local gore classifier with CLIP context comparisons for injuries, corpses, blood, attacks and ordinary film imagery. It examines a full frame and, where needed, center/lower regions. Full-frame context limits how much a crop can increase the score. A scene must contain stronger evidence before surrounding weaker footage is retained. Suggested intervals receive two seconds of padding and nearby detections merge.

Scores rank suggestions; they are **not calibrated probabilities** of violence or safety. The models do not provide a certified safety assessment, understand all context, or perform full temporal action recognition. Ordinary dialogue, bathing, medical treatment, frightening expressions and props can still be flagged. Violence, especially short or implied actions, can be missed.

## Local processing and model files

Setup downloads roughly 180 MB of pinned weights from Hugging Face, verifies SHA-256 hashes, preserves license files and generates prompt embeddings locally. During scanning, FFmpeg sends sampled RGB frames through memory to local ONNX Runtime; frames are not sent to an API. Saved scan results contain timestamps/scores, not uploaded video.

- Gore component: `OwenElliott/image-safety-classifier-s`, revision `68667681a0a99593d9d1abcc70d83b6a400e6406`.
- Context component: `Xenova/clip-vit-base-patch32`, revision `6b7c523703ae26e39be4b03774966f8571c7f523`.
- Context inference uses quantized CPU execution for consistency across Windows and Linux. The smaller gore model can use Windows DirectML where supported.
- Model files live in `models/`; scan metadata in `data/censor-scans`; reviews/settings in `data/censor.json`; rendered copies in `data/censor-cache`.

Models are not shipped as Git/release assets. Rerun setup to install or repair them. Old scanner-version suggestions are not reused automatically. Existing parent-authored reviews remain intact.

## What has actually been tested

A development test used one local copy of *Halloween II (1981)*. A full scan was followed by targeted visual checks; that same movie informed tuning, so it is **not a held-out accuracy benchmark**.

| Observation | Original detector | Enhanced detector |
| --- | --- | --- |
| Full-film processing time on development PC | About 120 seconds, GPU-assisted | About 339 seconds, CPU context |
| Suggested intervals | 5 | 25 after the strong-scene gate |
| Three specifically checked misses: wider burned body, scalding, blood pool | Missed | Covered |
| Raw meat and ending-credit false alarms at checked timestamps | Flagged | Excluded |
| Other false alarms | Present | Still present, including ordinary scenes |

The initial enhanced output contained 195 intervals before the scene-peak filter; the final filter was applied to the complete saved inference output and reduced that to 25. No precision/recall percentage is claimed. No real-movie frames, copyrighted clips or private viewing data are included in this repository.

Node tests check rendered pixels and audio, direct seeks, source preservation, shared resume, revocation of stale copies, parent auth, cancellation and permission/isolation behavior. Python tests check score validation and decision-equivalent crop shortcuts. These are software correctness checks, not model-accuracy guarantees. The Linux Docker image passed an automated build and synthetic end-to-end scan/render/playback check on GitHub. DS1821+ performance and physical-device playback remain unvalidated.

## Remaining playback limits

- Protected output uses the first video/audio streams, stereo AAC and up to 1080p. Alternate language/audio tracks are not preserved as selectable tracks.
- Captions are disabled in protected playback to avoid exposing removed dialogue.
- External streams, automatic promos and unreviewed clips are blocked in Censor Mode. Generated local weather remains available.
- Preparing a film requires time and additional disk space. Cache eviction is manual.
- Private titles stay outside the regular editor list and Tape Library. Censor Mode does not grant access to Mature/Hidden/private content. The supplied LAN deployment does not provision the account gateway or viewer accounts.
