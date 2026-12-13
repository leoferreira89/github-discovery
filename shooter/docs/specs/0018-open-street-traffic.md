# 0018 The open street, and traffic

The user, 2026-12-13: "I want you to 'open' the street, so that cars can move in and out."

## The open west end

The barricades and the backdrop building at Delancey's west end are gone. The street now meets an avenue running
north–south across it (`AVENUE` in `map/layout.ts`; the meshes are built in `map/avenue.ts`).

- **The avenue:** 14 m of road with a broken centre line, curbs and 4 m sidewalks.
  - Blocks line the far side, and blocks continue south of Delancey's corner rows on the near side.
  - Two lamps stand at the corner.
- **North:** the avenue passes under the elevated railway (no pier in the road) and crosses the river on a stone
  bridge with parapets and lamp posts, into the fog.
- **South:** it runs into the city, into the fog.
- **Where Thomas can walk:**
  - out onto the avenue, as far as the bridge and about one block south (invisible walls stop him);
  - chain-link fences close off the river bank on both sides of the avenue, the strip behind the north row, and the
    lot under the railway.
- **The east end** stays closed by the Eye's yard and the river gate, as the story needs.

## Traffic (`map/traffic.ts`)

The cars are clones of the 90s models from spec 0010. Their headlights and tail lights are glows only, with no lights
of their own, to keep it cheap. Cars drive on the right at about 40 km/h and slow down for corners.

- **Through traffic:** up to 4 cars at a time on the avenue, one every 4–11 s, either way. They appear and disappear
  in the fog at the bridge and in the south.
- **In and out:** every 30–70 s a car turns into Delancey, from the south or off the bridge.
  - It parks at the south curb: two spots, at x −84 and −71. Its lights go down to parking lights.
  - After 15–40 s it pulls out, U-turns across the street, and drives back out onto the avenue, north or south.
- **People:**
  - Cars brake to a stop for Thomas or any of the Eye's men in the road ahead, and for the car in front.
  - At a junction they give way for 5 s at most.
  - A car Thomas walks into shoves him aside. Cars don't hurt him.
- **Sound:** the traffic sound gets louder towards the avenue.

Not done: bullets pass through moving cars.
