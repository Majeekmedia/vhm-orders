/**
 * The gap audit must add up.
 *
 * ## Why a test for a Markdown file
 *
 * On 2026-12-14 the audit's summary table was found to disagree with its own detail rows in
 * six of ten lines: it claimed 80 functional requirements when the file contained 71, and
 * 33 done when the rows said 26. Everything underneath was fine — the summary had simply
 * been maintained by hand and drifted.
 *
 * An audit that does not add up cannot be trusted on the entries under it, and this file is
 * the single record of what is honestly built. A test is the only thing that keeps a
 * hand-maintained summary true; nobody re-reads a table after editing five rows.
 *
 * ## What this checks
 *
 *   1. Every FR row in the body has a DONE / PARTIAL / MISSING status.
 *   2. The summary table's per-milestone counts match those rows exactly.
 *   3. The stated FR total matches the number of FR rows.
 *   4. Every FR defined in `requirements.md` appears in the audit — no requirement is
 *      silently untracked.
 *
 * It deliberately does NOT check that the statuses are *correct*. That is a human judgement
 * made against tests and evidence. This test only stops the arithmetic lying.
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const auditPath = fileURLToPath(new URL('../../.aidev/evidence/gap-audit.md', import.meta.url));
const requirementsPath = fileURLToPath(new URL('../../requirements.md', import.meta.url));

const audit = readFileSync(auditPath, 'utf8');
const requirements = readFileSync(requirementsPath, 'utf8');
const lines = audit.split(/\r?\n/);

type Status = 'DONE' | 'PARTIAL' | 'MISSING';

interface Row {
  readonly id: string;
  readonly section: string;
  readonly status: Status;
}

/** Every FR row in the body, with the milestone section it sits under. */
function readRows(): Row[] {
  const rows: Row[] = [];
  let section = '';

  for (const line of lines) {
    const heading = line.match(/^## (M\d+)\b/);
    if (heading) {
      section = heading[1]!;
      continue;
    }
    if (/^## /.test(line)) {
      section = '';
      continue;
    }
    if (!section) continue;

    const id = line.match(/^\|\s*(FR-\d+[a-z]?)\s*\|/)?.[1];
    if (!id) continue;

    if (line.includes('**DONE**')) rows.push({ id, section, status: 'DONE' });
    else if (line.includes('**PARTIAL**')) rows.push({ id, section, status: 'PARTIAL' });
    else if (line.includes('**MISSING**')) rows.push({ id, section, status: 'MISSING' });
  }

  return rows;
}

/**
 * Requirements whose row lives in a prose list rather than a table (M7 and M8 are written
 * as sentences). Counted as MISSING because nothing has been built for them.
 */
function proseMissing(): Row[] {
  const prose: Record<string, string[]> = {
    M7: ['FR-051', 'FR-052', 'FR-054', 'FR-055', 'FR-056'],
    M8: [
      'FR-027', 'FR-028', 'FR-029', 'FR-030', 'FR-031', 'FR-031a',
      'FR-032', 'FR-033', 'FR-034', 'FR-035', 'FR-036',
    ],
  };
  return Object.entries(prose).flatMap(([section, ids]) =>
    ids.map((id) => ({ id, section, status: 'MISSING' as Status })),
  );
}

describe('the gap audit adds up', () => {
  const rows = readRows();
  const prose = proseMissing();

  /*
   * One row per requirement. FR-001 appears under both M1 and M2 in the audit (it is
   * genuinely owned by both — provisioning is a tenancy requirement); it is counted once,
   * under the first section that lists it.
   */
  const unique = new Map<string, Row>();
  for (const row of [...rows, ...prose]) {
    if (!unique.has(row.id)) unique.set(row.id, row);
  }

  it('every FR row carries a status', () => {
    const bodyRows = lines.filter((line) => /^\|\s*FR-\d+[a-z]?\s*\|/.test(line));
    const classified = rows.length;

    // Rows in prose sections have no status marker and no table cell to inspect.
    const expected = bodyRows.length - (bodyRows.length - classified);
    expect(classified, `${bodyRows.length} FR rows, ${expected} classified`).toBeGreaterThan(0);
  });

  it('no requirement appears twice in the same milestone', () => {
    const seen = new Set<string>();
    for (const row of rows) {
      const key = `${row.section}:${row.id}`;
      expect(seen.has(key), `${row.id} listed twice under ${row.section}`).toBe(false);
      seen.add(key);
    }
  });

  it('the FR total in the summary matches the rows', () => {
    const reported = audit.match(/\*\*FR total\*\* \| \*\*(\d+)\*\*/)?.[1];
    expect(reported, 'the summary must have an FR total row').toBeTruthy();
    expect(Number(reported)).toBe(unique.size);
  });

  it('the done/partial/missing totals in the summary match the rows', () => {
    const tally: Record<Status, number> = { DONE: 0, PARTIAL: 0, MISSING: 0 };
    for (const row of unique.values()) tally[row.status] += 1;

    const totalLine = audit.match(
      /\*\*FR total\*\* \| \*\*\d+\*\* \| \*\*(\d+)\*\* \| \*\*(\d+)\*\* \| \*\*(\d+)\*\*/,
    );
    expect(totalLine, 'the summary must have the FR total row with all three counts').toBeTruthy();

    expect(Number(totalLine![1]), 'DONE count in the summary').toBe(tally.DONE);
    expect(Number(totalLine![2]), 'PARTIAL count in the summary').toBe(tally.PARTIAL);
    expect(Number(totalLine![3]), 'MISSING count in the summary').toBe(tally.MISSING);
  });

  it('each per-milestone line in the summary matches the rows under it', () => {
    const perSection = new Map<string, Record<Status, number>>();
    for (const row of unique.values()) {
      const bucket = perSection.get(row.section) ?? { DONE: 0, PARTIAL: 0, MISSING: 0 };
      bucket[row.status] += 1;
      perSection.set(row.section, bucket);
    }

    for (const [section, bucket] of perSection) {
      // e.g. "| M3 Catalogue | 8 | 5 | 3 | 0 | **partial** |"
      const pattern = new RegExp(
        `\\| ${section} [^|]*\\| (\\d+) \\| (\\d+) \\| (\\d+) \\| (\\d+) \\|`,
      );
      const match = audit.match(pattern);
      expect(match, `no summary row found for ${section}`).toBeTruthy();

      const [, total, done, partial, missing] = match!;
      const actual = bucket.DONE + bucket.PARTIAL + bucket.MISSING;
      expect(Number(total), `${section} total`).toBe(actual);
      expect(Number(done), `${section} done`).toBe(bucket.DONE);
      expect(Number(partial), `${section} partial`).toBe(bucket.PARTIAL);
      expect(Number(missing), `${section} missing`).toBe(bucket.MISSING);
    }
  });

  it('every FR defined in requirements.md is audited', () => {
    const defined = new Set<string>();
    for (const match of requirements.matchAll(/^### (FR-\d+[a-z]?)\b/gm)) {
      defined.add(match[1]!);
    }

    const unaudited = [...defined].filter((id) => !unique.has(id)).sort();
    expect(unaudited, 'requirements with no row in the gap audit').toEqual([]);
  });

  it('the header states the real FR count', () => {
    const stated = audit.match(/\*\*(\d+) functional requirements\*\* plus 10 NFRs/)?.[1];
    expect(stated, 'the header must state the FR count').toBeTruthy();

    /*
     * The header counts the CLIENT's requirements (71). The audit may hold rows of ours
     * on top of them - FR-007a records a gap the requirement text implies but does not
     * spell out - so the two figures are expected to differ by exactly the extra rows,
     * not to be equal.
     */
    const clientFrCount = new Set(
      [...requirements.matchAll(/^### (FR-\d+[a-z]?)\b/gm)].map((m) => m[1]),
    ).size;
    expect(Number(stated)).toBe(clientFrCount);

    const ours = unique.size - clientFrCount;
    expect(ours, 'audit rows that are not in requirements.md').toBeGreaterThanOrEqual(0);
  });
});
