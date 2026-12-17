"""Eleanor's voicemail (spec 0037), IndexTTS-2.5 (ai_audio/index-tts, bilibili model licence): her ref voice with the
'afraid' emotion vector. Run from ai_audio/index-tts with its .venv python; then eleanor_grab.py on the chosen take
(shipped: grab_1, cut at 4.60 s, a beat into "believe").
"""
import os, sys
sys.path.insert(0, os.getcwd())
from indextts.infer_v2_5 import IndexTTS2
REF = r"C:\Users\leo-msi-a16\ai_audio\refs\aud_eleanor_sarah.wav"
OUT = r"C:\Users\leo-msi-a16\ai_audio\takes\eleanor_index"
TEXT = "It's me. Please, pick up... Whatever happens, don't believe what you read in my notes."
tts = IndexTTS2(cfg_path="checkpoints/config.yaml", model_dir="checkpoints", use_bf16=True)
for i, vec in enumerate([[0, 0, 0.2, 0.9, 0, 0, 0, 0]] * 3 + [[0, 0, 0.1, 1.0, 0, 0, 0.2, 0]] * 2):
    out = os.path.join(OUT, f"grab_{i}.wav")
    tts.infer(spk_audio_prompt=REF, text=TEXT, output_path=out, lang="EN", emo_vector=vec, emo_alpha=1.0, use_random=False)
    print("WROTE", out, flush=True)
