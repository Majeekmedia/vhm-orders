/**
 * Cross-check: every FR in `requirements.md` should appear in the gap audit.
 *
 * Written 2026-12-14 when the audit's summary was found to disagree with its own rows.
 * A requirement with no audit row is a requirement nobody is tracking — the exact thing
 * the audit exists to prevent.
 *
 * Read-only. Run with: node scripts/count-requirements.mjs
 */

import { readFileSync } from 'node:fs';

const reqText = readFileSync('requirements.md', 'utf8');
const auditText = readFileSync('.aidev/evidence/gap-audit.md', 'utf8');

const reqIds = new Set();
for (const m of reqText.matchAll(/^### (FR-\d+[a-z]?)\b/gm)) reqIds.add(m[1]);

const auditIds = new Set();
for (const m of auditText.matchAll(/\b(FR-\d+[a-z]?)\b/g)) auditIds.add(m[1]);

const missingFromAudit = [...reqIds].filter((id) => !auditIds.has(id)).sort();
const inAuditNotInReq = [...auditIds].filter((id) => !reqIds.has(id)).sort();

console.log(`FRs defined in requirements.md: ${reqIds.size}`);
console.log(`FRs mentioned in gap-audit.md: ${auditIds.size}`);

if (missingFromAudit.length > 0) {
  console.log(`\nDEFINED BUT NOT AUDITED (${missingFromAudit.length}):`);
  for (const id of missingFromAudit) console.log(`  ${id}`);
}

if (inAuditNotInReq.length > 0) {
  console.log(`\nIn the audit but not in requirements.md (${inAuditNotInReq.length}):`);
  for (const id of inAuditNotInReq) console.log(`  ${id}`);
}
