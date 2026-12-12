// Deploys firestore.rules and the single-field index settings in firestore.indexes.json.
// Run by .github/workflows/firebase.yml with GOOGLE_APPLICATION_CREDENTIALS pointing at a service-account key.
import { readFileSync } from 'node:fs';
import { initializeApp, applicationDefault } from 'firebase-admin/app';
import { getSecurityRules } from 'firebase-admin/security-rules';

const PROJECT = 'al-sharq-youth';
const root = new URL('..', import.meta.url);
const app = initializeApp({ credential: applicationDefault(), projectId: PROJECT });

// 1. Security rules
const source = readFileSync(new URL('firestore.rules', root), 'utf8');
const ruleset = await getSecurityRules(app).releaseFirestoreRulesetFromSource(source);
console.log('Rules released:', ruleset.name);

// 2. Single-field index settings (collection-group indexes and exemptions for large fields)
const { fieldOverrides = [] } = JSON.parse(readFileSync(new URL('firestore.indexes.json', root), 'utf8'));
const token = (await app.options.credential.getAccessToken()).access_token;
let failed = 0;
for (const o of fieldOverrides) {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/collectionGroups/${o.collectionGroup}/fields/${o.fieldPath}?updateMask=indexConfig`;
  const body = { indexConfig: { indexes: o.indexes.map(i => ({ queryScope: i.queryScope, fields: [{ fieldPath: o.fieldPath, order: i.order }] })) } };
  const res = await fetch(url, { method: 'PATCH', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const text = await res.text();
  if (res.ok) console.log(`Index settings for ${o.collectionGroup}.${o.fieldPath}: submitted`);
  else { failed++; console.error(`Index settings for ${o.collectionGroup}.${o.fieldPath} failed (${res.status}): ${text.slice(0, 300)}`); }
}
if (failed) {
  // The app still works without these indexes (it falls back to slower lookups), so this is a warning.
  console.log(`::warning::${failed} index setting(s) could not be applied. Give the service account the "Cloud Datastore Index Admin" role, then re-run this workflow.`);
}
console.log('Done.');
