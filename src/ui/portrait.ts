import type { MercDef } from '../data/mercs';

/** Mercs with a rendered portrait in `assets/portraits/`. Anyone else, the player included, gets the drawn bust. */
const PHOTOS = new Set(['vega', 'brick', 'okafor', 'wren', 'sable', 'rook', 'mags', 'pike', 'nela']);
const BASE = `${import.meta.env.BASE_URL}assets/portraits/`;

/**
 * A merc's face. The rendered portrait is laid over the small drawn bust inside the same SVG, so every
 * size rule written for the bust still applies and a missing file simply leaves the drawing showing.
 */
export function portrait(m: Pick<MercDef, 'look' | 'color' | 'fullName'> & { id?: string }): string {
  const photo = m.id && PHOTOS.has(m.id)
    ? `<clipPath id="pc-${m.id}"><rect width="64" height="64" rx="8"/></clipPath><g clip-path="url(#pc-${m.id})"><image href="${BASE}${m.id}.jpg" width="64" height="64" preserveAspectRatio="xMidYMid slice"/><rect y="60" width="64" height="4" fill="${m.color}"/></g>`
    : '';
  const { skin, hair, style, beard, scar } = m.look;
  const hairShape: Record<typeof style, string> = {
    short: `<path d="M19 27c-2-14 6-20 13-20s15 6 13 20c-2-7-5-10-13-10s-11 3-13 10z" fill="${hair}"/>`,
    grey: `<path d="M19 28c-2-13 5-19 13-19s15 6 13 19c-2-6-5-8-13-8s-11 2-13 8z" fill="${hair}"/>`,
    long: `<path d="M17 44c-4-22 3-37 15-37s19 15 15 37c-1-12-2-25-15-25s-14 13-15 25z" fill="${hair}"/>`,
    bun: `<circle cx="32" cy="7" r="6" fill="${hair}"/><path d="M19 27c-2-13 5-18 13-18s15 5 13 18c-2-7-5-9-13-9s-11 2-13 9z" fill="${hair}"/>`,
    bald: '',
    cap: `<path d="M18 22c0-9 6-14 14-14s14 5 14 14z" fill="${hair}"/><rect x="16" y="21" width="34" height="4" rx="2" fill="#23262b"/>`,
  };
  return `<svg viewBox="0 0 64 64" width="64" height="64" role="img" aria-label="${m.fullName.replace(/[&<>"]/g, '')}">
    <rect width="64" height="64" rx="8" fill="#232b22"/>
    <path d="M8 64c0-13 10-19 24-19s24 6 24 19z" fill="${m.color}"/>
    <path d="M22 50l10 8 10-8-4-5H26z" fill="rgba(0,0,0,0.25)"/>
    <rect x="27" y="38" width="10" height="10" rx="3" fill="${skin}"/>
    <ellipse cx="32" cy="27" rx="12.5" ry="14.5" fill="${skin}"/>
    ${beard ? `<path d="M20.5 30c1 11 6 13 11.500 13s10.500-2 11.500-13c-3 5-7 6-11.500 6s-8.500-1-11.500-6z" fill="${hair}" opacity="0.9"/>` : ''}
    ${hairShape[style]}
    <circle cx="27" cy="27" r="1.600" fill="#1c1a18"/><circle cx="37" cy="27" r="1.600" fill="#1c1a18"/>
    <path d="M28 35q4 2 8 0" stroke="#3a2a22" stroke-width="1.400" fill="none" stroke-linecap="round"/>
    ${scar ? '<path d="M39 20l3 10" stroke="#a8554a" stroke-width="1.300" stroke-linecap="round"/>' : ''}
    ${photo}
  </svg>`;
}
