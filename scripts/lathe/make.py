"""A person from drawings to a file for the game, in one line.

    python3 make.py FOLDER [OUT.glb] [model=BUILT.glb] [repo=BLOODLATHE] [without=above,face] [from=STEP]

FOLDER is the figure's: brief.json, source/body.png, source/head.png, source/top.png. With repo= it has Bloodlathe build it first (`better NAME`),
with model= it starts from a model already built. Everything in between lands in FOLDER/steps, numbered, so that one can look at each step.

It stops at the first mistake and says how to go on. No step is left out quietly: what is not done stands in the list with its reason, and the
list is FOLDER/steps/steps.txt. from=STEP goes on from there with the files of last time. A file `make.json` in FOLDER says what is special:
{"sleeve": 0.215, "arms": "ready" or "drawn", "moves": "Idle_Loop,Idle_Talking_Loop,Walk_Loop", "size": [2048, 1024], "hands": false, "hair": false}
Optional people-only steps (`hands`, `hair`) are OFF unless `make.json` enables them (`"hands": true`; `"hair": true` or `{"mode": "short", "cards": 380, "outlineOnly": true, "beard": false, "swing": 0}`)."""
import json, os, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__)); ENGINE = os.path.dirname(os.path.dirname(HERE))

class Stop(Exception): pass

def moves_of(path):
    import struct
    b = open(path, 'rb').read(); n = struct.unpack('<I', b[12:16])[0]; return [a['name'] for a in json.loads(b[20:20 + n]).get('animations', [])]

def main(folder, *words):
    folder = os.path.abspath(folder); said = dict(w.split('=', 1) for w in words if '=' in w); plain = [w for w in words if '=' not in w]; name = os.path.basename(folder.rstrip('/')); unknown = set(said) - {'model', 'repo', 'without', 'from'}
    if unknown: raise Stop(f'I do not know {", ".join(sorted(unknown))}=')
    special = json.load(open(os.path.join(folder, 'make.json'))) if os.path.exists(os.path.join(folder, 'make.json')) else {}; without = set(filter(None, said.get('without', '').split(','))); steps = os.path.join(folder, 'steps'); os.makedirs(steps, exist_ok=True)
    out = os.path.abspath(plain[0]) if plain else os.path.join(steps, name + '.glb'); src = lambda n: os.path.join(folder, 'source', n + '.png'); color, relief = special.get('size', [2048, 1024]); moves = special.get('moves', 'Idle_Loop,Idle_Talking_Loop,Walk_Loop')
    at = lambda n: os.path.join(steps, n + '.glb'); py = lambda *a: [sys.executable, os.path.join(HERE, a[0]), *map(str, a[1:])]; list_ = []; begun = time.time()
    hands_on = bool(special.get('hands', False))
    hair_cfg = special.get('hair', False)
    hair_on = bool(hair_cfg)
    hair_args = []
    if isinstance(hair_cfg, dict):
        if 'mode' in hair_cfg: hair_args.append(f'--mode={hair_cfg["mode"]}')
        if 'cards' in hair_cfg: hair_args.append(f'--cards={hair_cfg["cards"]}')
        if 'swing' in hair_cfg: hair_args.append(f'--swing={hair_cfg["swing"]}')
        if hair_cfg.get('beard'): hair_args.append('--beard')
        if hair_cfg.get('outlineOnly'): hair_args.append('--outline-only')
    # name, what comes in, what goes out, the command, why it may be left out
    plan = [
        ('drawings', None, None, lambda i, o: py('drawings.py', folder), None),
        ('build', None, '0-built', None, None),
        ('match', '0-built', '1-match', lambda i, o: py('match.py', i, src('head'), o), None if os.path.exists(src('head')) else 'there is no source/head.png. Have it drawn, or say without=match'),
        ('top', '1-match', '2-top', lambda i, o: py('top.py', i, o, color, special.get('sleeve', 0.215), *(['shoulders'] if 'above' not in without else [])), None),
        ('above', '2-top', '3-above', lambda i, o: py('above.py', i, src('top'), o, color), None if os.path.exists(src('top')) else 'there is no source/top.png. Have it drawn, or say without=above'),
        ('wrist', '3-above', '4-wrist', lambda i, o: py('wrist.py', o), 'drawn arms' if special.get('arms') == 'drawn' else None),
        ('hands', '4-wrist', '4b-hands', lambda i, o: py('hand_tone.py', i, o), None if hands_on else 'off (enable "hands": true in make.json)'),
        ('check', '4b-hands', None, lambda i, o: py('check.py', i, folder, os.path.join(steps, 'check.jpg')), None),
        ('face', '4b-hands', '5-face', lambda i, o: py('face.py', i, o, os.path.join(steps, 'face.png')), None),
        ('hair', '5-face', '5b-hair', lambda i, o: py('hair.py', i, o, *hair_args), None if hair_on else 'off (enable "hair": true in make.json)'),
        ('ours', '5b-hair', '6-ours', lambda i, o: py('ours.py', i, o, 'keep=' + moves), None),
        ('moves', '6-ours', '7-moves', lambda i, o: ['npx', 'vite-node', os.path.join(HERE, 'moves.ts'), i, o], None),
        ('pack', '7-moves', '8-game', lambda i, o: py('pack.py', i, o, color, relief, ','.join(moves_of(i))), None),
        ('soles', '8-game', None, lambda i, o: py('soles.py', i, 'Idle,Walk,Run'), None)]
    known = [p[0] for p in plan]; odd = (without | {said.get('from', 'drawings')}) - set(known)
    if odd: raise Stop(f'There is no step {", ".join(sorted(odd))}. The steps: {", ".join(known)}')
    if {'build', 'ours', 'moves', 'pack'} & without: raise Stop('build, ours, moves and pack cannot be left out: the game could not use the file')
    def note(state, step, text=''): line = f'{state:8}{step:10}{text}'; list_.append(line); print(line, flush=True); open(os.path.join(steps, 'steps.txt'), 'w').write('\n'.join(list_) + '\n')
    first = known.index(said.get('from', 'drawings'))
    for n, (step, i, o, command, leave) in enumerate(plan):
        i, o = i and at(i), o and at(o)
        if n < first:
            if o and not os.path.exists(o): raise Stop(f'from={said["from"]} needs {o}, which is not there. Begin earlier')
            note('before', step, 'from last time'); continue
        if step == 'build':
            if 'model' in said: shutil.copyfile(said['model'], o); note('done', step, 'taken from ' + said['model']); continue
            if 'repo' not in said: raise Stop('Say model=BUILT.glb, or repo= with the folder of Bloodlathe')
            command = lambda i, o: [os.path.join(said['repo'], 'bloodlathe'), 'better', name]
            arms = json.load(open(os.path.join(said['repo'], 'studio', 'creatures', name, 'brief.json'))).get('arms', '')
            if ' skin' in arms and not os.path.exists(os.path.join(said['repo'], 'studio', 'creatures', name, 'source', 'hand.png')): raise Stop(f'brief.json says "arms": "{arms}". The word skin needs a drawing source/hand.png, and there is none. Take the word out: the hands then get the tone of the face')
        if step in without or (leave and step in ('wrist', 'hands', 'hair')):
            if o: shutil.copyfile(i, o)
            note('NOT DONE', step, leave or 'you said without=' + step); continue
        if leave: raise Stop(f'{step}: {leave}')
        if step == 'wrist': shutil.copyfile(i, o)
        t = time.time(); r = subprocess.run(command(i, o), cwd=ENGINE if step == 'moves' else HERE if step != 'build' else said['repo'], capture_output=True, text=True); text = (r.stdout + r.stderr).strip(); open(os.path.join(steps, step + '.txt'), 'w').write(text + '\n')
        if step == 'build' and r.returncode == 0:
            made = next((m for m in (os.path.join(said['repo'], 'out', kind, name, name + '.glb') for kind in ('figure', 'beast', 'prop')) if os.path.exists(m) and os.path.getmtime(m) > t), '')
            if not os.path.exists(made): raise Stop(f'The build ended well, but there is no new {name}.glb in out/figure, out/beast or out/prop. Say model= with the right file')
            shutil.copyfile(made, o)
        if r.returncode: note('WRONG', step, f'{time.time() - t:.0f} s'); raise Stop('\n'.join(text.splitlines()[-16:]) + f'\n\nMend it, then go on with from={step}. All it said: {os.path.join(steps, step + ".txt")}')
        if o and not os.path.exists(o): raise Stop(f'{step} ended well but wrote no {o}')
        note('done', step, f'{time.time() - t:.0f} s')
    last = at('8-game')
    if out != last: shutil.copyfile(last, out)
    left = [x for x in list_ if x.startswith('NOT')]; print(f'{out}: {os.path.getsize(out) / 1e6:.2f} MB after {(time.time() - begun) / 60:.1f} minutes.' + (f' {len(left)} steps not done, see above.' if left else '') + f' Now look yourself: {os.path.join(steps, "check.jpg")}')

if __name__ == '__main__':
    if len(sys.argv) < 2: sys.exit(__doc__)
    try: main(*sys.argv[1:])
    except Stop as e: sys.exit(str(e))
