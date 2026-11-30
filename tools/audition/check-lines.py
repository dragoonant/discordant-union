"""Listens to every recorded line with Whisper (CPU) and writes the ones that do not match to redo.json.

Run with a Python that has transformers, e.g. the Audio Studio's qwen-tts environment:
  <python> tools/audition/check-lines.py [--only merc]
"""
import difflib
import json
import os
import re
import subprocess
import sys

import numpy as np
import torch
from transformers import WhisperForConditionalGeneration, WhisperProcessor

D = 'audition/lines'
NAME = 'openai/whisper-small'
proc = WhisperProcessor.from_pretrained(NAME, local_files_only=True)
model = WhisperForConditionalGeneration.from_pretrained(NAME, local_files_only=True)
only = sys.argv[sys.argv.index('--only') + 1] if '--only' in sys.argv else ''


def norm(t):
    return re.sub(r'[^a-z ]', '', t.lower().replace('-', ' ')).split()


redo, seen = [], 0
for l in json.load(open(f'{D}/script.json', encoding='utf8')):
    f = f"{D}/{l['key']}.mp3"
    if only and l['merc'] != only:
        continue
    if not os.path.exists(f):
        redo.append(l['key'])
        print('MISSING', l['key'])
        continue
    pcm = subprocess.run(['ffmpeg', '-loglevel', 'error', '-i', f, '-ac', '1', '-ar', '16000', '-f', 'f32le', '-'], capture_output=True).stdout
    a = np.frombuffer(pcm, np.float32)
    x = proc(a, sampling_rate=16000, return_tensors='pt').input_features
    with torch.no_grad():
        ids = model.generate(x, language='en', task='transcribe', max_new_tokens=80)
    heard = proc.batch_decode(ids, skip_special_tokens=True)[0].strip()
    want, got = ''.join(norm(l['text'])), ''.join(norm(heard))
    score = difflib.SequenceMatcher(None, want, got).ratio()
    secs = len(a) / 16000
    slow = secs > 1.6 + len(l['text']) / 8  # rambling or a long silence
    fast = secs < len(l['text']) / 32  # cut short
    seen += 1
    if score < 0.72 or slow or fast:
        redo.append(l['key'])
        print(f"{l['key']}  {score:.2f}  {secs:.1f}s{' slow' if slow else ''}{' fast' if fast else ''}\n   want {l['text']}\n   got  {heard}")
json.dump(redo, open(f'{D}/redo.json', 'w'))
print(f'{seen} heard, {len(redo)} to redo')
