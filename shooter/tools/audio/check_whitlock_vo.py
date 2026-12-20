"""Lists every chapter 3 ("The Whitlock") voice file the game will ask for that is missing: Thomas's wl*/whit*/
outroWhitlock lines (and any THOMAS_VO('...') / thought('...') key chapter3.ts names), the crew's CREW_TALK lines
(who 0 = guard voice 4, who 1 = guard voice 5), the barks of the Eye's men on the roofs and in her rooms, and the police
(POLICE_SAYS values, WALKED_BACK.text, OFFICER_LINES). Paths are recomputed from the TS sources.

    C:\\Users\\leo-msi-a16\\ai_audio\\venv_voice\\Scripts\\python.exe -I tools/audio/check_whitlock_vo.py
"""
import os, re

HERE = os.path.dirname(os.path.abspath(__file__))
SHOOTER = os.path.abspath(os.path.join(HERE, "..", ".."))
STORY = os.path.join(SHOOTER, "src", "app", "features", "game", "engine", "story")
PUB = os.path.join(SHOOTER, "public")
STR = r"(\"(?:[^\"\\]|\\.)*\"|'(?:[^'\\]|\\.)*')"


def unquote(lit):
    return re.sub(r"\\(.)", r"\1", lit[1:-1])


def slug(text):
    """voiceSlug in sound-bank.ts."""
    return re.sub(r"[^a-z0-9]+", "_", text.lower().replace("'", "").replace("\u2019", "")).strip("_")


def block(src, start):
    s = src[src.index(start):]
    i = re.search(r"\s=\s*([\[{])", s).start(1)  # the value, past any type annotation
    depth, open_ch = 0, s[i]
    close_ch = "}" if open_ch == "{" else "]"
    for j in range(i, len(s)):
        depth += s[j] == open_ch
        depth -= s[j] == close_ch
        if depth == 0:
            return s[i: j + 1]


def main():
    th = open(os.path.join(STORY, "thomas-lines.ts"), encoding="utf-8").read()
    ch = open(os.path.join(STORY, "chapter3.ts"), encoding="utf-8").read()
    want = {}  # path -> what
    keys = {m.group(1) for m in re.finditer(r"(\w+):\s*(?:\n\s*)?" + STR, th)}
    tk = {k for k in keys if k.startswith(("wl", "whit")) or k == "outroWhitlock"}
    tk |= {unquote(m.group(1)) for m in re.finditer(r"(?:THOMAS_VO|thought)\(\s*" + STR, ch)}
    for k in sorted(tk):
        want[f"audio/vo/thomas/{k}.ogg"] = f"Thomas {k}"
    crew = block(ch, "const CREW_TALK")
    for m in re.finditer(r"who:\s*([01]),\s*text:\s*" + STR, crew):
        v = 4 + int(m.group(1))
        t = unquote(m.group(2))
        want[f"audio/vo/vo_guard{v}_{slug(t)}.ogg"] = f"crew guard{v}: {t}"
    police = block(ch, "const POLICE_SAYS")
    for m in re.finditer(STR + r"\s*:\s*" + STR, police):
        t = unquote(m.group(2))
        want[f"audio/vo/police/{slug(t)}.ogg"] = f"police: {t}"
        # The Eye's men in this chapter say the keys in their own voice.
        for v in sorted({int(x) for x in re.findall(r"man\([^;]*?voice:\s*(\d)", ch)}):
            k = unquote(m.group(1))
            want[f"audio/vo/vo_guard{v}_{slug(k)}.ogg"] = f"guard{v} bark: {k}"
    wb = block(ch, "const WALKED_BACK")
    t = unquote(re.search(r"text:\s*" + STR, wb).group(1))
    want[f"audio/vo/police/{slug(t)}.ogg"] = f"police: {t}"
    for m in re.finditer(r"\w+:\s*" + STR, block(ch, "const OFFICER_LINES")):
        t = unquote(m.group(1))
        want[f"audio/vo/police/{slug(t)}.ogg"] = f"police: {t}"
    missing = [(p, w) for p, w in want.items() if not os.path.exists(os.path.join(PUB, p))]
    print(f"{len(want)} files wanted, {len(missing)} missing")
    for p, w in missing:
        print(f"  MISSING public/{p}  ({w})")


if __name__ == "__main__":
    main()
