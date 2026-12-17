// Run against a freshly migrated database. No mutations are sent.
import assert from 'node:assert/strict';
import { readFile, writeFile } from 'node:fs/promises';

const path = new URL('../README.md', import.meta.url);
const endpoint = process.env.GRAPHQL_URL ?? 'http://localhost:3000/graphql';
const readme = await readFile(path, 'utf8');
const heading = '## Query results';
const start = readme.indexOf(heading);
assert.notEqual(start, -1, `Missing ${heading}`);
const sections = [
  heading,
  'Responses from the seeded database. The requested fields omit `monthlyStats.currency`, so two rows can show the same month. Include `currency` to distinguish them.',
];
for (const name of ['Alice', 'Bob', 'Charlie']) {
  const query = `query {
  user(name: "${name}") {
    name
    accounts {
      currency
      balance
      available
      transactions { amount createdAt }
    }
    monthlyStats { month income expense count }
  }
}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ query }),
    signal: AbortSignal.timeout(10000),
  });
  assert.ok(res.ok, `${name}: HTTP ${res.status}`);
  const json = await res.json();
  assert.ok(!json.errors, JSON.stringify(json.errors));
  assert.equal(json.data?.user?.name, name);
  sections.push(
    `### ${name}`,
    `\`\`\`graphql\n${query}\n\`\`\``,
    `\`\`\`json\n${JSON.stringify(json, null, 2)}\n\`\`\``,
  );
}
const result =
  readme.slice(0, start).replaceAll('\r\n', '\n') +
  sections.join('\n\n') +
  '\n';
if (process.argv.includes('--write')) await writeFile(path, result);
else
  assert.ok(
    readme.replaceAll('\r\n', '\n') === result,
    'README differs from the seeded API responses',
  );
console.log('Verified Query.user for Alice, Bob and Charlie');
