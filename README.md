# Discordant Union

A turn-based squad tactics game for the browser, in the tradition of the late-90s mercenary classics:
deep simulation, mercs with personality, and an interface that shows its working.

## Status: steps 1 and 2 of 4

One scenario, **Depot Raid**: hire up to four mercs from a roster of eight and take a depot from eight guards.

Tactical combat (step 1):

- Action points for everything: moving, stance, aiming, firing, reloading, turning
- Line of sight with a vision cone, fog of war, and last-known-position markers
- Three stances; low cover hides a prone soldier and protects a crouched one
- Chance to hit is shown before you fire, with every modifier itemised
- Missed bullets keep flying and can hit cover, walls or bystanders; cover can be destroyed
- Aimed shots at head, torso or legs; burst fire; grenades
- **Interrupts**: AP you hold back can let a merc act during the enemy turn, and the enemy can do the same to you
- Enemies guard, patrol, hear gunfire, shout for help, look for firing positions and hunt

Mercs and gear (step 2):

- Eight mercs with their own stats, fee, talents, flaws, kit, voice, and opinions of each other
- Morale: friends and rivals in the squad, kills and losses all move it, and it changes AP and accuracy
- Inventory: weapons, ammunition by calibre, vests and helmets that wear out, grenades, first aid kits
- The dead drop what they carried; search bodies, swap weapons, put on better armour
- Wounds bleed every turn until bandaged; a trained medic does it faster and better
- Sound effects, synthesized in the browser

## Run it

```
npm install
npm run dev      # play at the printed local address
npm test         # rules tests plus a difficulty gauge
npm run build    # single self-contained dist/index.html
```

## Layout

- `src/data/` is the merc roster and their lines
- `src/sim/` is the rules, with no browser code: map, line of sight, pathfinding, combat, AI, turn and interrupt flow
- `src/ui/` is the isometric canvas renderer, HUD and input
- `tests/` drives the simulation directly

## Design pillars

1. Turn-based with action points and interrupts, never real-time
2. Keep the depth, improve the interface
3. Simulated combat, not abstracted
4. Mercs are people first
5. An economy that bites
6. Grounded tone, dry humour
7. An open sector map

## Next

3. Strategic layer: sector map, hiring, income, counterattacks
4. Campaign content
