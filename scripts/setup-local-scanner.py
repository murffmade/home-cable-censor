"""Download pinned local inference weights only; this script never reads media."""
import hashlib
import pathlib
import urllib.request

ROOT = pathlib.Path(__file__).resolve().parents[1]
REVISION = '68667681a0a99593d9d1abcc70d83b6a400e6406'
MODEL = 'OwenElliott/image-safety-classifier-s'
SHA256 = 'fef443ed68ae25ed693b6fef9e456071692ed3963cff4168acb39c3de6f017e7'
folder = ROOT / 'models' / 'image-safety-classifier-s'
folder.mkdir(parents=True, exist_ok=True)
target = folder / 'model.onnx'
if not target.exists() or hashlib.sha256(target.read_bytes()).hexdigest() != SHA256:
    temporary = folder / 'download.partial'
    print('Downloading local model (24 MB)…', flush=True)
    urllib.request.urlretrieve(f'https://huggingface.co/{MODEL}/resolve/{REVISION}/onnx/image-safety-classifier-s.onnx', temporary)
    if hashlib.sha256(temporary.read_bytes()).hexdigest() != SHA256:
        temporary.unlink()
        raise RuntimeError('Model checksum mismatch. Nothing was installed.')
    temporary.replace(target)
for name in ['LICENSE', 'LICENSE-APACHE-SwiftFormer', 'README.md']:
    urllib.request.urlretrieve(f'https://huggingface.co/{MODEL}/resolve/{REVISION}/{name}', folder / name)
print('Local model ready; SHA-256 verified.', flush=True)


# Local context model. Pinned weights are used for inference; no video is sent out.
CONTEXT_REVISION = '6b7c523703ae26e39be4b03774966f8571c7f523'
context_folder = ROOT / 'models' / 'violence-context'
context_folder.mkdir(parents=True, exist_ok=True)
context_files = {
    'onnx/vision_model_quantized.onnx': '583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299',
    'onnx/text_model_quantized.onnx': '73baab855d406190da9faa498cfedf65f15cf309f4cc7385b7b032e6d08e5c3a',
    'vocab.json': None, 'merges.txt': None, 'README.md': None,
}
for name, expected in context_files.items():
    target = context_folder / pathlib.Path(name).name
    if not target.exists() or (expected and hashlib.sha256(target.read_bytes()).hexdigest() != expected):
        temporary = target.with_suffix('.partial')
        print('Downloading local context model: ' + target.name, flush=True)
        urllib.request.urlretrieve(f'https://huggingface.co/Xenova/clip-vit-base-patch32/resolve/{CONTEXT_REVISION}/{name}', temporary)
        if expected and hashlib.sha256(temporary.read_bytes()).hexdigest() != expected:
            temporary.unlink()
            raise RuntimeError('Context model checksum mismatch.')
        temporary.replace(target)
from importlib import import_module
import shutil
shutil.copyfile(ROOT / 'scripts' / 'clip-model-LICENSE.txt', context_folder / 'LICENSE')
context_module = import_module('violence-context')
worker_module = import_module('local-scan-worker')
context_module.make_embeddings(context_folder, worker_module.session)
print('Enhanced local scanner ready. Context inference uses CPU on Windows and Synology.', flush=True)
