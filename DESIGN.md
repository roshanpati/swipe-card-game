# SWIPE — design notes

Two rival thieves, one vault, one night. Gold thief (you) against Silver thief (them), seen from above a vault door. The pot sits in the centre of the door's dial.

## 1. Reference screens (real best-in-class card and duel games, from play experience)

Sizes are approximate shares of the screen in the game's main orientation.

| Game (orientation) | Hand position and card size | Opponent area | Emote placement | Reveal style |
|---|---|---|---|---|
| Marvel Snap (portrait) | Bottom 18-20% of height; up to 7 cards in a shallow fan, each about 17% of width, about 12% of height; dragged card follows the finger 1:1 | Top 12%: avatar top-left, their cards above the 3 locations | Tap your avatar, emote wheel; bubble beside the avatar | Turn ends, then one side's cards flip one by one, power number pops, location totals tick up |
| Hearthstone (landscape) | Bottom centre, overlapping fan, card about 9% of width; hovered card grows to about 30% of height | Hero portrait top-centre, face-down hand along the top edge | Click hero portrait; 6 emotes as speech bubbles beside the portrait | Played card lifts, slams onto the board with dust and screen shake |
| Balatro (landscape) | One row of 8 at the bottom, card about 7% of width; selected card lifts about 20% of its height | No opponent; blind info in a left panel | None | Cards score left to right, chips and mult counters tick up with shakes and pops |
| UNO! mobile (portrait) | Bottom fan, card about 18% of width, overlapping about 50% | Avatars along the top with card counts | Quick-chat button next to own avatar; bubble near the sender's avatar | Played card flies to the centre pile, colour flash |
| Clash Royale (portrait) | 4 cards in one row at the bottom, about 20% of width, about 12% of height each | King tower and name at the top | Emote button bottom-left; bubble next to the king tower | Real time; drop-in deploy, crown count-up at match end |
| Legends of Runeterra (landscape) | Bottom-centre overlapping fan, about 8% of width | Face-down hand at the top, nexus left | Click your nexus; bubble beside it | Spells resolve as a stack with clear pauses and bursts |

What we take: Snap's 1:1 drag and simultaneous-turn tension, Hearthstone's slam and enlarged-on-select card, Balatro's counters that tick up, UNO's single "fly to the centre" motion, Clash Royale's quiet emote button with a bubble by the name.

## 2. Layout numbers we chose

Phone portrait, 390 x 844 (works from 360 wide):

| Zone | Size | Notes |
|---|---|---|
| Utility strip | 40 px | Rules "?", night label, loot left, sound toggle. Quiet. |
| Rival panel | about 96 px | Name, night pips, score, set progress, their remaining cards as chips, stash tokens |
| Table (vault door) | flexible, about 44% of height | Their slot, pot in the dial centre, your slot |
| Your panel | about 64 px | Stash tokens, set progress, name, taunt button, score |
| Hand | about 140 px (17% of height) | 12 cards in two overlapping rows of 6 |

- Hand card: 15% of width (about 58 x 81 px at 390 wide). The back row shows its top 56% (about 46 px tall target, the numeral sits in that top part). Every target is at least 44 px.
- Selected card: lifts out to about 40% of width (156 px) above the hand so trick text is readable; tilts toward the finger; a single "Lock" button under it. Tap the big card, tap "Lock", or flick it up to lock.
- Table slot card: about 22% of width (86 x 120 px).
- Emote bubble: beside the sender's name (Snap and Hearthstone place it by the avatar).
- Phone landscape: three columns (rival | table | you), hand in one row along the bottom.
- Tablet (700 px and up): bigger cards, hand in one row when it fits with 64 px steps.
- Desktop (1100 px and up): wide table. Left panel rival, right panel you, table in the middle, hand in one row under the table, cards about 96 px wide.

## 3. Look

- Ground: deep ink blue `#0A0E1A`; table is a vault door (radial steel blue `#16223B` to `#0C1426`) with a dial ring of tick marks.
- Seat colours: you = gold `#FFC24B`, rival = silver `#C9D6EA`.
- Crew cards: cool steel-white face, ink numeral, hairline frame on all four sides.
- Trick cards: brass face with a dark glyph, value in the corner, name at the foot, one-line text shown on the card.
- Card back: dark navy lattice with a small dial.
- Gems carry shape as well as colour: ruby = trillion (triangle), emerald = step-cut rectangle (octagon), sapphire = round brilliant (circle). Crown = crown outline, gold. Alarm = red tile with black hazard stripes and a warning triangle; negative numeral.
- Type: Big Shoulders Display 800-900 for numerals and titles (condensed, poster-like, readable at arm's length); Manrope for interface text.
- Not used (handbook bans): green, cream, beige or paper grounds; terracotta or chartreuse; serif display type; purple gradients; emoji as icons; coloured left borders on cards; neon on dark grey; confetti; tours or coach marks; explainer subtitles; fake activity or timers; two filled buttons side by side; bounce above 0.4.

## 4. Motion (one block: `M` in `ui-anim.js`, copied into CSS custom properties at start)

Signature moment = the simultaneous reveal (pattern P22): about 1.7 s.

| Beat | Time | What happens |
|---|---|---|
| Flip | 0-300 ms | Rival card flips face up, both cards slam toward the pot, whoosh then slam sound |
| Modifiers | 300-500 ms | Mirror shows the copied number, Double stamps x2 on the pot |
| Verdict | 500-800 ms | Winner card punches up with its seat colour, loser card dims; standoff cracks both and the pot swells and heats |
| Pay-out | 800-1300 ms | Pot flies to the taker's stash (clink per card), alarm shakes the taker's side with a buzz, Shield bounces the pot away, Thief's stolen token crosses the table, Echo flies back to its hand |
| Settle | 1300-1700 ms | Scores tick up, the next loot flips into the pot |

Reduce Motion: crossfades only, same labels, result announced in a live region.

Springs (pattern P07): drag follows the finger 1:1; release hands velocity to a spring (damping ratio 0.78, bounce about 0.22); dragging down rubber-bands at 0.3x.
Haptics (pattern P58): select = 6 ms, lock = 18 ms, good result = 12-40-24, alarm = 60-40-60. Each always paired with a visual beat.

## Guided practice round

Founder request 2026-12-31 ("do a tour to teach the gameplay") overrides the handbook ban on tours (9.3) for this game only: an optional practice round on the real table with a scripted bot, a spotlight, captions of 10 words or fewer, step dots and a quiet Skip. It is offered once to a first-time invited player and is always available from the landing page, the invite screen and the "?" sheet.
