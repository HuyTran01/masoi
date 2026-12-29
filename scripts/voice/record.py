"""Records the narrator's lines into public/voice/v1 (VieNeu-TTS, voice Đức Trí). A take is kept only when a listener
(Whisper) hears it word for word. Files that exist are skipped, so to add a name: add a line to names.txt and run.
Plays nothing aloud. Commit the new files together with src/game/voiceNames.ts.

    uv venv --python 3.12 venv && uv pip install --python venv/bin/python vieneu faster-whisper soundfile soxr praat-parselmouth
    venv/bin/python scripts/voice/record.py                  # everything missing (about 2 hours from nothing)
    venv/bin/python scripts/voice/record.py --seconds 660    # one batch; exit code 3 = more to do
    venv/bin/python scripts/voice/record.py --verify 100     # listen again: every fixed line and 100 name lines, as mp3

A name that fails 6 takes on any of its lines goes to dropped.txt (delete its line there to try again).
Re-recording an existing line needs a new folder (v2): the files are cached for a year.
"""
import argparse
import functools
import json
import random
import re
import subprocess
import sys
import time
import unicodedata
from pathlib import Path

import numpy as np
import soundfile as sf
import soxr

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'public/voice/v1'
NAMES = ROOT / 'scripts/voice/names.txt'
DROPPED = ROOT / 'scripts/voice/dropped.txt'
MANIFEST = ROOT / 'src/game/voiceNames.ts'
VOICE = 'Đức Trí'
SR = 48000
# Old and new tone-mark placement are the same sound; the listener writes either, and writes numbers as digits.
TONE = {'òa': 'oà', 'óa': 'oá', 'ỏa': 'oả', 'õa': 'oã', 'ọa': 'oạ', 'òe': 'oè', 'óe': 'oé', 'ỏe': 'oẻ', 'õe': 'oẽ', 'ọe': 'oẹ',
        'ùy': 'uỳ', 'úy': 'uý', 'ủy': 'uỷ', 'ũy': 'uỹ', 'ụy': 'uỵ'}
UNITS = 'không một hai ba bốn năm sáu bảy tám chín'.split()
NUMBER = {str(n): UNITS[n] for n in range(10)} | {'10': 'mười', '20': 'hai mươi'} | {
    str(10 + n): f"mười {'lăm' if n == 5 else UNITS[n]}" for n in range(1, 10)}
# The role callouts open with a noise no listener spells twice the same way.
NOISE = re.compile(r'^(Gâu gâu|Khà khà khà|Cạch rốp|Keng|Vút\.\.\. Phập|Thịch\.\.\. thịch|Xoẹt|Haha|Boong)[.!… ]+')


def same(s):
    """The form two spellings of one sound share."""
    s = re.sub(r'[\W_]+', ' ', unicodedata.normalize('NFC', s).lower()).strip()
    for a, b in TONE.items():
        s = re.sub(a + r'\b', b, s)
    s = re.sub(r'\b(qu|[^\W\daeiouyăâêôơưàáảãạèéẻẽẹìíỉĩịòóỏõọùúủũụ]{1,3})([yỳýỷỹỵ])\b',
               lambda m: m[1] + 'iìíỉĩị'['yỳýỷỹỵ'.index(m[2])], s)  # Vy, Vi
    return ' '.join(NUMBER.get(w, w) for w in s.split())


# One sound, two spellings: the listener picks the commoner word ("Chung" comes back as "Trung"). Folded on both
# sides: tr/ch, s/x, d/gi/r and, this voice being southern, the hỏi and ngã tones. Huyền, sắc and the rest must match.
VOWEL = 'aăâeêioôơuưyàáảãạằắẳẵặầấẩẫậèéẻẽẹềếểễệìíỉĩịòóỏõọồốổỗộờớởỡợùúủũụừứửữựỳýỷỹỵ'
FOLD = str.maketrans('ãẵẫẽễĩõỗỡũữỹ', 'ảẳẩẻểỉỏổởủửỷ')


def heard_as(s):
    s = re.sub(r'\bku(?=\w)', 'cu ', same(s))  # "Cu Bin" comes back as "Kubin"
    s = re.sub(r'\bsát\b', 'xác', s)
    s = re.sub(r'\btr', 'ch', s)
    s = re.sub(r'\bx', 's', s)
    s = re.sub(rf'\bgi(?=[{VOWEL}])', 'd', s)
    s = re.sub(r'\bg(?=[iìíỉĩị]\b)', 'd', s)
    s = re.sub(r'\br', 'd', s)
    return s.translate(FOLD)


def spoken(text):
    """What the voice is fed: numbers as words."""
    return re.sub(r'\d+', lambda m: NUMBER.get(m[0], m[0]), text)


def older(text):
    """The other tone-mark placement, a second spelling to try."""
    for a, b in TONE.items():
        text = re.sub(b + r'\b', a, text)
    return text


def newer(text):
    for a, b in TONE.items():
        text = re.sub(a + r'\b', b, text)
    return text


def url_name(text):  # clipUrl in src/game/narration.ts
    h = 0x811C9DC5
    for byte in unicodedata.normalize('NFC', text).encode():
        h = ((h ^ byte) * 0x01000193) & 0xFFFFFFFF
    return f'{h:08x}.mp3'


@functools.lru_cache(1)
def engine():
    from vieneu import Vieneu
    return Vieneu()


@functools.lru_cache(1)
def ear():
    from faster_whisper import WhisperModel
    try:
        return WhisperModel('large-v3-turbo', device='mps', compute_type='float16')
    except ValueError:
        return WhisperModel('large-v3-turbo', device='cpu', compute_type='int8', cpu_threads=6)


def envelope(a, ms):
    n = int(SR * ms / 1000)
    return np.sqrt(np.convolve(a ** 2, np.ones(n) / n, 'same'))


def tidy(a):
    """Cut the silence at both ends, bring every line to one loudness."""
    e = envelope(a, 10)
    on = np.where(e > e.max() * 10 ** (-42 / 20))[0]
    a = a[max(0, on[0] - SR // 50):on[-1] + SR // 50]
    e = envelope(a, 20)
    return np.clip(a * 0.09 / np.sqrt((a[e > e.max() * 0.1] ** 2).mean()), -0.98, 0.98)


def say(text):
    return tidy(np.asarray(engine().infer(text, voice=VOICE), dtype=np.float32).squeeze())


def hear(a, sr=SR, prompt=None):
    seg, _ = ear().transcribe(soxr.resample(a, sr, 16000), language='vi', beam_size=5, condition_on_previous_text=False,
                              initial_prompt=prompt)
    return ' '.join(s.text.strip() for s in seg)


def movement(a):
    """How far the voice travels, in semitones: the measure of 'expressive' used to choose between good takes."""
    import parselmouth
    f = parselmouth.Sound(a.astype(np.float64), SR).to_pitch(0.01, 70, 500).selected_array['frequency']
    f = f[f > 0]
    st = 12 * np.log2(f / np.median(f))
    return float(np.percentile(st, 95) - np.percentile(st, 5))


# For a name the listener keeps turning into a set phrase ("tuần nữa", "lần nữa"): both sides of each pair, so it
# still has to choose by ear.
LOOKALIKES = ('Tuấn, tuần, Tuân, Minh, mình, Hiền, Hiển, Toàn, Toản, Phúc, phút, Thắng, tháng, Lân, lần, Hằng, hàng, '
              'Tuyền, Tuyển, Trúc, chút, Trung, chung.')


def heard_right(a, text, before):
    """How a take was heard word for word, or None. `before`: (audio, text) of what a short line follows in the game."""
    if heard_as(hear(a)) == heard_as(text):
        return 'alone'
    if before:
        joined = np.concatenate([before[0], np.zeros(int(0.3 * SR), np.float32), a])
        if heard_as(hear(joined)) == heard_as(f'{before[1]} {text}'):
            return 'after its lead'
    if heard_as(hear(a, prompt=LOOKALIKES)) == heard_as(text):
        return 'with the lookalikes named'
    return None


def render(text, before=None, tries=6, keep=1, relaxed=False, written=()):
    """A take heard word for word (of `keep` such, the liveliest), or None."""
    plain = spoken(text)
    forms = [plain, older(plain), re.sub(r'[!…]+|\.\.\.', ',', plain).rstrip(',') + '.', *written]
    good = []
    for k in range(tries):
        a = say(forms[k % len(forms) if k > 1 else 0])
        how = heard_right(a, text, before)
        if not how and relaxed and k >= tries // 2 and heard_as(hear(a)).endswith(heard_as(NOISE.sub('', text))):
            how = 'without its opening noise'
        if how:
            if how != 'alone':
                print(f'  heard {how}: {text}', flush=True)
            good.append((movement(a) if keep > 1 else 0, k, a))
        if len(good) == keep or (good and k >= tries // 2):
            break
    if not good:
        print(f'  last take heard as: {hear(a)}', flush=True)
    return max(good, key=lambda g: g[:2])[2] if good else None


def by_sentence(text):
    """A long line no whole take got right: each sentence on its own, joined at the sentence ends."""
    parts = re.split(r'(?<=[.!?…])\s+', text)
    while len(parts) > 1 and len(parts[0].split()) < 4:  # an opening noise stays with what follows it
        parts[:2] = [f'{parts[0]} {parts[1]}']
    takes = [render(p, tries=24, keep=1, relaxed=bool(NOISE.match(p))) for p in parts]
    if len(parts) < 2 or any(t is None for t in takes):
        return None
    print(f'  joined by sentence: {text}', flush=True)
    gap = np.zeros(int(0.3 * SR), np.float32)
    return np.concatenate([x for t in takes for x in (t, gap)][:-1])


def write(text, a):
    """mp3 mono 24 kHz 32 kbps, about -17 LUFS, dry: the game adds its own echo."""
    OUT.mkdir(parents=True, exist_ok=True)
    part = OUT / 'part.mp3'
    subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', 'pipe:0',
                    '-af', 'aresample=24000,volume=4dB,alimiter=limit=0.7:level=false', '-ar', '24000', '-b:a', '32k',
                    '-map_metadata', '-1', str(part)], input=a.astype('<f4').tobytes(), check=True)
    part.replace(OUT / url_name(text))


def read(text):
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(OUT / url_name(text)), '-f', 'f32le', '-ar', str(SR), '-ac', '1', 'pipe:1'],
                         capture_output=True, check=True).stdout
    return np.frombuffer(raw, '<f4')


def listed(path):
    return [x.strip() for x in path.read_text(encoding='utf-8').splitlines() if x.strip() and not x.startswith('#')] if path.exists() else []


def lines():
    out = subprocess.run(['npx', 'tsx', 'scripts/voice/clips.ts'], cwd=ROOT, capture_output=True, check=True, text=True).stdout
    return json.loads(out)


def have(text):
    return (OUT / url_name(text)).exists()


def manifest(templates):
    names = [n for n in listed(NAMES) if all(have(t.replace('{}', n)) for t in templates)]
    MANIFEST.write_text('// Generated by scripts/voice/record.py: the names that have their three lines in public/voice/v1.\n'
                        f'export const VOICE_NAMES: readonly string[] = {json.dumps(names, ensure_ascii=False)};\n', encoding='utf-8')
    return names


def context(text, data):
    """What a short line follows in the game: the role list's opening, or for "Và cả … nữa" the bloody night and the
    first death, always another player's."""
    if re.match(r'^\d+ ', text):
        leads = [data['fixed_by_start']('Ván này có')]
    elif text.startswith('Và cả '):
        leads = [data['fixed_by_start']('Một đêm đẫm máu')]
        first = next((d for d in (data['templates'][0].replace('{}', n) for n in ('Lan', 'Huy')) if have(d) and d.split()[-5] not in text), None)
        leads += [first] if first else []
    else:
        return None
    if not all(map(have, leads)):
        return None
    gap = np.zeros(int(0.3 * SR), np.float32)
    return np.concatenate([x for lead in leads for x in (read(lead), gap)][:-1]), ' '.join(leads)


def heard_again(text, data):
    """The file on disk, judged like a take."""
    audio = read(text)
    how = heard_right(audio, text, context(text, data))
    if not how and NOISE.match(text) and heard_as(hear(audio)).endswith(heard_as(NOISE.sub('', text))):
        how = 'without its opening noise'
    return how


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--seconds', type=float, default=1e9)
    p.add_argument('--verify', type=int)
    p.add_argument('--tries', type=int, default=6, help='takes per name line')
    args = p.parse_args()
    assert same('Khỏe, 8 người!') == same('Khoẻ tám người') and same('Thảo Vy') == same('thảo vi') and same('Thuý') != same('thúi')
    data = lines()
    data['fixed_by_start'] = lambda start: next(t for t in data['fixed'] if t.startswith(start))
    templates = data['templates']

    if args.verify is not None:
        names = manifest(templates)
        calls = [t.replace('{}', n) for n in names + data['seats'] for t in templates]
        picked = data['fixed'] + random.Random(1).sample(calls, min(args.verify, len(calls)))
        ways, bad = {}, []
        for text in picked:
            how = heard_again(text, data)
            if how:
                ways[how] = ways.get(how, 0) + 1
            else:
                bad.append((text, hear(read(text))))
        print(f'heard again: {len(picked) - len(bad)}/{len(picked)} ({len(data["fixed"])} fixed) {ways}')
        for text, heard in bad:
            print(f'  WRONG: {text} -> {heard}')
        return 0

    end = time.time() + args.seconds
    missing = []
    for text in data['fixed']:
        if have(text):
            continue
        if time.time() > end:
            return 3
        # The role list is read once a match; the rest are heard over and over.
        keep = 2 if re.match(r'\d+ ', text) else 5
        for _ in range(3):  # heard again as the mp3 the game will play: the encoding can cost a tone
            a = render(text, context(text, data), tries=16, keep=keep, relaxed=bool(NOISE.match(text)))
            if a is None:
                a = by_sentence(text)
            if a is None:
                missing.append(text)
                print(f'FIXED LINE FAILED: {text}', flush=True)
                break
            write(text, a)
            if heard_again(text, data):
                print(f'ok {text}', flush=True)
                break
            print(f'  the mp3 was heard wrong: {text}', flush=True)

    dropped = set(listed(DROPPED))
    done = 0
    for name in data['seats'] + listed(NAMES):
        texts = [t.replace('{}', name) for t in templates]
        if name in dropped or all(map(have, texts)):
            continue
        if time.time() > end:
            manifest(templates)
            print(f'batch done: {done} names', flush=True)
            return 3
        takes = {}
        for text in texts:
            # The same words, with a breath after the name or a livelier end: another way for the voice to say it.
            said = spoken(text)
            other = [said.replace(name, f'{name},'), said.replace(name, f', {name},'), newer(said), said.rstrip('.') + '!']
            a = render(text, context(text, data), tries=12 if name in data['seats'] else args.tries, written=other)
            if a is None:
                print(f'DROPPED {name}: {text}', flush=True)
                if name not in data['seats']:
                    with DROPPED.open('a', encoding='utf-8') as f:
                        f.write(name + '\n')
                else:
                    missing.append(text)
                break
            takes[text] = a
        else:
            for text, a in takes.items():
                write(text, a)
            done += 1
            print(f'ok {name}', flush=True)
    names = manifest(templates)
    wanted = {url_name(t) for t in data['fixed'] + [t.replace('{}', n) for n in names + data['seats'] for t in templates]}
    for stray in [p for p in OUT.glob('*.mp3') if p.name not in wanted]:
        stray.unlink()  # a reworded line, or the other lines of a name that was dropped
    print(f'all done: {len(names)} names recorded, {len(listed(DROPPED))} dropped, missing lines: {missing}')
    return 1 if missing else 0


if __name__ == '__main__':
    sys.exit(main())
