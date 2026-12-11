# Third-party notices

No top-level redistribution license has been selected for the application source. The components below retain their own licenses; publishing this repository does not replace those terms.

| Component | Use / license location |
| --- | --- |
| hls.js | Browser compatibility playback; Apache-2.0. Installed through npm; see its package license. |
| Lato fonts | Roku labels and generated graphics; SIL Open Font License. Full notice: `roku/fonts/OFL.txt`. |
| OpenAI CLIP / Xenova ONNX conversion | Local context scoring; MIT. Full license is in `scripts/clip-model-LICENSE.txt` and copied beside downloaded model files. Model card: https://huggingface.co/Xenova/clip-vit-base-patch32 |
| OwenElliott image-safety-classifier-s | Local gore classification; MIT fine-tuned weights with Apache-2.0 SwiftFormer base. Setup downloads `LICENSE` and `LICENSE-APACHE-SwiftFormer` beside the model. Model card: https://huggingface.co/OwenElliott/image-safety-classifier-s |
| ONNX Runtime, NumPy, Pillow | Local Python inference/preprocessing; installed from the pinned requirements. Their distributions contain license notices. |
| Node.js, Debian, Python and FFmpeg | Container runtime/system dependencies; installed from their upstream distributions. FFmpeg's applicable license depends on enabled build components; Debian's distribution includes its notices. |

Model weights are not committed to Git or embedded in source ZIPs. The setup downloads pinned revisions and verifies weight hashes. The Docker image installs model/runtime dependencies at build time. Review upstream notices before redistributing built images or modifying model distribution.

Media used by an installation belongs to its respective rights holders. No movies, clips, copyrighted evaluation screenshots, private account data or viewing history are included here. Only process content you are authorized to use.
