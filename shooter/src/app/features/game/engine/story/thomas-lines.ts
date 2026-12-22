/**
 * Everything Thomas says in Chapter 1 (spec 0011), as he says it (sentence case, numbers spelled the way he'd read
 * them). Each line is voiced in his intro voice by tools/audio/gen_thomas.py (VESPER's Chatterbox pipeline), into
 * public/audio/vo/thomas/<slug>.ogg, where `slug` is `voiceSlug(text)`. Change a line here, then run the script again.
 */
import { voiceSlug } from '../sound-bank';

/**
 * Everything else Thomas says out loud, wherever it's written: his asides in conversations (`me('…')` in chapter1),
 * the questions he picks (quoted choice labels), and his lines at the edge of the map (game-engine). Voiced by
 * gen_thomas.py, which finds them in those files, into public/audio/vo/thomas/say_<slug>.ogg (spec 0024).
 */
export const thomasSays = (text: string): string => `audio/vo/thomas/say_${voiceSlug(text)}.ogg`;

/** A quoted choice label (`"Where's Hart?"`, maybe after a [CHARISMA n] tag) as the words Thomas says; else null. */
export function spokenChoice(label: string | undefined): string | null {
  const m = /^(?:\[CHARISMA \d+\] )?"(.+)"$/.exec(label ?? '');
  return m ? m[1] : null;
}

export const THOMAS = {
  // The opening, in his apartment (spec 0037). machineHeard and phoneHart: `machine` and `phone` are the flat's and the
  // bar's reads (the file names are shared).
  wake: 'Eleven forty-seven. Same as every night. Except for my hands.',
  sink: "It isn't mine. No cut on me anywhere. The water runs pink, then clear. Then they're just my hands again.",
  mirror: 'Three scratches on my neck. Fresh. The kind fingernails make.',
  gun: "The thirty-eight. Clean, oiled, the clip full. Whatever happened tonight, it didn't happen with this.",
  coat: "My coat, thrown over the chair. Soaked through, the right cuff stiff and dark. I don't remember going out.",
  machineHeard: "I don't know her voice. She knows my number. And somebody took the phone out of her hand.",
  phoneHart: "Three nights, and still the tape. Hart always shows up. If anybody can tell me whose blood this is, it's Hart.",
  // The TV bulletin (spec 0037, the user's decision of 2026-12-17): after it, one or the other; tvDecide once both
  // the bulletin and the photograph are seen.
  tvSawPhoto: "It's her. The woman in the frame by my bed. Dead tonight, on Linden Avenue. And I woke up with somebody's blood on my hands.",
  tvNoPhoto: "Eleanor Graves. Linden Avenue. I don't know the name. I don't know the face. So why can't I look away?",
  tvDecide:
    "Anyone who knew her, they said. Her picture by my bed, maybe her blood on my hands, and not one minute of tonight. The police wouldn't look any further. Hart will know what to do.",
  doorTv: "Not yet. If something happened tonight, it'll be on the news.",
  doorBlood: 'Not like this.',
  doorGun: 'Not without the thirty-eight.',
  delancey: 'Two blocks to Delancey. Nobody looks twice at a man in a wet coat. In this city every coat is wet.',
  notLinden: "Linden Avenue is crawling with police by now. And I've still got her under my fingernails. Hart first.",
  streetHint: "The Eye's men have stood on Delancey all week. Out here, in front of people, they only watch. Don't give them a reason.",
  yardHint: "Delancey Freight. The Eye's yard. Past this gate I'm a trespasser, and nobody's watching. They'll warn me once.",
  peaceBroken: 'So much for keeping the peace.',
  riverNotYet: 'Not yet. First I want to know what the Eye moves through this yard.',
  riverBusy: 'Not with them on my back.',
  pocket: 'Something in his coat pocket.',
  bolted: "Bolted from the inside. Whatever they're moving, it isn't moving through here.",
  boss: 'The boss wants you in the yard.',
  sals: "Sal's. Extra onions, and he puts it on Hart's tab. The best thing on Delancey Street.",
  lastCall: "The Last Call. The jukebox through the wall. Hart's stool will be empty. Later.",
  ambush: "A black car, no plates, coming slow. They're not here to kill me. They're here to collect me. Four men out, with lights. And one shape that stays in the back seat.",
  ambushEarly: 'A black car, no plates, coming slow. Somebody saw me take that manifest. Four men out, with lights. And one shape that stays in the back seat.',
  ambushDown: "Four of them, sent to bring me in breathing. Hart didn't walk to that dock. They carried him.",
  jackGone: 'Jack. Three nights gone, and he asks me which one I am. Which one of what?',
  rainStops: 'The rain. It stopped. It never stops.',
  quay: "Three nights I looked for Jack Hart. Tonight I found him, and he asked me which one I was. I didn't have an answer. I still don't.",
  takenAlive: 'The wet street against my face. Hands in my pockets. A trunk lid, and the dark. So this is how Hart went.',
  lightOut: 'Better. In the dark a man is a rumour, not a target.',
  backroomIn: "The bolt's off. Two voices, and the light of a card game. Stay out of the light.",
  cash: "Forty dollars of the Eye's. Call it a retainer.",
  cashBox: "The night's take, before anybody counted it. Nobody's reporting it missing.",
  flatIn: 'Nobody home. The lamp is on, and the kettle is still warm.',
  intruder: 'One of the Eye\'s men, in our office. He went for Hart\'s door and it held. Hart leaves a spare with the barman at the Last Call.',
  hartsRoomIn: 'Three nights of cigars. He\'d been sleeping in here, on the case.',
  hartsDrawer: 'His spare rounds, and forty dollars. Hart\'s rainy-day money. It\'s raining.',
  shaftIn: 'Four floors of nothing under a scaffold plank. Don\'t look down. Somebody walked this tonight, in work boots.',
  flat2In: 'Two B. Nobody home here either. Just his boot prints, going to the door.',
  hallIn: 'The hall, and the stairs down to the street door. He walked out the front. The chain on Two A told everybody he never left.',
  dresser: 'Twelve dollars under the socks. The rent, likely. He won\'t be needing it where he went.',
  barIn: "The Last Call. Hart's stool, at the end of the bar. Empty.",
  tunnelIn: 'Brick, a drain, a narrow track. So that is how the crates leave Delancey: under it, where nobody on the street can see them go.',
  tunnelOut: "The Eye's own yard, by the river gate. The crates come up here, onto the trucks for Dock Seven, and never once cross the street.",
  hatchBolted: 'An iron hatch in the ground, a winch over it. Bolted from underneath.',
  barNoGun: 'Not in here. The Last Call is the one quiet place on the street.',
  // Morelli & Sons (spec 0047).
  shopNoGun: "Not in Morelli's. He'd never sell me another round.",
  gunsmithRifles: 'Springfields, a Winchester, a Mauser somebody brought home from France. All tagged. All dear.',
  gunsmithTarget: 'Five holes you could cover with a dime. Not mine. I shoot like a cop.',
  gunsmithPhoto: 'Morelli, younger, with two boys in his aprons. Same sign behind them. The paint was fresh.',
  gunsmithBench: "A pistol in pieces, laid out in order. Somebody's waiting on it. Morelli doesn't hurry.",
  gunsmithCabinet: "Locked. Whatever's in there, it isn't on the price list.",
  lobbyNoGun: "Not down here. The clerk's seen enough tonight. Whatever's waiting is upstairs.",
  jukeboxBroke: 'Five dollars a song. I can hear it from the street for free.',
  restrooms: "Out of order. It's been out of order since the war.",
  // The Riverside (spec 0026).
  hotelIn: "The Riverside. Marble under the dust, and a clerk who doesn't look up. Three-oh-five is three floors over his head.",
  hotelUp: 'Third floor. Somebody kicked a door in up here, and didn\'t care who heard it.',
  hotelStairs: 'Sixty-six stairs. The cousins took them two at a time.',
  room305: "Three-oh-five. They took it apart looking for something. The eye over the bed says they didn't find her.",
  hotelWindow: 'Down the fire escape, the way she went. The way Hart went after her. Her other shoe is on the second landing.',
  // 309 (spec 0027).
  locked309: "Three-oh-nine. Locked, and a light under the door. Room service for a Mister Smith, and he never touched it.",
  logBurnt: "Somebody down the hall just smelled the gunsmoke. A window going up, and paper burning. Three-oh-nine.",
  in309: "Nobody home. A cot nobody slept in, and a chair turned to the door. This is where they watched from.",
  in309Late: 'Too late. The window is up and the bin is still smoking.',
  envelope: "Thirty dollars in an envelope, in the coat. Mister Smith's wages. He can come and ask for them.",
  outroTrunk: "Dark, oil, and the road under me. Through the seat, a voice I know, asking a question I can't answer. The car turns along the water. I know where it's going. Dock Seven.",
  outro: "Delancey Street runs out at the river. The tyre tracks don't. They turn along the water, towards the docks. Dock Seven.",
  // Chapter two, Dock Seven (spec 0043).
  dockArrive: 'Dock Seven. The rain quit and left the fog to finish the job. Somewhere in there, a black car, and Jack Hart.',
  dockTrunk: 'Dark. Rubber, oil, and my own knees. They wanted me breathing. That was their first mistake.',
  dockTrunkOut: "My gun's gone. Men like that put a thing where they can look at it. It won't be far.",
  dockGate: "One watchman, one lamp. Every few seconds he looks away. That's all the door I need.",
  dockCar: "The black car. Empty. Cut rope on the back seat, and the leather's still warm. Jack was here.",
  dockBench: 'The thirty-eight. Still loaded. Careless.',
  dockShut: "No way back. Fine. I wasn't going back.",
  dockLanes: 'Steel boxes, stacked like a city nobody lives in. Two men walk it. They pass each other in the middle.',
  dockApron: "Open ground, and a light that never sleeps. But it moves like a tired man. There's a rhythm to it.",
  dockBeam: "The light's on me. Move.",
  dockWarehouse: "Warehouse Seven. Twelve crates, the manifest said. I count twelve. And one more, off by itself in the cold corner.",
  dockCrateNoise: 'That lid sang. They heard it.',
  dockPier: "The Marigold. Steam up, lines singled. She's leaving on the tide whether I'm ready or not.",
  dockHatchBusy: 'Not with them looking for me.',
  dockKnock: "Jack. Jack, it's me. It's Tom.",
  dockTone: 'The dawn tone. And every man on the pier puts down what he is holding and walks home. Like nothing happened here.',
  dockRain: "And there's the rain. Right on time.",
  dockLast: 'The last crate is aboard. I am out of time, and I am still on the wrong side of the water.',
  // The pier door, locked, before the thirteenth crate (2026-12-20); the tone when the pier's men are down.
  dockDoorLocked: "Locked, and the key's not on this side. Twelve crates, and one that isn't with them. That one first.",
  dockToneQuiet: "The dawn tone. There's nobody left on this pier to hear it but me.",
  outroDock:
    "Twelve crates on a boat called Marigold. A thirteenth, empty and cold. Jack's alive. And he doesn't know which one I am. Neither do I.",
  // The Whitlock (spec 0055).
  wlArrive: "Linden Avenue. Lindens, like the leaves on my shoes. A prowl car outside her door, and one cop who'd rather be in bed.",
  wlCordon: "The front's taped and watched. A house like this always has a back.",
  wlTheySay: "They're saying.",
  wlAlley: "The alley. A cop with a flashlight walks it like he's counting the cobbles.",
  wlLadderUp: "The ladder's pulled up, out of reach. I need something long.",
  wlBroom: "A broom. They'll miss it less than I'd miss a way up.",
  wlClatter: "That ladder came down like a dropped tray. Somebody heard it.",
  wlEscape: "Three floors of iron and other people's windows. Low and slow.",
  wlWindow: "Her window. Unlatched. Either she trusted the city, or somebody else came in this way.",
  wlRooms: "Eleanor Graves's rooms. Too tidy. Nobody lives this neat. Somebody cleaned up after her.",
  wlRugRead: "The rug's been moved and laid back square. Nobody squares a rug unless they lifted it.",
  wlRug: "The boards under the rug are scrubbed pale. You don't scrub a floor that clean unless something was on it.",
  wlTossed: "Loud. If anyone's listening downstairs, they heard that. But there it is, under the rug.",
  wlBoardNeedKnife: "One board's loose. I need something thin to get under it.",
  wlKnife: "A butter knife, tip bent. It's done this job before.",
  wlBoard: "Something under the board. Wrapped in oilcloth. She hid it where the people who cleaned up wouldn't look.",
  wlKey: "A key in the door. Out in the hall. They're coming in.",
  wlHidden: "Mothballs and fur. Don't breathe.",
  wlCrewGone: "They came for what's in my pocket, and went home without it. Out the way I came, and up.",
  wlRoof: "The roofs. The city lays itself out up here, like it's got nothing to hide.",
  wlChase: "Feet on the iron below. They found the window.",
  wlView: "Out on the water, Dock Seven's lamps. From up here, you'd never know anything happened there.",
  wlNotYet: "Not with them on my heels.",
  wlDecide: "Her notebook. My name's in it, more than once. I could keep it whole. Or I could tear those pages out, and nobody would ever know I was here.",
  wlKeep: "Whole. Whatever I was to her, it's written down. I won't lie to myself with a torn page.",
  wlTear: "Torn. Some things you carry better in your head than in your pocket.",
  // The Linden Diner, across from the Whitlock (2026-12-21): Gus, and what he thinks happened.
  wlDinerIn: 'The one lit window on the street. A place like this hears everything.',
  wlGusCalled: "Seven minutes before anybody wakes. Somebody wasn't asleep.",
  wlGusBook: 'A little black book. She watched people for a living.',
  wlGusLock: "A lock the super doesn't have a key to. Somebody comes and goes by the cellar.",
  wlGusLook: 'Then up is the way in.',
  wlGusTen: 'Somebody was up at ten.',
  outroWhitlock:
    "Saint Lucan. The Odeon. Four one seven. Three more doors, and behind every one of them, the day crew, cleaning up after a woman who wrote everything down.",
} as const;

/** What Thomas says reading a clue or looking at a thing (the card shows VESPER's text; this is him saying it). */
export const THOMAS_READS: Record<string, string> = {
  // Morelli & Sons (spec 0047).
  gunsmithLedger: "Morelli's order book. J. Hart, one thirty-two with a silencer, paid in full. A week ago. He knew he'd need it quiet. Or that I would.",
  // Dock Seven (spec 0043).
  dockLog: "The gate log. Marigold, twelve crates, machine parts, aboard before the tone. No customs, by order. And under it, another hand. Plus one. Ask nobody.",
  dockChalkboard: "The foreman's tally. Twelve strokes, and a thirteenth chalked on after. Where the ship is bound has been rubbed out. Where the name goes, somebody drew an eye.",
  dockFrostCrate:
    "Frost. Inside a crate. Rubber tubing, like a hospital, and a wristband. Four one seven. No body. Somebody was kept cold in here, and somebody took them out.",
  // The Whitlock (spec 0055).
  whitNotebook:
    "Her notebook. Four one seven, moved again. Saint Lucan, ward C, nights only. The Odeon, Thursdays, back row. T. And in the margins, over and over, my name.",
  whitFolders: "Patient folders, a dozen, all empty. Numbers on the tabs. Four one seven has been opened so often the crease has gone soft.",
  whitDiploma: "Vesper Medical College. Eleanor Graves, Doctor of Medicine. The glass is clean. Everything in here is clean.",
  whitFrame: "A double frame, face down. Her, laughing at whoever held the camera. And on the other side, nothing. Somebody cut the picture out with a razor.",
  whitRadio: "Car Nine. Nobody goes up until the day crew has been through. The day crew. Not the coroner. Not the police.",
  whitTransfer: "No times on the timetable. And a transfer in the bench, punched for Linden Avenue. The twin of the one in my coat.",
  whitCellar: "New chain, new lock, oiled. Two pairs of rubber soles in the mud, in and out. Somebody has their own way into this house.",
  whitBooth: "The booth in my photograph. The same red seat, the same dark window behind it. I've never been in here in my life.",
  // Gus's two (heard at his counter: the same words as wlGusBook / wlGusLock, the same takes).
  whitGusBook: 'A little black book. She watched people for a living.',
  whitGusLock: "A lock the super doesn't have a key to. Somebody comes and goes by the cellar.",
  // The opening (spec 0037). `photo` before the TV bulletin, `photoAfterTv` after it (the user's decision of
  // 2026-12-17). The late edition is at the Delancey newsstand: the TV gave her name and face, so the paper gives the
  // hours (rule 9: Thomas doesn't see what they mean).
  photo: "Me, in a diner booth, smiling at a woman I've never seen in my life. I don't smile like that. I never bought this frame.",
  photoAfterTv: "Me, in a diner booth, smiling at her. The woman from the bulletin. Eleanor Graves. I don't know her. I never bought this frame.",
  transfer: "A bus transfer. Linden Avenue. I've never set foot on that street in my life.",
  lateEdition:
    "Late edition. The Whitlock. Police called at eleven forty, by somebody who wouldn't give a name. Seven minutes before anybody in this city wakes up. And a neighbour saw a tall man in a long dark coat on her stairs, at about ten. Half the city wears a coat like that. At ten, though. Nobody's awake at ten.",
  // Obsolete since the TV bulletin (2026-12-17): the late edition no longer depends on the photograph.
  lateEditionShort: 'Late edition. A woman found dead on Linden Avenue. Doctor Eleanor Graves.',
  message:
    "The landlord, about the rent. A client who breathes and hangs up. Then Hart, three nights ago, rain behind him. Tom. The girl from the Riverside, I think she's in real trouble. I'm going to take a look. Don't wait up. End of messages.",
  map: "Hart's map of the city. He pins up every place a case takes him. Only two pins left, and both are new. The Riverside, across the street. And the docks.",
  poster: 'Wanted. The Eye. Reward, five hundred dollars. Somebody has painted a red eye over the face.',
  alley: "Muffled voices behind the door. The Eye wants it moved by morning. Dock Seven. Footsteps. Then nothing.",
  matchbook:
    "A matchbook from the Riverside Hotel. Three-oh-five, written inside, in Hart's handwriting. Hart never gave a light away in his life. Somebody took it off him.",
  manifest:
    'The crates are stencilled machine parts. A torn shipping manifest, tacked to the lid. Twelve crates, consigned to a red eye. No name. No return address.',
  slip: 'A typed slip from his inside pocket. D seven, before the tone. Two names under it. Hart, J., struck through in pencil. Pierce, T. Not struck through. Not yet.',
  cabinet: 'Old cases. Divorces, insurance jobs, a stolen trumpet. Nothing that gets a man taken.',
  desk: "Hart's desk. Neat, like Hart. He left in a hurry anyway.",
  bottle: "Hart's bottle, still half full. Hart never left a bottle half full in his life.",
  pawn: 'A card in the window. Closed until further notice. The lights are still on.',
  paper: "Tonight's edition. Page six. A second dock worker hasn't come in for a week. His foreman says he moved away. His wife says he would never.",
  crate: 'Stencilled machine parts. Inside, no parts. A lining of tin, cold and wet, like the inside of an icebox. Whatever rides in these has to be kept cold.',
  ledger: 'A ledger in pencil. Dates, and twelve crates against each. No names. Every line ends with the same word. Collected.',
  shutter: 'The shutter to the yard. Down and chained. A new padlock on an old chain.',
  // The back room's counting room and tin shop (spec 0041).
  brPhone: 'An army field telephone on the brick, its wire in over the alley door from across the street. Chalked on the case. One, room. Two, yard. Three, hotel. The room is this one.',
  brPhoneRang: "The receiver hangs off its hook, still swinging. Somebody got through to the yard. They know I'm coming.",
  brTinning: "Sheets of tin cut to size, solder, a blowlamp still warm. A crate half lined, machine parts stencilled on it like the rest. They make the iceboxes here. Twelve a night don't line themselves.",
  trapdoor: 'A hoist on a rail, from the open crate to bare floor. Why hoist a crate onto the floor? Under the rail, a steel plate on hinges, swept clean. Cold air comes up round the edges.',
  tunnelPhone: 'The same army set as in three-oh-nine, its wire running both ways. Chalked next to it. One, room. Two, yard.',
  trolley: 'Two crates roped on a trolley. Machine parts. Tin under the lids, cold and wet, like the inside of an icebox.',
  barrels: 'Old barrels, and nineteen twenty-four painted on the brick. Rum, once. The tunnel is older than the Eye. He only found it.',
  tally: 'Tally marks in fives, row after row. One for every crate. Under them, D seven, and an arrow to the river.',
  board: 'A map of the docks, Dock Seven circled in red. Pinned under it, a rota in pencil. Twelve. Yard. Truck, one thirty. D seven, before the tone.',
  kettle: 'The kettle on the stove. Still warm. Somebody put it on and never came back for it.',
  flatPaper: 'Tonight\'s paper. Page six, the same story, circled. A dock worker who moved away. The coffee next to it gone cold.',
  radio: 'And remember, folks. The night is for living. The day is for sleeping. Six o\'clock is six o\'clock.',
  frontDoor: 'The chain is on, from the inside. Nobody left by this door.',
  wardrobe: 'Half the hangers bare. One coat left. The suitcase still on top. A man who moves away takes his suitcase.',
  plank: "The sash is up. A scaffold plank across the shaft, sill to sill, and coal dust on it. So that's how he left.",
  machine: 'A red armband half sewn under the foot. A bundle of them, done, by the door. Piecework. She works nights at the laundry, and sews the rest.',
  unionCard: "A union card under the socks. Dock Seven gang, W. Kozak. He didn't move away. He went to work.",
  bootprints: "Coal dust, a docker's boots. Sill to door, straight across. He didn't stop to look round. He knew the way.",
  soldier: 'A boy in uniform. A black ribbon on the frame.',
  hartsLock: 'Somebody\'s been at this lock tonight. Fresh scratches, the tip of a pick snapped off in it. It held.',
  hartsBoard: "Hart's board. The girl, the Riverside, Dock Seven. People who moved away. And in the middle, me, outside our own door. Taken from up high, across the street. Who's watching me, Jack?",
  door2A: 'Two A. Chained from the inside. The only way out of that flat is over a plank.',
  hartsStool: "Hart's stool. His ashtray, empty and clean. Nobody sits there.",
  phone: "Numbers pencilled on the wall round the phone. One of them is the agency's, in Hart's hand.",
  cards: 'Five-card draw, a dime a hand. The empty chair is pushed out, a drink still in front of it.',
  register:
    "The register. Three-oh-five, Miss I. Vale, a week paid in cash. And tonight's last line, in the clerk's hand. Two cousins, to see Miss Vale. No names.",
  notebook:
    "Hart's notebook, taped under the bed frame. He hid it for me. The last page, in a hurry. Dock Seven, midnight. The Eye is somebody we know. Somebody we know, Jack? Who?",
  h_keys: "A key on every hook but four. Three-oh-five's hook is empty.",
  h_switch: 'The switchboard. One lamp lit, blinking. Three-oh-five. Nobody answers it.',
  h_mail: 'The mail chute, from every floor. A letter is stuck halfway down, going nowhere.',
  h_booth: 'The directory hangs open at the D\'s. Docks, Dock Seven, the harbour office. Somebody has torn the page out.',
  h_letter: "Hotel paper. Dear Margaret. The city is the same. I sleep all day and I can't remember my dreams. Kiss the children. I don't remember their faces tonight.",
  h_painting: 'A riverboat at sunset. Nobody in this city has seen a sunset. Somebody painted one anyway.',
  h_door: 'Kicked in, the frame split at the lock. A little red eye painted on the door, the same as the one over the bed.',
  h_eye: "The eye. Painted over her bed while she slept, or while she lay there listening. It's how the Eye marks somebody for collecting.",
  h_prints: 'Bare feet, dried into the dust, from the bed to the window. Hers. Wet shoe prints from the door, all over. Theirs.',
  h_dresser: "Every drawer out and dumped. Stockings, a slip, a blouse. They weren't looking for jewellery.",
  h_wardrobe: 'One coat, thrown down. She left it. She went out in her nightdress, into the rain.',
  h_lamp: "On the floor, its shade crushed, still burning. They didn't even switch it off.",
  h_sink: 'Her toothbrush in the glass. The mirror cracked from one punch.',
  h_tray: 'A tray for three-oh-nine. A steak, not touched. The bill is made out to a Mr. Smith.',
  passKey: "The maid's pass key, on a brass tag. Riverside, third floor. It opens every door on the floor. One of them is three-oh-nine.",
  watchLog:
    "A week of nights, in pencil. V, in and out. Big man, lobby. Hart, four nights. Phoned yard. One thirty, V, window. Two ten, told them. And under it, fresh. Pierce. Let him look. He goes to the dock like Hart did.",
  ashes: 'Still smoking. A week of pages, burnt black. One corner left. Dock seven. Whoever kept this heard the shooting, and went out the window.',
  photos309: 'Three photographs, red string between them. Vale. Hart. And Pierce, with a red eye drawn over my face. The paint is still wet.',
  binoculars: "Binoculars on the sill, focused across the street, on the window of Pierce and Hart. Next to them, a camera with a long lens. So that's where Hart's photograph came from.",
  phone309: "An army field telephone, its wire out of the window and down to the street. Chalked on the case. One, room. Two, yard. Three, hotel. The hotel is this. The yard is Delancey Freight. Where's the room?",
  h_phone: 'The house phone. Off the hook, it buzzes. Somebody downstairs is listening. Or nobody is.',
};

/** Every line, for the voicing script. */
export const ALL_THOMAS_LINES: readonly string[] = [...Object.values(THOMAS), ...Object.values(THOMAS_READS)];
