/**
 * Measure contrast for every colour pair the console design uses.
 *
 * ## Why measure rather than eyeball
 *
 * "Looks fine" is not evidence. The brief asks for good text contrast, and the design.md
 * rule is 4.5:1 for body text and 3:1 for non-text UI. This computes the WCAG contrast
 * ratio for each pair actually used, so a claim about accessibility can be checked.
 *
 * Alpha values are composited over the real backdrop before the ratio is taken, which is
 * the number a user actually sees.
 *
 * Usage:  node scripts/contrast-check.mjs
 */

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map((c) => c + c).join('')
    : clean;
  return [
    parseInt(full.slice(0, 2), 16),
    parseInt(full.slice(2, 4), 16),
    parseInt(full.slice(4, 6), 16),
  ];
}

/** Composite `fg` at `alpha` over an opaque `bg`. */
function composite(fgHex, alpha, bgHex) {
  const fg = hexToRgb(fgHex);
  const bg = hexToRgb(bgHex);
  return fg.map((c, i) => Math.round(c * alpha + bg[i] * (1 - alpha)));
}

function luminance([r, g, b]) {
  const channel = (value) => {
    const srgb = value / 255;
    return srgb <= 0.03928 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

function ratio(a, b) {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const WHITE = '#ffffff';
const PAGE = '#f4f7f9';
const DEEP_GREEN = '#0d2f21';
const SIDEBAR_ACTIVE = '#1c7a55';

const pairs = [
  // â”€â”€ On the console chrome â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  { name: 'white on deep green (header, sidebar)', fg: hexToRgb(WHITE), bg: hexToRgb(DEEP_GREEN) },
  { name: 'white on sidebar active (current page)', fg: hexToRgb(WHITE), bg: hexToRgb(SIDEBAR_ACTIVE) },
  { name: 'sidebar link at 0.82 over green', fg: composite(WHITE, 0.82, DEEP_GREEN), bg: hexToRgb(DEEP_GREEN) },
  // Was 0.45 (4.13:1, below AA for 10px text). Raised to 0.62: 6.47:1.
  { name: 'sidebar group label at 0.62 over green', fg: composite(WHITE, 0.62, DEEP_GREEN), bg: hexToRgb(DEEP_GREEN) },
  { name: 'gold eyebrow on deep green', fg: hexToRgb('#e8c65a'), bg: hexToRgb(DEEP_GREEN) },

  // â”€â”€ On cards â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  { name: 'primary text on white card', fg: hexToRgb('#172b3a'), bg: hexToRgb(WHITE) },
  { name: 'secondary text (#4d6473) on white card', fg: hexToRgb('#4d6473'), bg: hexToRgb(WHITE) },
  { name: 'subtle text (#667085) on white card', fg: hexToRgb('#667085'), bg: hexToRgb(WHITE) },
  { name: 'primary text on page background', fg: hexToRgb('#172b3a'), bg: hexToRgb(PAGE) },
  { name: 'subtle text on page background', fg: hexToRgb('#667085'), bg: hexToRgb(PAGE) },

  // â”€â”€ Actions â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  { name: 'emerald CTA white text', fg: hexToRgb(WHITE), bg: hexToRgb('#15803d') },
  { name: 'emerald CTA hover white text', fg: hexToRgb(WHITE), bg: hexToRgb('#116832') },
  { name: 'emerald link text on white', fg: hexToRgb('#15803d'), bg: hexToRgb(WHITE) },

  // â”€â”€ Icon tiles (non-text: 3:1) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  { name: 'icon green on its tint', fg: hexToRgb('#15803d'), bg: hexToRgb('#e9f7ee'), nonText: true },
  { name: 'icon blue on its tint', fg: hexToRgb('#1d4ed8'), bg: hexToRgb('#e8f1fd'), nonText: true },
  { name: 'icon amber on its tint', fg: hexToRgb('#b45309'), bg: hexToRgb('#fdf1de'), nonText: true },
  { name: 'icon violet on its tint', fg: hexToRgb('#6d28d9'), bg: hexToRgb('#f1ecfd'), nonText: true },
  { name: 'icon teal on its tint', fg: hexToRgb('#0e7490'), bg: hexToRgb('#e2f5f5'), nonText: true },
  { name: 'icon rose on its tint', fg: hexToRgb('#b3401f'), bg: hexToRgb('#fdeadf'), nonText: true },
  { name: 'icon slate on its tint', fg: hexToRgb('#3f5866'), bg: hexToRgb('#eef2f5'), nonText: true },

  // â”€â”€ State callouts â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  { name: 'warning text on warning bg', fg: hexToRgb('#7a5c07'), bg: hexToRgb('#fdf3d7') },
  { name: 'danger text on danger bg', fg: hexToRgb('#b42318'), bg: hexToRgb('#fef3f2') },

  // â”€â”€ Bottom tab bar â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  { name: 'inactive tab (#4d6473) on white', fg: hexToRgb('#4d6473'), bg: hexToRgb(WHITE) },
  { name: 'active tab emerald on white', fg: hexToRgb('#15803d'), bg: hexToRgb(WHITE) },

  // â”€â”€ Staff surfaces (order board, take order, tasks) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // The NEW ticket badge: white on the dark amber, and the ticket surface behind it.
  { name: 'NEW badge white on #b45309', fg: hexToRgb(WHITE), bg: hexToRgb('#b45309') },
  { name: 'NEW ticket text on warning bg', fg: hexToRgb('#172b3a'), bg: hexToRgb('#fdf3d7') },
  // Item note text on the ticket surface.
  { name: 'item note #b45309 on warning bg', fg: hexToRgb('#b45309'), bg: hexToRgb('#fdf3d7') },
  // A stage count badge and the primary Send button.
  { name: 'staff primary button white on emerald', fg: hexToRgb(WHITE), bg: hexToRgb('#15803d') },
  { name: 'staff primary button hover white on deep emerald', fg: hexToRgb(WHITE), bg: hexToRgb('#116832') },
  // Disabled send button: muted surface with white text - this is the one that can fail.
  { name: 'disabled Send button white on #667085', fg: hexToRgb(WHITE), bg: hexToRgb('#667085') },
  // Taken-order reference number on the success card.
  { name: 'success reference #14532d on success bg', fg: hexToRgb('#14532d'), bg: hexToRgb('#e9f7ee') },
  // Tick button glyph: white on the emerald tick.
  { name: 'ticket tick white on emerald', fg: hexToRgb(WHITE), bg: hexToRgb('#15803d') },
  // Offline strip text on its amber surface.
  { name: 'offline strip text on warning bg', fg: hexToRgb('#7a5c07'), bg: hexToRgb('#fdf3d7') },
  // Live strip text on its emerald surface.
  { name: 'live strip text on success bg', fg: hexToRgb('#15803d'), bg: hexToRgb('#e9f7ee') },
  // Select / option text on white.
  { name: 'staff input text on white', fg: hexToRgb('#172b3a'), bg: hexToRgb(WHITE) },
  { name: 'staff input placeholder-ish subtle on white', fg: hexToRgb('#667085'), bg: hexToRgb(WHITE) },
  // Reject / cancel label on the danger-tinted form.
  { name: 'staff danger label on danger bg', fg: hexToRgb('#b42318'), bg: hexToRgb('#fef3f2') },

  // â”€â”€ Platform admin (/admin) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  // The dark band: white text and the gold eyebrow over the green.
  { name: 'admin eyebrow gold on green band', fg: hexToRgb('#e8c65a'), bg: hexToRgb('#0d2f21') },
  { name: 'admin subtitle #cfdfe7 on green band', fg: hexToRgb('#cfdfe7'), bg: hexToRgb('#0d2f21') },
  { name: 'admin signed-in #9fb0bb on green band', fg: hexToRgb('#9fb0bb'), bg: hexToRgb('#0d2f21') },
  // Pills on the band (white text on transparent-over-green + a hover tint).
  { name: 'admin pill white on green band', fg: hexToRgb(WHITE), bg: hexToRgb('#0d2f21') },
  // Page text on the off-white admin page.
  { name: 'admin body text on page bg', fg: hexToRgb('#172b3a'), bg: hexToRgb('#f4f7f9') },
  { name: 'admin muted text on page bg', fg: hexToRgb('#4d6473'), bg: hexToRgb('#f4f7f9') },
  { name: 'admin subtle text on page bg', fg: hexToRgb('#667085'), bg: hexToRgb('#f4f7f9') },
  // Cards + chips.
  { name: 'admin text on white card', fg: hexToRgb('#172b3a'), bg: hexToRgb(WHITE) },
  { name: 'admin subtle text on white card', fg: hexToRgb('#667085'), bg: hexToRgb(WHITE) },
  { name: 'admin chip text #4d6473 on muted chip', fg: hexToRgb('#4d6473'), bg: hexToRgb('#f2f6f5') },
  { name: 'admin eyebrow emerald on page bg', fg: hexToRgb('#15803d'), bg: hexToRgb('#f4f7f9') },
  // Status pills (word + colour, so text must clear AA).
  { name: 'admin active pill on success bg', fg: hexToRgb('#15803d'), bg: hexToRgb('#e9f7ee') },
  { name: 'admin pending pill on warning bg', fg: hexToRgb('#7a5c07'), bg: hexToRgb('#fdf3d7') },
  { name: 'admin suspended pill on danger bg', fg: hexToRgb('#b42318'), bg: hexToRgb('#fef3f2') },
  { name: 'admin paid pill on success bg', fg: hexToRgb('#15803d'), bg: hexToRgb('#e9f7ee') },
  { name: 'admin failed pill on danger bg', fg: hexToRgb('#b42318'), bg: hexToRgb('#fef3f2') },
  // Buttons.
  { name: 'admin primary button white on emerald', fg: hexToRgb(WHITE), bg: hexToRgb('#15803d') },
  { name: 'admin primary hover white on deep emerald', fg: hexToRgb(WHITE), bg: hexToRgb('#116832') },
  { name: 'admin danger button on white card', fg: hexToRgb('#b42318'), bg: hexToRgb(WHITE) },
  { name: 'admin danger button on danger bg', fg: hexToRgb('#b42318'), bg: hexToRgb('#fef3f2') },
  // Dialog.
  { name: 'admin dialog body text on white', fg: hexToRgb('#172b3a'), bg: hexToRgb(WHITE) },
  { name: 'admin dialog muted text on white', fg: hexToRgb('#4d6473'), bg: hexToRgb(WHITE) },
  { name: 'admin dialog eyebrow danger on white', fg: hexToRgb('#b42318'), bg: hexToRgb(WHITE) },
  // Disabled confirm: the old white-on-#e5c4c0 was 1.62:1 (unreadable). Now danger
  // text on the danger tint, which clears AA like the rest of the surface.
  { name: 'admin disabled confirm danger text on danger bg', fg: hexToRgb('#b42318'), bg: hexToRgb('#fef3f2') },
  // Provision form bits.
  { name: 'admin prefix text on muted', fg: hexToRgb('#4d6473'), bg: hexToRgb('#f2f6f5') },
  { name: 'admin invite title emerald on white', fg: hexToRgb('#15803d'), bg: hexToRgb(WHITE) },

  // â”€â”€ Customer account (/account) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
  { name: 'account eyebrow gold on green band', fg: hexToRgb('#e8c65a'), bg: hexToRgb('#0d2f21') },
  { name: 'account subtitle #cfdfe7 on green band', fg: hexToRgb('#cfdfe7'), bg: hexToRgb('#0d2f21') },
  { name: 'account signed-in #9fb0bb on green band', fg: hexToRgb('#9fb0bb'), bg: hexToRgb('#0d2f21') },
  { name: 'account tab #cfdfe7 on green band', fg: hexToRgb('#cfdfe7'), bg: hexToRgb('#0d2f21') },
  { name: 'account pill white on green band', fg: hexToRgb(WHITE), bg: hexToRgb('#0d2f21') },
  { name: 'account body text on page bg', fg: hexToRgb('#172b3a'), bg: hexToRgb('#f4f7f9') },
  { name: 'account muted text on page bg', fg: hexToRgb('#4d6473'), bg: hexToRgb('#f4f7f9') },
  { name: 'account subtle text on page bg', fg: hexToRgb('#667085'), bg: hexToRgb('#f4f7f9') },
  { name: 'account text on white card', fg: hexToRgb('#172b3a'), bg: hexToRgb(WHITE) },
  { name: 'account subtle text on white card', fg: hexToRgb('#667085'), bg: hexToRgb(WHITE) },
  { name: 'account stat label subtle on white', fg: hexToRgb('#667085'), bg: hexToRgb(WHITE) },
  { name: 'account link emerald on white', fg: hexToRgb('#15803d'), bg: hexToRgb(WHITE) },
  { name: 'account primary button white on emerald', fg: hexToRgb(WHITE), bg: hexToRgb('#15803d') },
  { name: 'account primary button hover white on deep emerald', fg: hexToRgb(WHITE), bg: hexToRgb('#116832') },
  { name: 'account status success pill', fg: hexToRgb('#15803d'), bg: hexToRgb('#e9f7ee') },
  { name: 'account status warning pill', fg: hexToRgb('#7a5c07'), bg: hexToRgb('#fdf3d7') },
  { name: 'account status danger pill', fg: hexToRgb('#b42318'), bg: hexToRgb('#fef3f2') },
  { name: 'account status neutral pill', fg: hexToRgb('#4d6473'), bg: hexToRgb('#f2f6f5') },
  { name: 'account progress dot white on emerald', fg: hexToRgb(WHITE), bg: hexToRgb('#15803d') },
  { name: 'account row hover text on muted', fg: hexToRgb('#172b3a'), bg: hexToRgb('#f2f6f5') },

];

let failures = 0;
for (const pair of pairs) {
  const value = ratio(pair.fg, pair.bg);
  const threshold = pair.nonText === true ? 3 : 4.5;
  const pass = value >= threshold;
  if (!pass) failures += 1;
  console.log(
    `${pass ? 'PASS' : 'FAIL'}  ${value.toFixed(2)}:1  (min ${threshold})  ${pair.name}`,
  );
}

console.log(
  failures === 0
    ? '\nALL PAIRS PASS (WCAG AA for their text class)'
    : `\n${failures} PAIR(S) BELOW THRESHOLD`,
);
process.exit(failures === 0 ? 0 : 1);
