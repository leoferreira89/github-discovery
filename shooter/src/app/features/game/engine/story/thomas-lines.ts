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
  streetHint: "The Eye's men have stood on Delancey all week. Out here, in front of people, they only watch. Don't give them a reason.",
  yardHint: "Delancey Freight. The Eye's yard. Past this gate I'm a trespasser, and nobody's watching. They'll warn me once.",
  peaceBroken: 'So much for keeping the peace.',
  riverNotYet: 'Not yet. First I want to know what the Eye moves through this yard.',
  riverBusy: 'Not with them on my back.',
  pocket: 'Something in his coat pocket.',
  bolted: "Bolted from the inside. Whatever they're moving, it isn't moving through here.",
  boss: 'The boss wants you in the yard.',
  hotel: "Room three-oh-five is up there. But Hart's map has a second pin, and the voices said Dock Seven. The Riverside can wait.",
  sals: "Sal's. Extra onions, and he puts it on Hart's tab. The best thing on Delancey Street.",
  lastCall: "The Last Call. The jukebox through the wall. Hart's stool will be empty. Later.",
  ambush: 'A black car, no plates, coming slow. Somebody saw me take that manifest.',
  ambushDown: 'Four of them, for one piece of paper. Hart found something big.',
  ambushGone: "They're gone. So is the way back to quiet. The river road, then.",
  lightOut: 'Better. In the dark a man is a rumour, not a target.',
  backroomIn: "The bolt's off. Two voices, and the light of a card game. Stay out of the light.",
  cash: "Forty dollars of the Eye's. Call it a retainer.",
  flatIn: 'Nobody home. The lamp is on, and the kettle is still warm.',
  dresser: 'Twelve dollars under the socks. The rent, likely. He won\'t be needing it where he went.',
  barIn: "The Last Call. Hart's stool, at the end of the bar. Empty.",
  tunnelIn: 'Brick, a drain, a narrow track. So that is how the crates leave Delancey: under it, where nobody on the street can see them go.',
  tunnelOut: "The Eye's own yard, by the river gate. The crates come up here, onto the trucks for Dock Seven, and never once cross the street.",
  hatchBolted: 'An iron hatch in the ground, a winch over it. Bolted from underneath.',
  barNoGun: 'Not in here. The Last Call is the one quiet place on the street.',
  jukeboxBroke: 'Five dollars a song. I can hear it from the street for free.',
  restrooms: "Out of order. It's been out of order since the war.",
  outro: "Delancey Street runs out at the river. The tyre tracks don't. They turn along the water, towards the docks. Dock Seven.",
} as const;

/** What Thomas says reading a clue or looking at a thing (the card shows VESPER's text; this is him saying it). */
export const THOMAS_READS: Record<string, string> = {
  message:
    "The landlord, about the rent. A client who breathes and hangs up. Then Hart, three nights ago, rain behind him. Tom. The girl from the Riverside, I think she's in real trouble. I'm going to take a look. Don't wait up. End of messages.",
  map: "Hart's map of the city. He pins up every place a case takes him. Only two pins left, and both are new. The Riverside, up the street. And the docks.",
  poster: 'Wanted. The Eye. Reward, five hundred dollars. Somebody has painted a red eye over the face.',
  alley: "Muffled voices behind the door. The Eye wants it moved by morning. Dock Seven. Footsteps. Then nothing.",
  matchbook:
    "A matchbook from the Riverside Hotel. Three-oh-five, written inside, in Hart's handwriting. What is it doing on one of the Eye's men?",
  manifest:
    'The crates are stencilled machine parts. A torn shipping manifest, tacked to the lid. Twelve crates, consigned to a red eye. No name. No return address.',
  cabinet: 'Old cases. Divorces, insurance jobs, a stolen trumpet. Nothing that gets a man taken.',
  desk: "Hart's desk. Neat, like Hart. He left in a hurry anyway.",
  bottle: "Hart's bottle, still half full. Hart never left a bottle half full in his life.",
  hartsDoor: "Hart's room. Locked, and Hart has the only key. Through the keyhole, dark. And the smell of his cigars.",
  pawn: 'A card in the window. Closed until further notice. The lights are still on.',
  paper: "Tonight's edition. Page six. A second dock worker hasn't come in for a week. His foreman says he moved away. His wife says he would never.",
  crate: 'Stencilled machine parts. Inside, no parts. A lining of tin, and frost on it. Whatever rides in these has to be kept cold.',
  ledger: 'A ledger in pencil. Dates, and twelve crates against each. No names. Every line ends with the same word. Collected.',
  shutter: 'The shutter to the yard. Down and chained. A new padlock on an old chain.',
  trapdoor: 'A hoist on a rail, from the open crate to bare floor. Why hoist a crate onto the floor? Under the rail, a steel plate on hinges, swept clean. Cold air comes up round the edges.',
  tunnelPhone: 'A field telephone, its wire running both ways. Chalked next to it. One, room. Two, yard.',
  trolley: 'Two crates roped on a trolley. Machine parts. Tin under the lids, and frost on the tin.',
  barrels: 'Old barrels, and nineteen twenty-four painted on the brick. Rum, once. The tunnel is older than the Eye. He only found it.',
  tally: 'Tally marks in fives, row after row. One for every crate. Under them, D seven, and an arrow to the river.',
  board: 'A map of the docks, drawn over. Ten piers. Dock Seven circled in red. And next to it, in pencil. Midnight.',
  kettle: 'The kettle on the stove. Still warm. Somebody put it on and never came back for it.',
  flatPaper: 'Tonight\'s paper. Page six, the same story, circled. A dock worker who moved away. The coffee next to it gone cold.',
  radio: 'And remember, folks. The night is for living. The day is for sleeping. Six o\'clock is six o\'clock.',
  frontDoor: 'The chain is on, from the inside. Nobody left by this door.',
  wardrobe: 'Half the hangers bare. One coat left. The suitcase still on top. A man who moves away takes his suitcase.',
  hartsStool: "Hart's stool. His ashtray, empty and clean. Nobody sits there.",
  phone: "Numbers pencilled on the wall round the phone. One of them is the agency's, in Hart's hand.",
  cards: 'Five-card draw, a dime a hand. The empty chair is pushed out, a drink still in front of it.',
};

/** Every line, for the voicing script. */
export const ALL_THOMAS_LINES: readonly string[] = [...Object.values(THOMAS), ...Object.values(THOMAS_READS)];
