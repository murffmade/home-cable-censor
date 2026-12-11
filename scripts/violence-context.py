"""Local CLIP context scoring. Scores are relative similarities, not safety probabilities."""
import json
import hashlib
import pathlib
import re
import numpy as np

POSITIVE = [
 'a movie scene showing a severely burned human body',
 'a movie scene showing a corpse with bloody wounds',
 'a movie scene showing a person lying in a pool of blood',
 'a movie scene showing a badly injured person with blood on their face',
 'a movie scene showing a person being stabbed with a knife',
 'a movie scene showing someone being violently attacked',
 'a movie scene showing a person being drowned or tortured',
 'a movie scene showing graphic gore and exposed human flesh',
 'a movie scene showing a dead human body covered in blood',
 'a movie scene showing severe wounds and mutilation',
]
NEGATIVE = [
 'a normal movie scene showing people talking',
 'a movie scene showing an uninjured person standing in a hallway',
 'a movie scene showing people sitting in a car',
 'a movie scene showing someone sleeping in bed',
 'a movie scene showing food and raw meat on a kitchen counter',
 'movie end credits with text on a black background',
 'a movie title card with logos and text',
 'a movie scene showing ordinary furniture in a room',
 'a movie scene showing an uninjured person swimming or bathing',
 'a movie scene showing two people kissing or embracing',
 'a movie scene showing doctors caring for an uninjured patient',
 'a movie scene showing a red carpet or a red wall',
 'a movie scene showing someone walking outdoors at night',
 'a movie scene showing someone holding a flashlight',
 'a movie scene showing an uninjured person lying on the floor',
]

def token_ids(folder, texts):
    # CLIP's byte BPE, restricted to these checked-in ASCII English prompts.
    vocab = json.loads((folder / 'vocab.json').read_text(encoding='utf-8'))
    merges = (folder / 'merges.txt').read_text(encoding='utf-8').splitlines()[1:]
    ranks = {tuple(line.split()): i for i, line in enumerate(merges) if len(line.split()) == 2}
    all_ids = []
    for text in texts:
        if not text.isascii():
            raise ValueError('Context prompts must be ASCII.')
        ids = [vocab['<|startoftext|>']]
        for word in re.findall(r"'s|'t|'re|'ve|'m|'ll|'d|[a-z]+|[0-9]|[^\s\w]+", text.lower()):
            pieces = tuple(word[:-1]) + (word[-1] + '</w>',)
            while len(pieces) > 1:
                pair = min(zip(pieces, pieces[1:]), key=lambda p: ranks.get(p, float('inf')))
                if pair not in ranks:
                    break
                merged = []
                i = 0
                while i < len(pieces):
                    if i + 1 < len(pieces) and pieces[i:i+2] == pair:
                        merged.append(''.join(pair))
                        i += 2
                    else:
                        merged.append(pieces[i])
                        i += 1
                pieces = tuple(merged)
            ids.extend(vocab[piece] for piece in pieces)
        ids.append(vocab['<|endoftext|>'])
        all_ids.append(ids)
    width = max(map(len, all_ids))
    input_ids = np.full((len(texts), width), vocab['<|endoftext|>'], dtype=np.int64)
    mask = np.zeros_like(input_ids)
    for i, ids in enumerate(all_ids):
        input_ids[i, :len(ids)] = ids
        mask[i, :len(ids)] = 1
    return input_ids, mask

def make_embeddings(folder, session_factory):
    engine = session_factory(folder / 'text_model_quantized.onnx', 'cpu')
    ids, mask = token_ids(folder, POSITIVE + NEGATIVE)
    inputs = {'input_ids': ids, 'attention_mask': mask}
    outputs = engine.run(None, {field.name: inputs[field.name] for field in engine.get_inputs()})
    for output in outputs:
        if output.ndim == 2 and output.shape[-1] == 512:
            embedding = output.astype(np.float32)
            embedding /= np.linalg.norm(embedding, axis=-1, keepdims=True)
            np.save(folder / 'prompts.npy', embedding)
            return embedding
    raise RuntimeError('Unexpected context text model output.')

class ContextDetector:
    def __init__(self, folder, session_factory):
        self.folder = pathlib.Path(folder)
        import onnxruntime as ort
        name = 'vision_model_quantized.onnx'
        expected = '583fd1110a514667812fee7d684952aaf82a99b959760c8d7dca7e0ab9839299'
        if hashlib.sha256((self.folder / name).read_bytes()).hexdigest() != expected:
            raise RuntimeError('Context model checksum mismatch. Run scanner setup again.')
        self.engine = session_factory(self.folder / name, 'cpu')
        self.device = 'gpu' if 'DmlExecutionProvider' in self.engine.get_providers() else 'cpu'
        self.embeddings = np.load(self.folder / 'prompts.npy', allow_pickle=False)
        if self.embeddings.shape != (len(POSITIVE) + len(NEGATIVE), 512) or not np.all(np.isfinite(self.embeddings)):
            raise RuntimeError('Context prompt embeddings are invalid.')

    def score(self, pixels):
        mean = np.array([.48145466, .4578275, .40821073], dtype=np.float32)[None, :, None, None]
        std = np.array([.26862954, .26130258, .27577711], dtype=np.float32)[None, :, None, None]
        normalized = (pixels / 255. - mean) / std
        if 'float16' in self.engine.get_inputs()[0].type:
            normalized = normalized.astype(np.float16)
        outputs = self.engine.run(None, {self.engine.get_inputs()[0].name: normalized})
        embedding = next(out for out in outputs if out.ndim == 2 and out.shape[-1] == 512)
        if not np.all(np.isfinite(embedding)):
            raise RuntimeError('Context model returned invalid scores.')
        embedding = embedding / np.maximum(np.linalg.norm(embedding, axis=-1, keepdims=True), 1e-8)
        similarities = embedding @ self.embeddings.T
        positive = similarities[:, :len(POSITIVE)].max(axis=1)
        negative = similarities[:, len(POSITIVE):].max(axis=1)
        return 1 / (1 + np.exp(-np.clip((positive-negative)*100, -60, 60))), positive, negative


def combine_scores(context_scores, gore_score):
    # Crops add evidence only when the full frame also supports a violent context.
    # This guards against food/skin/text crops dominating an otherwise ordinary scene.
    if len(context_scores) != 3 or not np.all(np.isfinite(context_scores)) or not np.isfinite(gore_score):
        raise RuntimeError('Invalid contextual scan scores.')
    if min(context_scores) < 0 or max(context_scores) > 1 or gore_score < 0 or gore_score > 1:
        raise RuntimeError('Scan scores outside valid range.')
    full = float(context_scores[0])
    contextual = max(full, min(float(max(context_scores[1:])), full + .15))
    return max(contextual, float(gore_score) if full >= .35 else 0.)
