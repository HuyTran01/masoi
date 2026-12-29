"""Builds the narrator's name list and name data from duyet/vietnamese-namedb (MIT). Only given names and syllables
are kept, never a real person's full name.

    python3 scripts/voice/build_names.py <folder holding uit_member.json, boy*.txt, girl*.txt>

Writes scripts/voice/names.txt (the names to record; add a line by hand any time) and src/game/nameData.ts.
"""
import collections
import json
import re
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DATA = Path(sys.argv[1])

ONSET = 'ngh|ng|nh|ch|gh|gi|kh|ph|qu|th|tr|b|c|d|đ|g|h|k|l|m|n|p|r|s|t|v|x|'
RIME = ('(?:oai|oay|oeo|uây|uôi|uya|uyê|uyu|uyt|iêu|yêu|ươi|ươu|uyên|uyêt|uych|uynh|uyn|uyp|oan|oat|oang|oac|oam|oap|oanh|oach'
        '|oăn|oăt|oăng|oăc|oăm|oen|oet|oong|ooc|uân|uât|uâng|uênh|uêch|iên|iêt|iêng|iêc|iêm|iêp|yên|yêt|yêng|yêm|uôn|uôt|uông'
        '|uôc|uôm|ươn|ươt|ương|ươc|ươm|ươp|ai|ao|au|ay|âu|ây|eo|êu|ia|iu|oa|oe|oi|ôi|ơi|ua|uê|ui|uơ|uy|ưa|ưi|ưu'
        '|[aăâeêioôơuưy](?:ch|nh|ng|c|m|n|p|t)?)')
SYLLABLE = re.compile(rf'^(?:{ONSET}){RIME}$')
FAMILY = 'nguyễn trần lê phạm hoàng huỳnh phan vũ võ đặng bùi đỗ hồ ngô dương lý đinh đoàn lâm trịnh mai đào cao vương'.split()
FOREIGN = ('Tom John Jerry David Anna Alex Kevin Jack Lisa Jenny Tony Peter Mike Max Leo Mary Linda Lucy Emma Sam Ben Andy '
           'Henry James Daniel William Michael Julia Sarah Helen Rose Amy Bella Eric Harry Victor Julie Bob Alice Kate Jane').split()


def clean(s):
    return ' '.join(unicodedata.normalize('NFC', s).replace('Ð', 'Đ').lower().split())


def base(s):
    d = unicodedata.normalize('NFD', s)
    return unicodedata.normalize('NFC', ''.join(c for c in d if c not in '\u0300\u0301\u0303\u0309\u0323'))


def plain(s):
    return ''.join(c for c in unicodedata.normalize('NFD', s) if not unicodedata.combining(c)).replace('đ', 'd')


def valid(name):
    return all(SYLLABLE.match(base(w)) for w in name.split())


def title(s):
    return ' '.join(w[:1].upper() + w[1:] for w in s.split())


def lines(f):
    return [clean(x) for x in (DATA / f).read_text(encoding='utf-8').splitlines() if x.strip()]


people = [clean(x['full_name']).split() for x in json.loads((DATA / 'uit_member.json').read_text(encoding='utf-8'))]
token = collections.Counter(w for p in people for w in p)
given = collections.Counter(p[-1] for p in people if len(p) > 1 and valid(p[-1]))
# "Văn X" and "Thị X" are a filler and a name, not a two-syllable name.
pair = collections.Counter(' '.join(p[-2:]) for p in people if len(p) > 2 and p[-2] not in ('văn', 'thị') and valid(' '.join(p[-2:])))


def most(counter):
    return [n for n, _ in sorted(counter.items(), key=lambda x: (-x[1], x[0]))]


# The data is mostly men: the girls' lists fill the rest, commonest syllables first.
girls_one = sorted({n for n in lines('girl_one_word.txt') if valid(n)}, key=lambda n: (-token[n], n))
girls_two = sorted({n for n in lines('girl.txt') if len(n.split()) == 2 and valid(n) and n.split()[0] not in ('văn', 'thị')},
                   key=lambda n: (-pair[n], -min(token[w] for w in n.split()), -sum(token[w] for w in n.split()), n))


def fill(first, second, want, quota):
    out = list(dict.fromkeys(first[:quota]))
    out += [n for n in second if n not in out][: want - len(out)]
    out += [n for n in first[quota:] if n not in out][: want - len(out)]
    return out


one = fill(most(given), girls_one, 400, 300)
two = fill(most(pair), girls_two, 500, 340)

village = re.search(r'VILLAGE_NAMES: readonly string\[\] = `(.*?)`', (ROOT / 'src/game/villageNames.ts').read_text(), re.S)[1]
village = [n for n in re.split(r'\s*[,\n]\s*', village.strip()) if n]
bots = []
for f, pattern in (('src/App.tsx', r'const BOT_NAMES = \[(.*?)\];'), ('src/server/realtimeRooms.ts', r'const BOT_POOL[^\n]*= \[(.*?)\n\];')):
    block = re.search(pattern, (ROOT / f).read_text(), re.S)[1]
    bots += re.findall(r"name: '([^']+)'", block) or re.findall(r"'([^']+)'", block)

seen, out = set(), ['# One name per line. Add one, then run scripts/voice/record.py (see its header).']
for head, names in (('village', village), ('bots', bots), ('foreign', FOREIGN), ('one syllable', map(title, one)), ('two syllables', map(title, two))):
    out.append(f'# {head}')
    for n in names:
        if clean(n) not in seen:
            seen.add(clean(n))
            out.append(n)
(ROOT / 'scripts/voice/names.txt').write_text('\n'.join(out) + '\n', encoding='utf-8')

# Syllables of people's names, and the spelling a name typed without tone marks almost always means.
syllables = {w for w, c in token.items() if c >= 2 and SYLLABLE.match(base(w))}
syllables |= {w for f in ('boy_one_word.txt', 'girl_one_word.txt') for w in lines(f) if SYLLABLE.match(base(w))}
syllables |= set(FAMILY) | {w for n in one + two for w in n.split()}
seen_as = collections.defaultdict(collections.Counter)
for counter in (given, pair, collections.Counter(n for f in ('boy.txt', 'girl.txt', 'boy_one_word.txt', 'girl_one_word.txt') for n in set(lines(f)) if valid(n))):
    for n, c in counter.items():
        seen_as[plain(n)][n] += c
toneless = {}
for key, spellings in seen_as.items():
    best, c = max(spellings.items(), key=lambda x: (x[1], x[0]))
    if best != key and c >= 0.8 * sum(spellings.values()) and clean(best) in seen:
        toneless[key] = title(best)
(ROOT / 'src/game/nameData.ts').write_text(
    '// Generated by scripts/voice/build_names.py from duyet/vietnamese-namedb (MIT). Do not edit.\n'
    f"export const NAME_SYLLABLES =\n  '{' '.join(sorted(syllables))}';\n\n"
    'export const TONELESS_NAMES: Readonly<Record<string, string>> = '
    + json.dumps(dict(sorted(toneless.items())), ensure_ascii=False, separators=(',', ':')) + ';\n', encoding='utf-8')
print(f'{len(seen)} names ({len(one)} one, {len(two)} two), {len(syllables)} syllables, {len(toneless)} toneless')
for w in 'của vợ chồng mẹ khách người chơi gà con sói già boy pho no'.split():
    assert w not in syllables, w
for k in 'hung dung tuan kiet'.split():
    print(k, dict(seen_as[k]), toneless.get(k))
print('tuan kiet', dict(seen_as['tuan kiet']), toneless.get('tuan kiet'))
