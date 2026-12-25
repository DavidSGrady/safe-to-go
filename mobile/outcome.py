"""Lists a build's outcome on the GitHub run, where the API can read it when
artifact downloads are blocked: `gh api repos/{repo}/git/blobs/{sha}`.

    outcome.py <build log> <folder of files to keep>
"""
import base64, glob, json, os, re, subprocess, sys

log_path, folder = sys.argv[1:]


def note(title, lines):
    # GitHub cuts a note at 4 KB.
    part = []
    for line in lines + [None]:
        if line is None or sum(len(l) + 1 for l in part) + len(line) > 3500:
            text = '\n'.join(part).replace('%', '%25').replace('\r', '').replace('\n', '%0A')
            print(f'::notice title={title}::{text}')
            part = []
        if line is not None:
            part.append(line[:1000])


log = open(log_path, errors='replace').read().split('\n') if os.path.exists(log_path) else []
bad = [l for l in log if re.search(r'^e: |error:|ERROR|FAIL|went wrong|\*\*|Test Case .*(passed|failed)|Executed|^OK|BUILD|Error', l)]
note('Build', list(dict.fromkeys(bad))[:50] or log[-40:])

names = {}
manifest = os.path.join(folder, 'manifest.json')
if os.path.exists(manifest):
    for t in json.load(open(manifest)):
        for a in t['attachments']:
            names[a['exportedFileName']] = a['suggestedHumanReadableName']
out = []
for f in sorted(glob.glob(os.path.join(folder, '*'))):
    name = os.path.basename(f)
    if name == 'manifest.json' or not os.path.isfile(f):
        continue
    body = json.dumps({'encoding': 'base64', 'content': base64.b64encode(open(f, 'rb').read()).decode()})
    r = subprocess.run(['gh', 'api', f"repos/{os.environ['GITHUB_REPOSITORY']}/git/blobs", '--input', '-', '--jq', '.sha'], input=body, capture_output=True, text=True)
    out.append(f'{r.stdout.strip() or r.stderr.strip()[:200]} {names.get(name, name)}')
note('Pictures', out or ['none'])
