# 0047 — Morelli & Sons, the shop itself

2026-12-19. The gunsmith was a door and a price list (spec 0023); now it is a room. Designed with the studio agents
(level-designer, art-director, writer) and built by the technical-artist, from the concept
`tools/blender/images/gunsmith_interior_shop.png`.

- **Room** `gunsmith` (`map/rooms/gunsmith.ts`): 7 x 10 m, 3.4 m high. Walnut glass cases down both sides, a glass
  counter across at z 1.6 (he can't go behind it), Morelli behind it, the rifle wall and a paper target at the back, a
  workbench nook, a locked cabinet, a pressed-tin ceiling, two ribbed pendants.
  74 draw calls, about 10k triangles, 3 real lights.
- **Peaceful**, like the Last Call: no gun, no fists (`shopNoGun`).
- **In and out**: the street door at (-65, -10.4) takes him in; BACK TO THE STREET at the door inside.
- **The counter** opens the price list (`ShopPanel`, unchanged). The story's first visit still hands over Hart's
  silenced .32; until then the parcel tagged "J. HART · PAID" sits on the counter (`Gunsmith.setParcel`).
- **To look at**: the order book (a card), the rifle wall, the target, the workbench, the locked cabinet, the photograph
  of Morelli and his two boys (Thomas the first time; Morelli answers the second).
- **Morelli** is the `gent` figure, standing, with a nod now and then. Four new voiced lines (`MORELLI.walkIn`, `linger`
  after 45 s without going to the counter, `sons`, `goHome` the first time he leaves). What became of the sons is left
  open on purpose.

## The same day, later

- **Talk to Morelli** at the counter: "Show me what you have in" (the price list) or "I want to try my guns on your
  range".
- **The range** (`map/rooms/range.ts`, room `range`): a brick cellar lane, 5 x 20 m. Paper targets at 7, 12 and 16 m
  (bullet holes stay, the HUD names the ring), five cans on a plank at 9 m, a gong at 14 m. He can't walk downrange.
  The rounds are on the house: his guns' magazines and spare rounds are given back as they were when he leaves
  (`GameEngine.rangeKit`). The door takes him back up to the counter.
- **Pickups** (`gain` event): everything that goes into his pockets (loot, shop goods, cash found) shows a slip with its
  picture on the right of the HUD for 3.6 s, with the pickup or coins sound.

## Bodies and legs (same day)

- **Ragdolls** (`ragdoll.ts`): a thug shot or punched dead goes limp on the Rapier world that was already there: eleven
  capsules, hinges down the spine and legs, ball joints at the arms, thrown by the shot (`KILL_IMPULSE`). When he lies
  still the capsules go and `Enemy.position` is where his hips are (to find and search him). Takedowns keep their
  clips. Limp parts touch the scenery only, not capsules or each other.
- **Gait blend** (`thug-model.ts`, `Motion.move`): walk, run, the sidesteps and the back step are weighted by the
  direction he moves in against where he faces, on one stride phase, instead of switched between.
- **Foot IK** (`foot-ik.ts`): each foot goes to the floor under it (a ray into the physics scenery), hips sink to the
  lower one, thigh and shin solved as two bones. Nothing happens on flat ground.
