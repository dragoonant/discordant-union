# Discordant Union

A turn-based squad tactics game for the browser, in the tradition of the late-90s mercenary classics:
deep simulation, mercs with personality, and an interface that shows its working.

## Status: steps 1 to 3 of 4

A small open campaign: land in the Halden Valley, hire a squad, and take twenty sectors' worth of
country back from General Orsk, ending at his fort.

Tactical combat (step 1):

- Action points for everything: moving, stance, aiming, firing, reloading, turning
- Line of sight with a vision cone, fog of war, and last-known-position markers
- Three stances; low cover hides a prone soldier and protects a crouched one
- Chance to hit is shown before you fire, with every modifier itemised
- Missed bullets keep flying and can hit cover, walls or bystanders; cover can be destroyed
- Aimed shots at head, torso or legs; burst fire; grenades
- **Interrupts**: AP you hold back can let a merc act during the enemy turn, and the enemy can do the same to you
- Enemies guard, patrol, hear gunfire, shout for help, look for firing positions and hunt
- **Rooftops**: climb onto any building, fight from the high ground, and expect a lookout up there already; roofs hide a room until the squad is inside or has a target in it

Mercs and gear (step 2):

- Eight mercs with their own stats, fee, talents, flaws, kit, voice, and opinions of each other
- Morale: friends and rivals in the squad, kills and losses all move it, and it changes AP and accuracy
- Inventory: weapons, ammunition by calibre, vests and helmets that wear out, grenades, first aid kits
- The dead drop what they carried; search bodies, swap weapons, put on better armour
- Wounds bleed every turn until bandaged; a trained medic does it faster and better
- Sound effects, synthesized in the browser

Strategic layer (step 3):

- A 5 by 4 sector map: towns, mines, a depot, checkpoints, woodland, farms and the fort
- March between sectors as time passes; walking into a garrison starts a battle on ground built for that kind of place
- Money matters: signing fees, daily wages, income from what you hold, and mercs who walk out unpaid
- Train militia to hold what you take; enemy columns march out of the fort to take it back
- Wounds heal with rest, kills make mercs better, the dead stay dead
- Retreat from a fight that is going wrong; the campaign is saved in the browser between visits

## Run it

```
npm install
npm run dev      # play at the printed local address
npm test         # rules tests plus a difficulty gauge
npm run build    # single self-contained dist/index.html
```

## Layout

- `src/data/` is the merc roster and their lines
- `src/sim/` is the tactical rules, with no browser code: map, line of sight, pathfinding, combat, AI, turn and interrupt flow, battle map generator
- `src/campaign/` is the strategic rules: the world, time, money, enemy columns, battle results
- `src/ui/` is the isometric canvas renderer, the strategic map, HUD and input
- `tests/` drives the rules directly

## Design pillars

1. Turn-based with action points and interrupts, never real-time
2. Keep the depth, improve the interface
3. Simulated combat, not abstracted
4. Mercs are people first
5. An economy that bites
6. Grounded tone, dry humour
7. An open sector map

## Next

4. Campaign content: townspeople and quests, shops, more weapons and enemies, night, a proper ending
