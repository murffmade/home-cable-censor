"""Offline, frame-by-frame local inference. Raw 224x224 RGB frames arrive on stdin.

Uses local gore and contextual violence models together. A score is a model output, not a calibrated
probability of a film being safe. This worker does not download or upload anything.
"""
import argparse
import hashlib
import json
import pathlib
import sys
import time

SHA256 = 'fef443ed68ae25ed693b6fef9e456071692ed3963cff4168acb39c3de6f017e7'

def emit(value):
    print(json.dumps(value, allow_nan=False), flush=True)

def session(model, device):
    import onnxruntime as ort
    ort.disable_telemetry_events()
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    options.enable_mem_pattern = False
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    available = ort.get_available_providers()
    providers = ['CPUExecutionProvider']
    if device != 'cpu' and 'DmlExecutionProvider' in available:
        providers = ['DmlExecutionProvider', 'CPUExecutionProvider']
    try:
        result = ort.InferenceSession(str(model), sess_options=options, providers=providers)
    except Exception:
        if providers == ['CPUExecutionProvider']:
            raise
        result = ort.InferenceSession(str(model), sess_options=options, providers=['CPUExecutionProvider'])
    return result

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--model', required=True)
    parser.add_argument('--device', choices=['auto', 'cpu'], default='auto')
    parser.add_argument('--fps', type=float, default=2)
    parser.add_argument('--duration', type=float, default=1)
    parser.add_argument('--threshold', type=float, default=.5)
    parser.add_argument('--probe', action='store_true')
    args = parser.parse_args()
    model = pathlib.Path(args.model)
    if hashlib.sha256(model.read_bytes()).hexdigest() != SHA256:
        raise RuntimeError('Local model checksum mismatch. Run scanner setup again.')
    import numpy as np
    engine = session(model, args.device)
    # The pinned export includes normalization and softmax; label order is NSFL, NSFW, SFW.
    inputs = engine.get_inputs()
    if len(inputs) != 1 or inputs[0].shape[-2:] != [224, 224]:
        raise RuntimeError('Unexpected local model input format.')
    name = inputs[0].name
    engine.run(None, {name: np.zeros((1, 3, 224, 224), dtype=np.float32)})
    from importlib import import_module
    from PIL import Image
    context_module = import_module('violence-context')
    context = context_module.ContextDetector(model.parent.parent / 'violence-context', session)
    context.score(np.zeros((3, 3, 224, 224), dtype=np.float32))
    emit({'type': 'ready', 'device': context.device})
    if args.probe:
        return
    start = time.monotonic()
    frame_bytes = 448 * 448 * 3
    count = 0
    hits = []
    last_report = 0
    while True:
        raw = bytearray()
        while len(raw) < frame_bytes:
            chunk = sys.stdin.buffer.read(frame_bytes - len(raw))
            if not chunk:
                break
            raw.extend(chunk)
        if not raw:
            break
        if len(raw) != frame_bytes:
            raise RuntimeError('Video decoding ended with an incomplete frame.')
        image = np.frombuffer(raw, dtype=np.uint8).reshape(448, 448, 3)
        full = np.asarray(Image.fromarray(image).resize((224, 224), Image.Resampling.BILINEAR))
        views = np.stack([full, image[112:336,112:336], image[224:448,112:336]]).transpose(0,3,1,2).astype(np.float32)
        pixels = views[:1]
        scores = np.asarray(engine.run(None, {name: pixels})[0]).reshape(-1)
        if len(scores) != 3 or not np.all(np.isfinite(scores)) or abs(float(scores.sum()) - 1) > .01:
            raise RuntimeError('Unexpected local model output.')
        at = count / args.fps
        full_context, _, _ = context.score(views[:1])
        base_score = context_module.combine_scores([full_context[0]] * 3, float(scores[0]))
        # Crops can add at most 0.15 to the full-frame score. Skip their cost
        # whenever they cannot change this frame's flag/no-flag decision.
        if base_score < args.threshold and full_context[0] + .15 >= args.threshold:
            crop_context, _, _ = context.score(views[1:])
            contextual = [full_context[0], crop_context[0], crop_context[1]]
            score = context_module.combine_scores(contextual, float(scores[0]))
        else:
            score = base_score
        if score >= args.threshold:
            # Coalesce nearby detections, bounding memory for long films.
            if hits and at - hits[-1]['last'] <= 2:
                hits[-1]['last'] = at
                hits[-1]['score'] = max(hits[-1]['score'], score)
            else:
                hits.append({'first': at, 'last': at, 'score': score})
        count += 1
        now = time.monotonic()
        if now - last_report > 1:
            emit({'type': 'progress', 'frames': count, 'position': min(args.duration, count / args.fps), 'elapsed': now - start})
            last_report = now
    if not count:
        raise RuntimeError('No video frames were decoded.')
    emit({'type': 'complete', 'frames': count, 'elapsed': time.monotonic() - start, 'hits': hits})

if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        emit({'type': 'error', 'error': str(error)[:400]})
        sys.exit(1)
