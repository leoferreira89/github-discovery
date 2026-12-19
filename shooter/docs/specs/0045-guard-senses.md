# 0045 — What guards see and hear

2026-12-19. The user: street thugs don't need the flashlight, they can see normally; vision should be as real as
possible about obstacles; a shot from hiding doesn't tell them where he is ("they might turn somewhat where they hear
the sound"); a head sticking out over a box is seen.

## Sight

- **No flashlights out of doors.** `GuardHost.indoors()` says whether Thomas is inside a room; only there does a man in
  the dark switch his torch on and see only by its beam (2026-12-18's rule). On the street and at the dock they see
  without one. Away from a working lamp they see `STREET_DARK` (0.6) as far: 14 m on their beat instead of 24 m, so
  shooting out a lamp (spec 0025) still buys something.
- **Head and body.** `GuardSystem.lineTo` tries a line from the guard's eyes to Thomas's chest, then to his head
  (`Player.head`, the skeleton's head bone, so a crouch or a dive is whatever the animation makes it). Either one clear
  and he is seen. With only the head showing (`Guard.headOnly`) a gunman aims at the head and hits 0.45 as often.

## Hearing a shot

`GuardSystem.placeOf` is where a man takes Thomas to be: his true position with a clear line to him, else a guess out
by up to 2.5 m + 0.22 m per metre of distance (10 m at most).

- A calm man who hears one shot he can't see the source of stands, turns toward his guess and looks for 4.5 s
  (`Guard.listening`), then goes back to his beat. A second shot within 9 s, or a clear line, brings him over to the
  guess.
- A man already hunting who can't see Thomas moves his search to the new guess.
- A man hit by a bullet from where he can't see hunts toward his guess; he has not "spotted" Thomas (no shout of
  "There he is!", no count against GHOST).
- A man who sees another drop knows where the shooter is only if he can see him.
