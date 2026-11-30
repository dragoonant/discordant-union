import { describe, expect, it } from 'vitest';
import { Bark, barkLine, MERCS } from '../src/data/mercs';

const voiced = import.meta.glob('../public/assets/voice/lines.json', { eager: true, import: 'default' }) as Record<string, string[]>;
const have = new Set(Object.values(voiced)[0] ?? []);

describe('spoken lines', () => {
  it('offers the recording with the name first, then the one without', () => {
    const vega = MERCS.find((m) => m.id === 'vega');
    const b = barkLine(vega, 'allyDown', 'Pike')!;
    expect(b.text).toBe('Pike is down. Keep your spacing.');
    expect(b.clips).toEqual(['vega-allyDown-0-pike', 'vega-allyDown-0']);
  });

  it.runIf(have.size > 0)('has a recording for every line a merc can come out with', () => {
    const missing: string[] = [];
    for (const m of MERCS) {
      const about: Partial<Record<Bark, string[]>> = { friendDown: m.spec.likes, friendKill: m.spec.likes, rivalDown: m.spec.dislikes };
      for (const [kind, lines] of Object.entries(m.lines) as [Bark, string[]][])
        lines.forEach((text, i) => {
          const key = `${m.id}-${kind}-${i}`;
          const needs = text.includes('{n}') && about[kind] ? about[kind]!.map((n) => `${key}-${n.toLowerCase()}`) : kind in about && !about[kind]?.length ? [] : [key];
          for (const k of needs) if (!have.has(k)) missing.push(k);
        });
    }
    expect(missing).toEqual([]);
  });
});
