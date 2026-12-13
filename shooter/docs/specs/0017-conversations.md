# 0017 Conversations

The user, 2026-12-12: "Make conversations possible like on the 2d project."

This follows VESPER's `hud.show_choices` and its dialog box (`scripts/ui/hud.gd`, `scripts/world/room_door.gd`). The
code is in `engine/dialogue.ts` and `ui/talk-panel.ts`.

## How a talk goes

1. E on someone ("[E] TALK TO THE LOOKOUT") darkens and pauses the street.
2. The screen shows who Thomas is talking to (in red), what he sees, and what he can say.
   - Pick a line with 1–9 or a click.
   - Lines that need Charisma read "[CHARISMA n] ...". With too little, they are greyed but can still be tried:
     Thomas thinks VESPER's "I don't have the voice for it tonight" instead.
3. The answer types out line by line. E, Space or a click goes on.
   - Lines that have a recording are voiced: the lookouts' recorded lines, and Thomas's.
4. Back to what's left to ask. A line that has been asked is gone, and stays gone the next time.
5. NEVERMIND or Esc walks away. Some choices end the talk.

## Chapter 1's talks

Talking needs the street to be quiet and the lookout at his post, unaware of trouble.

| Lookout | What Thomas can say |
| --- | --- |
| Agency door | "Where's Hart?" · "Who are you waiting for?" · [CHARISMA 2] "The Eye pays you to stand in the rain?" (+15 XP) |
| Riverside Hotel | "I need a room." · "What's going on at the Riverside?" · once the matchbook is found: "Who's in room three-oh-five?" (+15 XP) |
| Pawnshop | "Is the pawnshop open?" · "What's down by the river?" · "You know me?" |
| Alley door | VESPER's talk: [CHARISMA 1] "The boss wants you in the yard. Now." sends him off to the yard (+15 XP, ends the talk) · "What's behind the door?" |

The alley talk replaces the old one-step "TALK [CHARISMA 1]" prompt from spec 0011.
