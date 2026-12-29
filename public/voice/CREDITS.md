# Narrator voice

The files in `v1/` are AI-generated speech, made with [VieNeu-TTS](https://github.com/pnnbao97/VieNeu-TTS)
(v3 Turbo, preset voice "Đức Trí") by Pham Nguyen Ngoc Bao, licensed Apache 2.0. The preset comes from a
real speaker who, according to the model card, consented to synthetic speech.

The name list is drawn from [duyet/vietnamese-namedb](https://github.com/duyet/vietnamese-namedb) (MIT,
Copyright (c) 2016-2025 Van-Duyet Le). Only given names and syllables are used.

Record new names: add a line to `scripts/voice/names.txt` and run `scripts/voice/record.py` (see its header).
