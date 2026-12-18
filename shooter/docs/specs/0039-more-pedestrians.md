# 0039 More people on Delancey

The user, 2026-12-18: 10 more street pedestrians so the walkers repeat less.

> Number clash: `0038-apartment-dressing.md` already exists. Renumber this file if the series must stay unique.

Same pipeline as spec 0020: ChatGPT sheet -> `tools/blender/images/pedestrians/<name>_sheet.png` -> `crop_sheet.py` ->
Hunyuan3D-2mv shape -> 2.1 paint -> `thug_painted.py` -> `pedestrian_rigged.py`. Add each row to `PEDESTRIANS` in
`build-pedestrians.mjs` (and `build-mixamo.mjs` / `map/pedestrians.ts` as for the first cast).

## The cast

Names avoid the existing cast (commuter, secretary, gent, cabbie, singer, vagrant, clerk, bellhop, operator, lady, maid,
thomas) and the thugs (bruiser, dockrat, torpedo, undertaker). No police, no dock workers (they read as the Eye's
dockside men), no uniforms that look like enemies.

| Name | Look | Height (m) | Roles | Coat | On the street |
|---|---|---|---|---|---|
| newsboy | skinny boy of about 14, ochre-mustard wool jacket, grey flat-top newsboy cap (8-panel, button), brown knickers, long grey socks, scuffed boots | 1.55 | walker | false | walks quickly, hawking the late edition; satchel added in Blender later if wanted |
| nurse | woman, 30s, navy wool cape to the knee over a white uniform dress, white starched cap on pinned hair, white stockings, white shoes | 1.66 | umbrella | true | heading to the night shift; the white legs and cap read under the navy |
| sailor | lean young man, navy-blue double-breasted peacoat to the hip, white round sailor cap, dark bell-bottoms, black shoes | 1.78 | walker | false | on leave, no umbrella (sailors didn't carry them); walks with a swagger |
| matron | stout woman, 60s, maroon-burgundy wool coat to mid-calf with a black velvet collar, small black pillbox hat with a short veil, grey hair, sturdy black shoes | 1.60 | umbrella | true | slow walker; a short, wide silhouette unlike anyone else |
| welder | woman, 20s, sturdy, faded denim-blue coveralls, short brown canvas work jacket, red-and-white polka-dot headscarf knotted on top, brown work boots | 1.70 | walker | false | going to the factory shift; the red knot is the brightest spot on the street |
| courier | lean young man, 20s, long rain-yellow oilskin slicker to below the knee, matching yellow sou'wester hat, dark trousers, black rubber boots | 1.74 | walker | true | the slicker is his umbrella; the yellow reads in the fog at range |
| waitress | slim woman, 20s, dusty-rose uniform dress to below the knee with a white collar, short open cream cardigan, hair in a snood, no hat, white ankle socks over stockings, brown saddle shoes | 1.64 | umbrella | true | going to the diner; bareheaded, so her umbrella carries the shape |
| dandy | tall, lanky young man, long teal-blue zoot suit with knee-length drape jacket and wide padded shoulders, high-waisted pegged trousers, wide-brim cream pork-pie hat, two-tone shoes | 1.86 | smoker, walker | true | smokes outside the jazz club's front, or strolls; the tallest and widest-shouldered outline |
| pensioner | thin, slightly stooped old man, 70s, slate-blue-grey belted mackintosh to the knee, black bowler hat, white moustache, round spectacles, grey trousers, black shoes | 1.65 | umbrella | true | slow walker; the only bowler on the street |
| cook | heavy, broad man, 40s, white double-breasted cook's jacket, black-and-white houndstooth trousers, white folded paper cap, black work shoes | 1.78 | smoker | false | on a smoke break by the diner's kitchen side, a few metres east of the vagrant's doorway (not in it) |

Mix: 6 men (one boy, one old), 4 women (one old, one stout); 5 umbrella, 6 walker, 2 smoker models.

## The sheet format (read from the existing sheets)

All existing sheets (`commuter`, `secretary`, `cabbie`, `maid`) share one format, and `crop_sheet.py` depends on it:

- Landscape, about **2:1** (1430x715 to 1774x887).
- **Three full-length figures** of the same person, left to right: **front**, **side profile facing right** (we see
  their left side), **back**. Same scale, feet on one level near the bottom, hat near the top, wide even gaps between
  them. `crop_sheet.py` finds the figures as tall runs of foreground columns, so the gaps must be clean and fingertips
  must not reach the next figure.
- **T-pose**: arms straight out sideways at shoulder height, palms down, fingers together; feet a little apart. In the
  side view the near arm points straight at the viewer (foreshortened). Note: the sheets are **T-pose, not arms-down**;
  the rig makes the arms-down rest pose. Keep T-pose to match.
- **Plain flat mid-grey backdrop** (about #9c9c9c), seamless, at most a very faint gradient; **no floor line, no cast
  shadow, no props, no text**.
- **Photoreal**, like a high-end 3D character scan: soft even diffuse studio light from the front, no rim light, no
  strong shadows. Fabrics show real texture and a light rain-damp sheen (a few droplets on coats and hats).
- Neutral face, eyes forward, hands empty.

## Prompts

Paste the shared block, then the character's line. Generate at a 2:1 (or 3:2) landscape size.

**Shared block** (start every prompt with it):

> Photorealistic character turnaround sheet for a 3D model, landscape 2:1. Three full-length views of the same person
> side by side, left to right: front view, side profile facing right, back view. All three at the same scale, standing
> on the same level, head to toe fully in frame, with wide empty gaps between the figures so their hands do not come
> near each other. T-pose: both arms held straight out sideways at shoulder height, palms facing down, fingers together,
> feet slightly apart; in the side view the near arm points straight toward the viewer. Hands empty. Neutral expression,
> looking straight ahead. Plain flat mid-grey seamless studio background, no floor line, no shadows on the ground, no
> props, no text, no labels, no logos. Soft, even, diffuse studio lighting from the front. Ultra-detailed realistic
> fabric, slightly damp from rain with a few droplets. 1940s American city at night, period-accurate clothing. Fictional
> person, not resembling any real or famous person.

**Per character** (append):

- **newsboy:** "A skinny boy of about 14 with a freckled face. Ochre-mustard wool jacket buttoned up, an eight-panel grey
  tweed newsboy cap with a button on top, brown corduroy knickers buttoned below the knee, long grey wool socks, scuffed
  brown lace-up boots."
- **nurse:** "A woman in her 30s with dark hair pinned up. A navy-blue wool cape fastened at the throat, hanging to the
  knee, with a red lining just visible at the edge; under it a white long-sleeved nurse's uniform dress to mid-calf; a
  small white starched nurse's cap on her head; white stockings and white low-heeled lace-up shoes. No insignia, no
  cross symbol." (The cape will hang over the arms in T-pose; that is fine.)
- **sailor:** "A lean young man in his early 20s, clean-shaven, short hair. Navy-blue double-breasted wool peacoat ending
  at the hip, wide collar turned up, black buttons; a white round canvas sailor cap worn tilted back; dark navy
  bell-bottom trousers; polished black shoes. No badges, no patches, no text."
- **matron:** "A stout woman in her 60s, grey hair in a neat bun, a round kind face. A maroon-burgundy wool coat to
  mid-calf with a black velvet collar and large covered buttons; a small black pillbox hat with a short black net veil;
  black gloves; thick tan stockings; sturdy black low-heeled shoes."
- **welder:** "A sturdy woman in her 20s. Faded denim-blue work coveralls with rolled cuffs, a short open brown canvas work
  jacket over them, a red headscarf with white polka dots tied with the knot on top of her head, a few curls showing at
  the front; brown leather work boots. No badges, no text."
- **courier:** "A lean young man in his 20s. A long bright rain-yellow oilskin slicker coat to below the knee, buttoned,
  shiny with rain; a matching yellow oilskin sou'wester hat with a wide back brim; dark grey trousers; black rubber
  boots."
- **waitress:** "A slim woman in her 20s, auburn hair gathered in a dark net snood, no hat. A dusty-rose short-sleeved
  waitress uniform dress to below the knee with a white collar and white cuffs, a short open cream knit cardigan over it;
  nude stockings with white ankle socks; brown-and-white saddle shoes. No name tag, no text."
- **dandy:** "A tall, lanky young man in his 20s with a thin moustache. A teal-blue zoot suit: a long drape jacket reaching
  the knee with very wide padded shoulders, high-waisted trousers wide at the knee and narrow at the ankle; a cream
  shirt and a wide patterned tie; a wide-brim cream pork-pie hat; black-and-white two-tone shoes. No watch chain."
- **pensioner:** "A thin, slightly stooped old man in his 70s with a white moustache and round wire spectacles. A
  slate-blue-grey belted mackintosh raincoat to the knee; a black bowler hat; a white shirt and dark tie; grey wool
  trousers; black shoes."
- **cook:** "A heavy, broad-bellied man in his 40s with a dark stubble and rolled sleeves showing thick forearms. A white
  double-breasted cook's jacket, a little stained; black-and-white houndstooth cook's trousers; a white folded paper cook's
  cap; black work shoes. No apron tied over the jacket, no text."

After generating, check: three figures with clean grey gaps, no ground line or shadow, nothing in the hands, no text.

## Keeping them distinct

Each has one key colour no one else owns, and one head shape:

| Name | Key colour | Head silhouette |
|---|---|---|
| newsboy | ochre-mustard | puffy 8-panel cap (rounder than the cabbie's flat cap) |
| nurse | navy cape + white legs | small white starched cap |
| sailor | navy + white | white round sailor cap |
| matron | maroon-burgundy | tiny pillbox with veil |
| welder | denim blue + red polka dot | headscarf knot on top |
| courier | rain yellow | sou'wester, long back brim |
| waitress | dusty rose | bare head, snood |
| dandy | teal | wide-brim pork-pie, very wide shoulders |
| pensioner | slate blue-grey | bowler (the only round crown) |
| cook | white + houndstooth | paper cook's cap |

- Against the first cast: no tan, bottle green, herringbone brown or brown leather (commuter, secretary, gent, cabbie);
  no bellhop red uniform; no fedora or homburg (commuter, gent, Thomas, the thugs own those).
- Night readability (spec 0034): the light ones (nurse's whites, cook, courier's yellow, dandy's cream hat) catch the
  street lamps; the dark ones (sailor, matron) carry a light accent (white cap, pale face under a small hat).
- Umbrella colours stay per instance (spec 0020); avoid giving the waitress or nurse oxblood next to their own colours if
  the code picks per model.
- Outline variety at 30 m: short (newsboy, matron, pensioner), wide (cook, dandy's shoulders), long hems (courier,
  dandy, matron, nurse), legs in trousers versus skirts.
