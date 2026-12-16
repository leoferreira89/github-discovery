# 0026 · The Riverside Hotel

Status: built 2026-12-13.

## The ask
"Build the hotel now. You need to make npcs for that too. New ones. Check for references of hotel interiors from the
20s. Focus on details, without losing performance."

STORYLINE chapter 2: the clerk's two "cousins" went up an hour ago; 305 searched and smashed, a red eye over the bed
and a smaller one on the door; Hart's notebook ("Dock Seven, midnight. The Eye is somebody we know."); the window
open, wet prints down the fire escape. The girl is Iris Vale.

## References
1920s hotel lobbies: a front desk with a pigeonhole key rack and a room rack behind it, a switchboard, a bronze
elevator dial over the car, a mail chute, palms, a tea corner, a writing desk with hotel paper.

## The lobby (`map/rooms/hotel.ts`, origin -30, -470, 16 × 13 m)
- Hex mosaic floor with a Greek-key border, green damask over a mahogany wainscot, coffered ceiling, a slow fan.
- Street side: revolving door (its leaves turn), a "RIVERSIDE" fanlight, draped windows with radiators, a wet mat
  and prints, two tulip sconces with one light between them.
- The desk: green marble top, the register (Miss I. Vale, 305, the "cousins"), bell, candlestick phone, banker's lamp.
  Behind it the key rack (one `InstancedMesh`; 305's hook empty), a clock, the switchboard (instanced jacks, 305's
  lamp blinking), a PRIVATE door.
- The elevator with its car, scissor gate and floor dial (`setElevatorFloor`), the mail chute with a letter stuck in
  it, the stairs.
- The lounge: armchairs, a chesterfield, the tea table, the writing desk, the phone booth (its own flickering light),
  palms, a fringed lamp, a riverboat painting, the founder's portrait, a cigarette machine, a luggage cart.
- Two shootable chandeliers (one shadow), a dim fill.
- People: the clerk at the desk (`desk` clip), the bellhop by the door (`attend`), the lady at the tea table, a gent at
  the writing desk. A peaceful place: the gun is holstered (`lobbyNoGun`).

## The third floor (`map/rooms/hotel-floor.ts`, origin 10, -540)
- A 2.6 m corridor: striped paper, a runner, nine numbered doors with transoms (a DND on 308), the elevator gate and
  the stairs at the west end, a house phone, a fire-hose cabinet, room service outside 309, the maid's cart, the
  fire-escape window at the east end (interior east: since spec 0032 the hotel faces north from the south row, so
  this is the building's west end, over the alley by Sal's; the street-side rooms look across at Pierce & Hart).
  Four shootable bowls, one flickering.
- 305: the door kicked in with a small eye; rose paper dug open to the lath; the red eye over the bed; slashed
  mattress, a pried board, the dresser dumped, the wardrobe open, an overturned chair, a lamp burning on the floor
  (the room's shadow light), instanced papers, a cracked mirror, the window up with blowing curtains, rain dripping in,
  her shoe on the fire escape, bare prints to the window and wet shoe prints from the door.
- Three of the Eye's men (`HOTEL_MEN`, role `room`): two in 305, one smoking in the corridor with a Thompson.

## Story (`story/chapter1.ts`)
- The hotel door goes in (`hotelIn`). The elevator man takes him up (`hotelUp`) or he takes the stairs.
- Talks: the clerk (305, the cousins, Hart's four nights; Charisma 2: a key in his day coat), the bellhop (they took
  the stairs; $1 tip: the girl on the fire escape), the lady (Charisma 1: mud from the river on her shoes), the
  elevator man (the ride; the bell rang for three), the maid ($2 tip: Hart on his knees by the bed).
- Clues: THE HOTEL REGISTER, HART'S NOTEBOOK (look under the bed). Sights for the key rack, the switchboard, the
  booth, the letter, the painting, the door, the eye, the prints, the dresser, the wardrobe, the lamp, the sink, the
  tray, the house phone. Every reading voiced (`THOMAS_READS`).
- Out of 305's window down the fire escape to the street (`hotelWindow`).

## New people (`pedestrian_rigged.py` role `staff`: `desk`, `attend` clips)
clerk, bellhop, operator, lady, maid: ChatGPT turnaround sheets → Hunyuan3D shape and paint → rig → KTX2/Draco GLBs.
`PedSpec.indoor` keeps them off the street. Voices: `gen_street.py` (clerk, bellhop, lady, operator, maid).

## Follow-up fixes

- The telephone booth and the writing desk (with the salesman) moved to the back wall between the stairs and the elevator: the booth stood inside the stairs and the salesman sat at their foot.
- The two crossing runners are one runner that sweeps from the doors to the desk in a quarter circle.
- Every outside window shows a small 3D street (`buildStreetView`, now usable on any wall and at any height): the lobby's street, the third floor's side and back streets from 8 m up, the flat's bedroom. Since spec 0032 the corridor's end window looks over the alley (by Sal's, the field phone's wire running down it) and 305/309 look across Delancey at the agency.
- The physics ground reaches the third floor (z = −540); the player no longer falls through it.
- Sight and bullets use an exact segment test, so thin partitions stop them.
