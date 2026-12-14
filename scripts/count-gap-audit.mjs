/**
 * Count the gap audit's own rows and compare them with its summary table.
 *
 * Written because the summary table was found to disagree with the detail rows it
 * summarises (2026-12-14). A summary that is maintained by hand drifts; this prints the
 * numbers straight from the rows so the table can be corrected from evidence rather than
 * from memory.
 *
 * Read-only. Run with: node scripts/count-gap-audit.mjs
 */

import { readFileSync } from 'node:fs';

const text = readFileSync('.aidev/evidence/gap-audit.md', 'utf8');
const lines = text.split(/\r?\n/);

let section = '';
const byId = new Map();

for (const line of lines) {
  const heading = line.match(/^## (M\d+)\b/);
  if (heading) {
    section = heading[1];
    continue;
  }
  if (/^## /.test(line)) {
    section = '';
    continue;
  }
  if (!section) continue;

  const row = line.match(/^\|\s*([A-Z]+-\d+[a-z]?)\s*\|/);
  if (!row) continue;

  const status = /\*\*DONE\*\*/.test(line)
    ? 'DONE'
    : /\*\*PARTIAL\*\*/.test(line)
      ? 'PARTIAL'
      : /\*\*MISSING\*\*/.test(line)
        ? 'MISSING'
        : null;

  if (!status) continue;

  const id = row[1];
  const entry = byId.get(id) ?? { status, sections: new Set() };
  entry.sections.add(section);
  byId.set(id, entry);
}

// M7 and M8 list their requirements as prose, not table rows.
const PROSE_IDS = {
  M7: ['FR-051', 'FR-052', 'FR-054', 'FR-055', 'FR-056'],
  M8: [
    'FR-027', 'FR-028', 'FR-029', 'FR-030', 'FR-031', 'FR-031a',
    'FR-032', 'FR-033', 'FR-034', 'FR-035', 'FR-036',
  ],
};
for (const [sec, ids] of Object.entries(PROSE_IDS)) {
  for (const id of ids) {
    const entry = byId.get(id) ?? { status: 'MISSING', sections: new Set() };
    entry.sections.add(sec);
    byId.set(id, entry);
  }
}

// NFR-001..010 are audited in their own table at the end of the file.
const NFR_STATUS = new Map();
for (const line of lines) {
  const row = line.match(/^\|\s*(NFR-\d+)\s*\|/);
  if (!row) continue;
  if (/\*\*DONE\*\*/.test(line)) NFR_STATUS.set(row[1], 'DONE');
  else if (/\*\*PARTIAL\*\*/.test(line)) NFR_STATUS.set(row[1], 'PARTIAL');
  else if (/\*\*NOT STARTED\*\*/.test(line)) NFR_STATUS.set(row[1], 'MISSING');
}

const frIds = [...byId.keys()].filter((id) => id.startsWith('FR-')).sort();

// First section listed wins, so a requirement counted once.
const perSection = new Map();
for (const id of frIds) {
  const entry = byId.get(id);
  const owner = [...entry.sections].sort()[0];
  const bucket = perSection.get(owner) ?? { DONE: 0, PARTIAL: 0, MISSING: 0, total: 0 };
  bucket[entry.status] += 1;
  bucket.total += 1;
  perSection.set(owner, bucket);
}

// NFR rows also appear inside milestone sections; count them per section too so a
// section heading like "M1 3/3" can be checked against the rows beneath it.
const perSectionAll = new Map();
for (const [id, entry] of byId) {
  const owner = [...entry.sections].sort()[0];
  const bucket = perSectionAll.get(owner) ?? { DONE: 0, PARTIAL: 0, MISSING: 0, total: 0 };
  bucket[entry.status] += 1;
  bucket.total += 1;
  perSectionAll.set(owner, bucket);
}

console.log('--- FR requirements by milestone (first-listed owner) ---');
let totals = { DONE: 0, PARTIAL: 0, MISSING: 0, total: 0 };
for (const sec of [...perSection.keys()].sort()) {
  const b = perSection.get(sec);
  console.log(
    `${sec.padEnd(4)} done=${String(b.DONE).padStart(2)} partial=${String(b.PARTIAL).padStart(2)} missing=${String(b.MISSING).padStart(2)} total=${String(b.total).padStart(2)}`,
  );
  totals = {
    DONE: totals.DONE + b.DONE,
    PARTIAL: totals.PARTIAL + b.PARTIAL,
    MISSING: totals.MISSING + b.MISSING,
    total: totals.total + b.total,
  };
}
console.log(`${'ALL'.padEnd(4)} done=${String(totals.DONE).padStart(2)} partial=${String(totals.PARTIAL).padStart(2)} missing=${String(totals.MISSING).padStart(2)} total=${String(totals.total).padStart(2)}`);
console.log(`unique FR ids: ${frIds.length}`);

console.log('\n--- FR + NFR rows per milestone (what the section headings imply) ---');
for (const sec of [...perSectionAll.keys()].sort()) {
  const b = perSectionAll.get(sec);
  console.log(
    `${sec.padEnd(4)} done=${String(b.DONE).padStart(2)} partial=${String(b.PARTIAL).padStart(2)} missing=${String(b.MISSING).padStart(2)} total=${String(b.total).padStart(2)}`,
  );
}

const nfrTally = { DONE: 0, PARTIAL: 0, MISSING: 0 };
for (const s of NFR_STATUS.values()) nfrTally[s] += 1;
console.log(`\nNFRs audited: ${NFR_STATUS.size} -> DONE=${nfrTally.DONE} PARTIAL=${nfrTally.PARTIAL} MISSING=${nfrTally.MISSING}`);

const duplicates = [...byId.entries()]
  .filter(([, entry]) => entry.sections.size > 1)
  .map(([id, entry]) => `${id} (${[...entry.sections].sort().join(', ')})`);
if (duplicates.length > 0) {
  console.log(`\nlisted under more than one milestone:\n  ${duplicates.join('\n  ')}`);
}
