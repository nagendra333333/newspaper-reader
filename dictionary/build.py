"""Makes web/dict-*.txt, the dictionaries that are built into the reader. Only needed again when a source changes.

    python3 build.py SOURCES           SOURCES is a folder that holds:
        wordnet/                       npm pack wordnet-db@3.1.14, unpacked
        forms/                         *.exc from Debian's wordnet-base (rose -> rise)
        langle/hi, ta, te, bn, mr, ur  npm pack @langle/en-hi and so on, unpacked
        olam-enml.json                 github.com/akshays-repo/olam-enml-json

One line for each word, sorted, fields parted by tabs:
    word    n|meaning|example|words like it    v|...        English
    word    noun|meaning|hint                               other languages
    =China  starts the meanings of a word that is written with a capital;  >rise v  points to the basic form
"""
import collections, glob, json, os, re, sys

SRC, OUT, HERE = sys.argv[1], os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'web'), os.path.dirname(os.path.abspath(__file__))
plain = lambda t: re.sub(r'\s+', ' ', t.replace('|', '/').replace('\t', ' ')).strip()
order = lambda k: k.encode('utf-16-be')      # the way JavaScript compares


def save(code, lines):
    path = os.path.join(OUT, f'dict-{code}.txt')
    with open(path, 'w', encoding='utf8', newline='\n') as f:
        f.write('\n' + ''.join(k + '\t' + '\t'.join(v) + '\n' for k, v in sorted(lines.items(), key=lambda x: order(x[0])) if v))
    print(f'{code}: {len(lines):,} words, {os.path.getsize(path) / 1e6:.1f} MB')


# ---------- English: WordNet, our own list for small and new words, and irregular forms ----------
def english():
    words, sets, POS = {}, {}, {'noun': 'n', 'verb': 'v', 'adj': 'a', 'adv': 'r'}
    used = collections.Counter()      # how often a word was met as noun, verb...
    for l in open(f'{SRC}/wordnet/dict/index.sense'):
        key, _, _, n = l.split()
        lemma, rest = key.split('%')
        used[lemma.replace('_', ' '), {'1': 'n', '2': 'v', '3': 'a', '4': 'r', '5': 'a'}[rest[0]]] += int(n)
    for name, p in POS.items():
        for l in open(f'{SRC}/wordnet/dict/data.{name}', encoding='latin-1'):
            if l[0] == ' ':
                continue
            head, gloss = l.split(' | ', 1)
            f = head.split(' ')
            n = int(f[3], 16)
            lemmas = [re.sub(r'\((?:a|p|ip)\)$', '', f[4 + 2 * i]).replace('_', ' ') for i in range(n)]
            parts = re.findall(r'"[^"]*"|[^"]+', gloss)
            says = [q.strip('"').strip() for q in parts if q.startswith('"')]
            sets[p, f[0]] = (int(f[1]), lemmas, plain(''.join(q for q in parts if not q.startswith('"'))).strip('; '), says)
    found = collections.defaultdict(list)
    for name, p in POS.items():
        for l in open(f'{SRC}/wordnet/dict/index.{name}'):
            if l[0] == ' ':
                continue
            f = l.split()
            word, offsets = f[0].replace('_', ' '), f[-int(f[2]):]
            if len(word.split(' ')) > 4:
                continue
            for off in offsets:
                kind, lemmas, meaning, says = sets[p, off]
                if name == 'noun' and kind in (5, 20) and (meaning.startswith(('type genus', 'a genus', 'genus')) or re.search(r'\b(?:family|order|genus) [A-Z]', ' '.join(lemmas))):
                    continue      # scientific names of plants and animals
                mine = next((x for x in lemmas if x.lower() == word), word)
                example = next((s for s in says if re.search(r'\b' + re.escape(word[:max(4, len(word) - 2)]), s, re.I)), '')
                like = [x for x in lemmas if x.lower() != word][:4]
                found[word].append((mine != mine.lower(), p, meaning, example, ', '.join(like)))
    for word, S in found.items():
        out = []
        for big in (False, True):
            some = [s for s in S if s[0] == big]
            if not some:
                continue
            kinds = sorted({s[1] for s in some}, key=lambda p: -used[word, p])
            got = [s for p in kinds for s in [q for q in some if q[1] == p][:3]][:7]
            out.append((big, ['|'.join((p, m, e if i < 5 else '', like if i == 0 or got[i - 1][1] != p else '')).rstrip('|') for i, (_, p, m, e, like) in enumerate(got)]))
        words[word] = [x for big, L in out for x in (['=' + CASE.get(word, word.title())] if big else []) + L]
    # our own list: small words (although, despite), new words and the short forms of Indian business pages; it comes first
    for l in open(f'{HERE}/extra.txt', encoding='utf8'):
        l = l.rstrip('\n')
        if not l or l[0] == '#':
            continue
        word, *S = l.split('\t')
        only = word.startswith('!')      # ! = WordNet's own meanings would mislead (despite, unless)
        word = word.lstrip('!')
        key = word.lower()
        words[key] = ([f'={word}'] if word != key else []) + S + ([] if only else ([f'={key}'] if word != key and words.get(key) and words[key][0][0] != '=' else []) + words.get(key, []))
    for name, p in POS.items():
        for l in open(f'{SRC}/forms/{name}.exc'):
            form, *bases = l.split()
            form = form.replace('_', ' ')
            for b in bases[:1]:
                b = b.replace('_', ' ')
                if b != form and b in words and not any(x == f'>{b} {p}' for x in words.get(form, [])):
                    words.setdefault(form, []).insert(0, f'>{b} {p}')
    # only letters that take one byte in memory, so the browser needs half the space; words.js turns ¤ back into the rupee sign
    small = str.maketrans({'₹': '¤', '’': "'", '‘': "'", '“': '"', '”': '"', '—': '-', '–': '-', '…': '...'})
    words = {k: [x.translate(small) for x in v] for k, v in words.items() if k == k.strip()}
    save('en', {k: v for k, v in words.items() if all(ord(c) < 256 for c in k + ''.join(v))})


CASE = {}
for name in ('noun', 'adj', 'verb', 'adv'):
    for l in open(f'{SRC}/wordnet/dict/data.{name}', encoding='latin-1'):
        if l[0] != ' ':
            f = l.split(' ')
            for i in range(int(f[3], 16)):
                w = re.sub(r'\((?:a|p|ip)\)$', '', f[4 + 2 * i]).replace('_', ' ')
                if w != w.lower():
                    CASE.setdefault(w.lower(), w)


# ---------- Hindi, Tamil, Telugu, Bengali, Marathi, Urdu: Langle's packs ----------
def langle(code):
    low, big = {}, {}
    for f in sorted(glob.glob(f'{SRC}/langle/{code}/*.json')):
        if os.path.basename(f) in ('index.json', 'package.json'):
            continue
        (big if 'capital' in f else low).update(json.load(open(f, encoding='utf8')))
    out = collections.defaultdict(list)

    def add(w, S, capital):
        if len(w.split(' ')) > 5:
            return
        L = []
        for s in S[0][:7]:
            hint = plain(s[2]) if len(s) > 2 else ''
            if len(hint) > 60:
                hint = hint[:58].rsplit(' ', 1)[0].rstrip(',;') + '…'
            L.append('|'.join((s[0], plain(s[1]), hint)).rstrip('|'))
        out[w.lower()] += ([f'={w}'] if capital else []) + L
    for w, S in low.items():
        add(w, S, w != w.lower())
    for w, S in big.items():
        add(w, S, True)
    save(code, out)


# ---------- Malayalam: Olam ----------
def malayalam():
    KIND = {'n': 'noun', 'v': 'verb', 'a': 'adjective', 'adv': 'adverb', 'conj': 'conjunction', 'prep': 'preposition', 'pron': 'pronoun', 'interj': 'interjection', 'propn': 'proper noun', 'abbr': 'abbreviation', 'phrv': 'verb', 'auxv': 'verb'}
    pairs = {'ന്\u200d': 'ൻ', 'ര്\u200d': 'ർ', 'ല്\u200d': 'ൽ', 'ള്\u200d': 'ൾ', 'ണ്\u200d': 'ൺ', 'ക്\u200d': 'ൿ'}

    def tidy(t):
        for a, b in pairs.items():
            t = t.replace(a, b)
        return plain(t.replace('\u200c', '').replace('\u200d', '')).strip(' .,;')
    seen = collections.defaultdict(list)
    for i, a in enumerate(json.load(open(f'{SRC}/olam-enml.json', encoding='utf8'))):
        w, m = plain(str(a['english_word'])), tidy(str(a['malayalam_definition']))
        if w and m and len(w.split(' ')) < 6 and re.search('[\u0d00-\u0d7f]', m) and len(m) < 90:
            seen[w.lower()].append((KIND.get(a.get('part_of_speech'), ''), m))
    out = {}
    for w, S in seen.items():
        count, kinds = collections.Counter(m for _, m in S), collections.OrderedDict()
        for k, m in S:
            k = k or next((q for q, z in S if q and z == m), '')
            if m not in [x for L in kinds.values() for x in L]:
                kinds.setdefault(k, []).append(m)
        # said twice first, then single words, then the explanations
        out[w] = ['|'.join((k, ', '.join(sorted(L, key=lambda m: (-min(count[m], 2), len(m.split(' ')) > 2))[:5]))) for k, L in kinds.items()][:5]
    save('ml', out)


english()
for c in ('hi', 'ta', 'te', 'bn', 'mr', 'ur'):
    langle(c)
malayalam()
