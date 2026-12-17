/**
 * Category-to-child mapping matching Section 5 of the facility booking form.
 * Generic category keys are stripped whenever at least one specific child item
 * from that category is explicitly selected, preventing unselected parent wrappers
 * from appearing alongside specific items in emails and PDFs.
 */
export const REQUIREMENT_CATEGORY_CHILDREN: Record<string, readonly string[]> = {
  Microphone: ['Handheld Cordless Mic', 'Collar / Lapel Mic', 'Podium Gooseneck Mic'],
  'Audio System': [
    'Still Photography',
    'HD Video Recording',
    'Live Video Telecast',
    'Stage Return Monitors',
    'Recording',
  ],
  Projector: ['Stage HDMI Interface', 'Wireless Presentation Clicker', 'Dual Screen Display'],
  'Stage Lighting': ['Stage Focus Lights', 'Dignitary Stage Chairs', 'Podium Stand & Banner Frame'],
};

function parseRawRequirements(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return raw.map((item) => String(item ?? '').trim()).filter(Boolean);
  }
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === '[]' || trimmed.toLowerCase() === 'null') {
      return [];
    }
    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        return parsed.map((item) => String(item ?? '').trim()).filter(Boolean);
      }
    } catch {
      // Plain non-JSON string
    }
    return [trimmed];
  }
  return [];
}

/**
 * Normalizes and strictly filters requested special equipment/facilities so only
 * concrete, explicitly chosen items appear in persistence, emails, and PDF gate passes.
 */
export function normalizeSpecialRequirements(raw: unknown): string[] {
  const tokens = parseRawRequirements(raw);
  if (tokens.length === 0) return [];

  const lowerTokenSet = new Set(tokens.map((t) => t.toLowerCase()));
  const redundantParents = new Set<string>();

  for (const [parent, children] of Object.entries(REQUIREMENT_CATEGORY_CHILDREN)) {
    const hasSpecificChild = children.some((child) => lowerTokenSet.has(child.toLowerCase()));
    if (hasSpecificChild) {
      redundantParents.add(parent.toLowerCase());
    }
  }

  const normalized: string[] = [];
  const seen = new Set<string>();

  for (const token of tokens) {
    const lower = token.toLowerCase();
    // Drop bare 'Other' wrapper token and 'Other:' with blank detail
    if (lower === 'other' || /^other:\s*$/i.test(token)) continue;
    if (redundantParents.has(lower)) continue;
    if (seen.has(lower)) continue;

    seen.add(lower);
    normalized.push(token);
  }

  return normalized;
}
