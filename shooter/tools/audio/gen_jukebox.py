"""The Last Call's five jukebox songs (spec 0025), made on this machine with ACE-Step 1.5 (MIT; its output may be used
commercially), the model the main menu's theme came from, at the menu's settings: the 50-step SFT model, shift 3,
guidance 7, instrumental, no language model. The songs are STORYLINE's, described as in VESPER's gen_music.py: old
1930s records, worn and warm, from a jukebox in a bar.

Two takes of each go to tools/audio/takes/jukebox/<song>_<n>.ogg (not shipped: for listening); take 1 (or the one
picked with --use song=n,song=n) goes in as public/audio/music/juke_<song>.ogg.

    C:\\Users\\leo-msi-a16\\ai_audio\\venv_music\\Scripts\\python.exe tools/audio/gen_jukebox.py [--only song,song] [--n 2]
    ...python.exe tools/audio/gen_jukebox.py --use neon_and_rain=2      (only copies a take in, no generating)

One song per process: in one long run ACE-Step gives every song from the third on the same audio.
"""
import os, sys, argparse, shutil, subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
SHOOTER = os.path.abspath(os.path.join(HERE, "..", ".."))
VESPER = os.environ.get("VESPER_ROOT", os.path.abspath(os.path.join(SHOOTER, "..", "..", "game 2")))
sys.path.insert(0, os.path.join(VESPER, "tools", "aiaudio"))
import common  # noqa: E402  (VESPER's: AI paths, dewhistle, write_ogg)

ACE = os.path.join(common.AI, "acestep")
TAKES = os.path.join(HERE, "takes", "jukebox")
OUT = os.path.join(SHOOTER, "public", "audio", "music")
OLD = "1930s jazz record played on a bar jukebox, vintage mono recording, warm, slightly worn, instrumental, no vocals"
# name: (caption, bpm, key, seconds). The names are the song ids in chapter1.ts (JUKEBOX).
SONGS = {
    "eleven_forty_seven": (f"A slow minor-key late-night jazz ballad, vibraphone melody, soft piano chords, upright bass, brushed drums. {OLD}", 66, "D minor", 80),
    "delancey_shuffle": (f"A shuffling twelve-bar blues, electric guitar melody over a Hammond organ, walking upright bass, shuffle drums. {OLD}", 118, "G major", 75),
    "last_train": (f"A lonely tremolo electric guitar melody over a chugging train-rhythm drum beat and upright bass, melancholy. {OLD}", 100, "E minor", 75),
    "neon_and_rain": (f"A slow romantic dance in 12/8 triplets, organ melody over gentle piano, upright bass, soft drums. {OLD}", 60, "F major", 80),
    "before_the_tone": (f"A quick jazz piano trio number, swinging piano melody out front, fast walking upright bass, ride cymbal. {OLD}", 152, "B-flat major", 70),
    # Not the jukebox's: the pianist in the Riverside's lobby (2026-12-22), in as hotel_piano.ogg.
    "hotel_piano": ("Solo grand piano, very soft and slow late-night hotel lobby playing, tender 1940s ballad, sparse left-hand "
                    "chords, gentle melody, pianissimo, felt-soft touch, warm room, no other instruments, no drums, no bass, "
                    "instrumental, no vocals", 58, "E-flat major", 110),
}


def out_name(song):
    return "hotel_piano.ogg" if song == "hotel_piano" else f"juke_{song}.ogg"


def use(song, n):
    src = os.path.join(TAKES, f"{song}_{n}.ogg")
    if not os.path.exists(src):
        print(f"{song}: no take {n}", flush=True)
        return
    os.makedirs(OUT, exist_ok=True)
    shutil.copyfile(src, os.path.join(OUT, out_name(song)))
    print(f"{song}: take {n} in", flush=True)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--only", default="")
    ap.add_argument("--n", type=int, default=2)
    ap.add_argument("--use", default="", help="song=n,song=n: copy those takes in, nothing else")
    a = ap.parse_args()
    if a.use:
        for pair in a.use.split(","):
            song, n = pair.split("=")
            use(song, int(n))
        return
    os.makedirs(TAKES, exist_ok=True)
    if not a.only:
        for name in SONGS:
            if not os.path.exists(os.path.join(TAKES, f"{name}_1.ogg")):
                subprocess.run([sys.executable, __file__, "--only", name, "--n", str(a.n)], check=False)
            if not os.path.exists(os.path.join(OUT, out_name(name))):
                use(name, 1)
        return
    # Offline: ACE-Step would otherwise look for its deleted turbo model and download the whole package again.
    os.environ["HF_HUB_OFFLINE"] = "1"
    sys.path.insert(0, ACE)
    os.chdir(ACE)
    from acestep.handler import AceStepHandler
    from acestep.inference import GenerationParams, GenerationConfig, generate_music
    import soundfile as sf

    dit = AceStepHandler()
    msg, ok = dit.initialize_service(project_root=ACE, config_path="acestep-v15-sft", device="cuda")
    print("init:", ok, str(msg)[:200], flush=True)
    if not ok:
        return
    tmp = os.path.join(common.AI, "music_tmp")
    for name in a.only.split(","):
        caption, bpm, key, dur = SONGS[name]
        shutil.rmtree(tmp, ignore_errors=True)
        os.makedirs(tmp)
        p = GenerationParams(caption=caption, instrumental=True, lyrics="[Instrumental]", bpm=bpm, keyscale=key,
                             timesignature="4", duration=dur, thinking=False, inference_steps=50, shift=3.0,
                             guidance_scale=7.0, fade_in_duration=0.3, fade_out_duration=3.0)
        c = GenerationConfig(batch_size=a.n, audio_format="flac", use_random_seed=False, seeds=[11 + i for i in range(a.n)])
        r = generate_music(dit, None, p, c, save_dir=tmp)
        if not r.success:
            print(name, "failed:", r.error, flush=True)
            continue
        for i, au in enumerate(r.audios):
            x, sr = sf.read(au["path"], dtype="float32")
            common.write_ogg(os.path.join(TAKES, f"{name}_{i + 1}.ogg"), common.dewhistle(x, sr), sr, quality=0.6)
        print(name, "->", len(r.audios), "takes", flush=True)


if __name__ == "__main__":
    main()
