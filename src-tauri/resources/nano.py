"""Local Cohere Transcribe 2 Nano worker. Only setup connects to the network."""
import hashlib
import json
import os
from pathlib import Path
import sys

revision = "d99838e261282b5198596c33d7a106ca66230ff0"
digest = "4b59b6cec716eb988ac7e2e519293d42c5ddd6c615f58914849508f6d2bedc14"
model_dir = Path(sys.argv[2])
os.environ.update(HF_HUB_DISABLE_TELEMETRY="1", HF_HUB_DISABLE_IMPLICIT_TOKEN="1",
                  HF_HUB_DISABLE_XET="1", TOKENIZERS_PARALLELISM="false")
if sys.argv[1] == "install":
    from huggingface_hub import snapshot_download
    snapshot_download("CohereLabs/cohere-transcribe-2.0-nano", revision=revision,
                      allow_patterns=["*.json", "*.jinja", "model.safetensors"],
                      ignore_patterns=["tests/*"], local_dir=model_dir, max_workers=3,token=False)
    with (model_dir / "model.safetensors").open("rb") as f:
        if hashlib.file_digest(f, "sha256").hexdigest() != digest:
            raise RuntimeError("Model file failed integrity check")
    (model_dir / "ready").write_text(revision)
    sys.exit(0)

os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_PROGRESS_BARS="1")
import numpy as np
import torch
from transformers import AutoProcessor, AutoModelForSpeechSeq2Seq

torch.set_num_threads(min(6,os.cpu_count() or 4))
processor = AutoProcessor.from_pretrained(model_dir, local_files_only=True)
model = AutoModelForSpeechSeq2Seq.from_pretrained(model_dir,local_files_only=True,
                                                   dtype=torch.float32).eval()
audio = np.frombuffer(sys.stdin.buffer.read(), dtype="<f4").copy()
language = None if sys.argv[3] == "auto" else sys.argv[3]
mode = sys.argv[4]
segments = []

def flush(words):
    if not words:
        return
    start = words[0][1]
    segments.append(dict(text=" ".join(w[0] for w in words), start=start,
                         end=max(start+.15,words[-1][2]),
                         times=[round(w[1]-start,3) for w in words]))
    words.clear()

@torch.inference_mode()
def transcribe(chunk, offset):
    batch=processor.apply_transcription_request(chunk, language=language,transcript_mode=mode)
    output=model.generate(**batch,return_alignment_logits=True)
    texts=processor.decode(output.sequences,skip_special_tokens=True)
    if not any(x.strip() for x in texts):
        return
    alignment=processor.align_word_timestamps(texts,output.alignment_logits,batch["attention_mask"],
                    language=language,audio_chunk_index=batch["audio_chunk_index"])
    words=[]
    for word in alignment[0]["chunks"]:
        text=word["text"].strip()
        if not text:
            continue
        a,b=word["timestamp"]
        if a is None or b is None:
            continue
        a,b=offset+float(a),offset+float(b)
        if words and (a-words[-1][2]>.6 or a-words[0][1]>4 or sum(len(w[0])+1 for w in words)+len(text)>42):
            flush(words)
        words.append((text,a,b))
        if text.endswith((".","?","!","。","！","？")):
            flush(words)
    flush(words)

cursor=0
while cursor < len(audio):
    end=min(cursor+16000*32,len(audio))
    if end<len(audio):
        quiet=audio[end-64000:end].reshape(-1,800)
        end=end-64000+int(np.argmin((quiet**2).mean(axis=1)))*800+400
    if end-cursor>1600:
        transcribe(audio[cursor:end],cursor/16000)
    cursor=end
    print(json.dumps({"progress":int(100*cursor/len(audio))}),flush=True)
print(json.dumps({"segments":segments},ensure_ascii=False),flush=True)
