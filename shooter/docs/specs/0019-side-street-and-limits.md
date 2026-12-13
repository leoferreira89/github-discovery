# 0019 The side street, and where Thomas can't go

The user, 2026-12-13: "I don't want the player to be able to go beyond the initial limit. There should be an invisible
wall, and if the player tries to go, he should say something like 'I can't go that way now'... Open a lateral road
before the fence on the other side and the cars can go from one place to the other. Also block it with invisible
wall."

## Limits

`BOUNDARY_WALLS` in `map/layout.ts` are invisible, and only Thomas is stopped by them; cars drive through.

- One stands at the old west end (x −88.6…−89.6, across the street and both sidewalks). Thomas sees the avenue but
  can't go out onto it.
- One stands across the side street's mouth, at the building line, from the corner block to the Odeon's wall.
- Walking into either one, Thomas says one of these lines (story mode, at most every 9 s, never the same line twice
  in a row):
  - "I can't go that way now."
  - "I should be doing something else."
  - "Not tonight. Hart's trail runs down Delancey."
  - "Whatever's out there can wait. Hart can't."
  - "The answers are on this street. Not out there."
- The avenue walls from spec 0018 are gone; its fences stay, as scenery.

## The side street

`SIDE_STREET` runs off Delancey's south side at x 42, just before the yard fence at x 50, south into the fog. The road
is 7.6 m wide, with a centre line and sidewalks, and blocks along both sides. Delancey's south curb and sidewalk break
for it.

- The TAXI building (27–48) made way for it. A plain stone corner block stands at 27–36.6.
- It goes south only: to the north it would run into the river behind the north row.

## Traffic across town

`crossRoute` in `map/traffic.ts`:

- Up to two cars at a time, one every 9–21 s.
- Eastward: off the avenue (from the south, or off the bridge), the length of Delancey, then right into the side
  street.
- Westward: out of the side street, left along Delancey, then onto the avenue, north or south.
- A parked car leaving its spot now sometimes drives on east into the side street instead of U-turning.

To clear both lanes for the cars, the road cover moved onto the centre line: the barricades at −46 and 34, the
crates at −22, and the abandoned car at 14. The parked car at x 44 moved to x 30, and the hydrant at 38 moved to 34.
