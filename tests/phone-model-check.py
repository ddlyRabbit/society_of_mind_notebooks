"""The real Gemma 4 E4B file that phones download, asked what the app asks it.

Runs on a Linux computer with Google's own runtime, the same version and the same
limits as in the phone apps. It shows the answers are right; it says nothing about
speed or memory on a phone.  usage: phone-model-check.py model.litertlm cases.json
"""
import base64, hashlib, io, json, os, re, resource, sys, time
import litert_lm as lm
from PIL import Image, ImageDraw
from litert_lm._ffi import LiteRtLmConstraintProviderType
PROVIDER = LiteRtLmConstraintProviderType.LL_GUIDANCE
KIND = {'system': 'You sort pictures from a notebook page.', 'user': 'Is this handwriting, meaning letters that spell words, or a drawing? Answer WORDS or DRAWING.', 'regex': 'WORDS|DRAWING'}
model, cases = sys.argv[1], json.load(open(sys.argv[2]))
digest = hashlib.sha256()
with open(model, 'rb') as f:
    for block in iter(lambda: f.read(1 << 22), b''): digest.update(block)
print('file', digest.hexdigest(), os.path.getsize(model))
if 'E4B' in model: assert digest.hexdigest() == '0b2a8980ce155fd97673d8e820b4d29d9c7d99b8fa6806f425d969b145bd52e0', digest.hexdigest()

def picture(ink):
    # Drawn at twice the size and made smaller, for the soft edges a canvas has.
    im = Image.new('RGB', (ink['width'] * 2, ink['height'] * 2), 'white'); d = ImageDraw.Draw(im)
    for s in ink['strokes']:
        w = max(1, s['width'] * 2); pts = [(x * 2, y * 2) for x, y in s['points']]
        if len(pts) > 1: d.line(pts, fill=(17, 17, 17), width=round(w), joint='curve')
        for x, y in (pts[0], pts[-1]): d.ellipse([x - w / 2, y - w / 2, x + w / 2, y + w / 2], fill=(17, 17, 17))
    out = io.BytesIO(); im.resize((ink['width'], ink['height']), Image.LANCZOS).save(out, 'PNG'); return base64.b64encode(out.getvalue()).decode()

def distance(a, b):
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        last, row[0] = row[0], i
        for j, y in enumerate(b, 1): last, row[j] = row[j], min(row[j] + 1, row[j - 1] + 1, last + (x != y))
    return row[-1]

plain = lambda t: re.sub(r'[^\w ]', '', t.lower()).strip()
start = time.time()
os.makedirs('/tmp/gemma-cache', exist_ok=True)
engine = lm.Engine(model, backend=lm.Backend.CPU(), vision_backend=lm.Backend.CPU(), max_num_tokens=8192, max_num_images=1, cache_dir='/tmp/gemma-cache') if hasattr(lm.Backend, 'CPU') else lm.Engine(model, backend=lm.CPU(), vision_backend=lm.CPU(), max_num_tokens=8192, max_num_images=1, cache_dir='/tmp/gemma-cache')
print(f'opened in {time.time() - start:.0f} s')
failed, letters, wrong = [], 0, 0
quiet = lm.ThinkingConfig(enable_thinking=False)
def ask(system, parts, regex):
    with engine.create_conversation(messages=[{'role': 'system', 'content': system}], sampler_config=lm.SamplerConfig(top_k=1, top_p=1.0, temperature=0.0, seed=1),
                                    thinking_config=quiet, max_output_tokens=1024, automatic_tool_calling=False,
                                    constrained_decoding_config=lm.ConstrainedDecodingConfig(provider=PROVIDER)) as chat:
        reply = chat.send_message({'role': 'user', 'content': parts}, max_output_tokens=1024, thinking_config=quiet, response_format=lm.ResponseFormat.regex(regex))
    content = reply['content'] if isinstance(reply, dict) else reply.content if hasattr(reply, 'content') else str(reply)
    return content if isinstance(content, str) else ''.join(p.get('text', '') if isinstance(p, dict) else getattr(p, 'text', '') for p in content)
with engine:
    for case in cases:
        parts = ([{'type': 'image', 'blob': picture(case['ink'])}] if 'ink' in case else []) + [{'type': 'text', 'text': case['user']}]
        t = time.time()
        # The app asks the smaller file whether it sees words before it asks it to read them.
        drawing = 'ink' in case and 'E2B' in model and ask(KIND['system'], parts[:1] + [{'type': 'text', 'text': KIND['user']}], KIND['regex']).strip() == 'DRAWING'
        text = 'NONE' if drawing else ask(case['system'], parts, case['regex'])
        want, problems = case['expect'], []
        if 'text' in want:
            n = distance(plain(text), plain(want['text']))
            if want['text'] == 'NONE': problems += [] if plain(text) == 'none' else ['a drawing was read as words']
            else: letters += len(plain(want['text'])); wrong += n
        problems += [f'missing {w}' for w in want.get('all', []) if not re.search(w, text, re.I)]
        problems += [f'should not say {w}' for w in want.get('none', []) if w.lower() in text.lower()]
        print(f"\n== {case['name']} · {time.time() - t:.1f} s {'· PROBLEM ' + '; '.join(problems) if problems else ''}\n{text.strip()}", flush=True)
        failed += [f"{case['name']}: {p}" for p in problems]
rate = wrong / max(1, letters)
print(f'\nhandwriting: {wrong} of {letters} letters wrong ({rate:.1%}); most memory {resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e6:.1f} GB')
if rate > .1: failed.append('too many letters misread')
print('\nPASS' if not failed else '\nPROBLEMS\n' + '\n'.join(failed)); sys.exit(bool(failed))
