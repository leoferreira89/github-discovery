# 0021 — Subway entrance

Delancey Street station's entrance, in the north sidewalk in front of the Riverside Hotel (x −12.8 … −7.6). It is open
all night.

## What's there

- **An open stairwell** cut through the sidewalk and the ground. The ground and the north sidewalk are now planes with a
  hole in them (`holedPlane` in `kit.ts`).
- **Green iron railings** on three sides, open at the east end. A cast-iron post with a globe lamp stands either side of
  the way in.
- **Enamel signs** on the railings, one facing the street and one facing the walk: SUBWAY, DELANCEY ST · ALL TRAINS.
- **Going down:** glazed cream tile, 16 concrete steps with brass nosings, 3.2 m deep.
- **At the bottom:** a passage under the sidewalk lit by bare bulbs, a scissor gate pulled half across, and the station's
  name in mosaic on the far wall.
- **Warm air** breathes up out of the stairwell. Every 35–75 s a train passes underneath: the bulbs dip and a gust of
  mist comes up.

## Rules

- **Thomas can't go down.** `SUBWAY_BOX` is a collision box over the stairwell and its railings. At the open end he
  says one of the `SUBWAY_LINES` (game engine), at most once every 9 s.
- **Riders:** one walker in three comes up out of the passage and heads east or west along the north walk, or walks the
  other way and goes down. Riders spawn in the passage only when Thomas is more than 6 m away. On the stairs, the
  stairwell box doesn't stop them and their lane is held within ±0.3 m. `subwayFloorY` gives their height.

## Performance

- Each material's pieces are merged into one mesh: about 12 draw calls for the whole entrance.
- Two small point lights, neither casting shadows: the passage's bulb light and a green light at the globes.
- 7 mist sprites.

Code: `map/subway.ts`, `SUBWAY*` in `map/layout.ts`, `SUBWAY_ROUTES` in `map/pedestrians.ts`.
