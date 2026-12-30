"""Depuis la racine, python tools/voix.py (Piper 1.9, FFmpeg et Node 24)."""
import hashlib
import io
import json
from pathlib import Path
import subprocess
import wave
import onnxruntime as ort
from piper_tts.config import PiperConfig
from piper_tts import PiperVoice, SynthesisConfig

model = Path('raw/voix/fr_FR-tom-medium.onnx')
out = Path('public/voix')
out.mkdir(parents=True, exist_ok=True)
lines = json.loads(subprocess.check_output(['node', '--experimental-transform-types', 'tools/repliques.mjs']))
options = ort.SessionOptions()
options.intra_op_num_threads = 3
voice = PiperVoice(ort.InferenceSession(str(model), sess_options=options),
                   PiperConfig.from_dict(json.loads(Path(str(model)+'.json').read_text())))
cfg = SynthesisConfig(length_scale=1.02, noise_scale=.54, noise_w_scale=.54, sentence_silence=.15)
index = {}
for i, line in enumerate(lines):
    name = hashlib.sha256(line.encode()).hexdigest()[:14]
    index[line] = name
    dest = out / (name + '.mp3')
    if dest.is_file() and dest.stat().st_size:
        continue
    print(i + 1, len(lines), line[:42], flush=True)
    data = io.BytesIO()
    with wave.open(data, 'wb') as wav:
        voice.synthesize_wav(line, wav, syn_config=cfg)
    # Un peu plus grave, un médium présent au-dessus du vent, de la marge pour le mix.
    filters = ('asetrate=40131,aresample=24000,atempo=1.08,highpass=f=75,'
               'equalizer=f=155:t=q:w=1:g=2,equalizer=f=2400:t=q:w=1:g=2,'
               'acompressor=threshold=0.11:ratio=2.5:attack=8:release=100:makeup=1.55,'
               'alimiter=limit=0.87:level=false')
    tmp = dest.with_suffix('.tmp.mp3')
    subprocess.run(['ffmpeg','-loglevel','error','-y','-i','pipe:0','-af',filters,
                    '-b:a','64k','-ac','1',str(tmp)],input=data.getvalue(),check=True)
    tmp.replace(dest)
Path('src/school/repliques.json').write_text(json.dumps(index, ensure_ascii=False, indent=2)+'\n')
