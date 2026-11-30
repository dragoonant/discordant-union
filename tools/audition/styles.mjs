// Ten art directions to audition, each rendered as two merc portraits, a tactical screen and a map screen.
// Prompts follow the knowledge base: measurements and materials, no negative prompt, no proper nouns
// (they invite lettering), and every prompt ends "wordless and untitled, full-bleed".

export const STYLES = [
  {
    id: '01-gouache', name: 'Field gouache',
    pitch: 'Opaque gouache on toned paper, like a 1960s field illustrator. Warm, human, hand-made.',
    look: 'painted in opaque gouache on warm toned paper in the manner of a 1960s field illustrator, confident visible brushwork, an earthy palette of olive, ochre, slate blue and brick red',
  },
  {
    id: '02-prerender', name: 'Late-90s pre-render',
    pitch: 'Clean ray-traced models with soft studio shadows: the look the genre grew up with, done sharper.',
    look: 'late-1990s pre-rendered computer graphics for a PC strategy game, clean ray-traced models with soft studio shadows, slightly glossy surfaces, saturated but earthy colours, crisp edges',
  },
  {
    id: '03-clear-line', name: 'Clear-line comic album',
    pitch: 'European adventure-album inks: even outlines, flat colour, one shadow tone. Suits the dry humour.',
    look: 'European adventure comic album artwork, clean even black ink outlines, flat colour fills with a single shadow tone, no hatching, a sunny slightly faded print palette',
  },
  {
    id: '04-diorama', name: 'Painted diorama',
    pitch: 'A photograph of a hand-painted wargaming table: matte paint, edge highlights, real grit and static grass.',
    look: 'a photograph of a hand-painted wargaming diorama, premium painted miniature figures and scenery, matte realistic paint with edge highlights, static grass and real grit on the ground, soft studio light, shallow depth of field',
    portraitLook: 'a studio photograph of a premium hand-painted resin portrait bust, serious and highly detailed, matte realistic paint with edge highlights, soft studio light on a plain grey backdrop',
  },
  {
    id: '05-dossier', name: 'Field dossier',
    pitch: 'Everything is a document: ID photographs, oblique recon photos, a creased survey map with grease pencil.',
    look: 'an oblique aerial reconnaissance photograph taken from a light aircraft on 1990s colour film, slight grain and faded colour, with hand-drawn red grease-pencil circles and arrows marking positions',
    portraitLook: 'a slightly faded 35mm colour identity photograph from the 1990s, direct flash, film grain, held by a paper clip to a manila personnel folder',
    mapLook: 'a worn paper topographic survey map with brown contour lines and green woodland tint, fold creases and a coffee ring, red and blue grease-pencil marks and coloured map pins, photographed from directly above on a wooden desk under a lamp',
  },
  {
    id: '06-oil', name: 'War-artist oils',
    pitch: 'Realist oil painting at golden hour: muted, naturalistic, serious. The grounded tone taken literally.',
    look: 'a realist oil painting in the manner of twentieth-century war artists, golden-hour light, a muted naturalistic palette, visible canvas weave and thick paint in the highlights',
  },
  {
    id: '07-cel', name: 'Hard-shadow cel',
    pitch: 'Modern animated-feature shading: bold flat colour, hard two-tone shadows, strong silhouettes.',
    look: 'modern animated-feature cel shading, bold flat colours, hard-edged two-tone shadows, thick confident outlines, strong readable silhouettes, a warm afternoon palette',
  },
  {
    id: '08-linocut', name: 'Three-ink linocut',
    pitch: 'Olive, brick red and cream ink on rough paper. Graphic, cheap-print, a little propaganda-poster.',
    look: 'a three-colour linocut print in olive green, brick red and cream ink on rough off-white paper, bold carved shapes, visible gouge marks and uneven ink texture, slight misregistration',
  },
  {
    id: '09-low-poly', name: 'Faceted low-poly',
    pitch: 'Flat-shaded triangles, no textures, warm key light. Clean, readable, cheap to make move in 3D.',
    look: 'a faceted low-polygon 3D render, flat-shaded triangles with no textures, soft ambient occlusion, a warm key light and cool fill, a tidy tabletop model look',
  },
  {
    id: '10-realistic', name: 'Grounded realism',
    pitch: 'Physically based modern-engine render: overcast daylight, haze, grit. The most serious option.',
    look: 'a photorealistic modern game-engine render, physically based materials, overcast daylight, light volumetric haze, gritty and grounded, a restrained cinematic colour grade',
  },
];

const END = 'wordless and untitled, full-bleed';

export const SUBJECTS = [
  {
    id: 'vega', kind: 'portrait', aspect: '3:4', label: 'Character: Vega (marksman)',
    text: 'a head-and-shoulders portrait of a woman mercenary marksman aged 34 from the Chilean coast, light brown skin, dark brown hair pulled back in a tight bun, calm narrow watchful eyes, unsmiling, a faded olive field jacket over a flak vest, a slate-blue neck scarf, the barrel of a scoped bolt-action rifle showing behind her right shoulder, plain muted background',
  },
  {
    id: 'brick', kind: 'portrait', aspect: '3:4', label: 'Character: Brick (breacher)',
    text: 'a head-and-shoulders portrait of a very large broad-shouldered Norwegian man aged 41, a mercenary door-breacher, pale weathered skin, short copper-red hair and a full red beard, a broken nose and a lopsided half grin, a scuffed steel helmet pushed back on his head, a heavy plate-carrier vest with an orange shoulder patch, a pump-action shotgun resting on his right shoulder, plain muted background',
  },
  {
    id: 'tactical', kind: 'tactical', aspect: '16:9', label: 'Tactical screen',
    text: 'an isometric three-quarter overhead view of a small firefight at a farm in a mountain valley at midday: a whitewashed farmhouse with a flat roof and one lookout standing on the roof, a timber barn, low dry-stone walls, stacked wooden crates and oil drums, a dirt road with an old parked flatbed truck, pine trees along the edges; four mercenaries in mismatched olive and khaki gear crouch behind the stone walls at the lower left, five soldiers in grey uniforms and dark red berets hold the farmhouse at the upper right; the ground is laid out as a regular square grid of tiles; a turn-based squad tactics game battlefield with no interface panels',
  },
  {
    id: 'map', kind: 'map', aspect: '16:9', label: 'Map screen',
    text: 'a top-down campaign map of a mountain valley, ruled by thin lines into a regular grid five squares wide and four squares high; a river winds from the top edge to the lower right; three small towns of red-roofed houses, two mine workings cut into the hills, dark pine forests, pale farm fields, a marsh in the lower-right corner, three road checkpoints with barriers, a small tented landing camp in the lower-left corner and a walled star-shaped fort in the upper-right corner, dirt roads joining them all; the strategic map screen of a mercenary campaign game with no labels',
  },
];

export function promptFor(style, subject) {
  const look =
    (subject.kind === 'portrait' && style.portraitLook) ||
    (subject.kind === 'map' && style.mapLook) ||
    style.look;
  return `${subject.text}; ${look}; ${END}`;
}
