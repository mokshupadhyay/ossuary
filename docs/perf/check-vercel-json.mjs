// Validates each app's vercel.json against Vercel's published schema
// (https://openapi.vercel.sh/vercel.json) and checks the cache rules.
//
//   node docs/perf/check-vercel-json.mjs
//
// No dependencies: a small JSON Schema checker for the keywords these files
// reach (type, required, properties, additionalProperties, items, enum,
// maxItems, maxLength, minProperties, anyOf, oneOf, $ref). An unknown keyword
// on a path the files use fails loudly instead of passing silently.
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));
const schema = await (await fetch('https://openapi.vercel.sh/vercel.json')).json();

const HANDLED = new Set(['type', 'required', 'properties', 'additionalProperties', 'items', 'enum', 'maxItems', 'minItems', 'maxLength', 'minLength', 'minProperties', 'maxProperties', 'anyOf', 'oneOf', '$ref', 'description', 'default', 'examples', 'example', 'pattern', 'deprecated', 'title', '$schema', 'definitions', '$id']);

const typeOf = (v) => (Array.isArray(v) ? 'array' : v === null ? 'null' : Number.isInteger(v) ? 'integer' : typeof v);
const resolve = (ref) => ref.replace(/^#\//, '').split('/').reduce((o, k) => o[k], schema);

function check(s, v, path) {
  if (s === true || s === undefined) return [];
  if (s === false) return [`${path}: not allowed`];
  if (s.$ref) return check(resolve(s.$ref), v, path);
  for (const k of Object.keys(s)) if (!HANDLED.has(k)) return [`${path}: schema keyword "${k}" not supported by this checker`];
  const errs = [];
  if (s.type) {
    const types = [s.type].flat();
    const t = typeOf(v);
    if (!types.includes(t) && !(t === 'integer' && types.includes('number'))) return [`${path}: expected ${types.join('|')}, got ${t}`];
  }
  if (s.enum && !s.enum.includes(v)) errs.push(`${path}: ${JSON.stringify(v)} not in enum`);
  if (typeof v === 'string') {
    if (s.maxLength !== undefined && v.length > s.maxLength) errs.push(`${path}: too long`);
    if (s.minLength !== undefined && v.length < s.minLength) errs.push(`${path}: too short`);
    if (s.pattern && !new RegExp(s.pattern, 'u').test(v)) errs.push(`${path}: does not match ${s.pattern}`);
  }
  if (Array.isArray(v)) {
    if (s.maxItems !== undefined && v.length > s.maxItems) errs.push(`${path}: too many items`);
    if (s.minItems !== undefined && v.length < s.minItems) errs.push(`${path}: too few items`);
    if (s.items) v.forEach((x, i) => errs.push(...check(s.items, x, `${path}[${i}]`)));
  }
  if (typeOf(v) === 'object') {
    for (const r of s.required ?? []) if (!(r in v)) errs.push(`${path}: missing ${r}`);
    const keys = Object.keys(v);
    if (s.minProperties !== undefined && keys.length < s.minProperties) errs.push(`${path}: too few properties`);
    for (const k of keys) {
      if (s.properties && k in s.properties) errs.push(...check(s.properties[k], v[k], `${path}.${k}`));
      else if (s.additionalProperties === false) errs.push(`${path}: unknown property ${k}`);
      else if (typeof s.additionalProperties === 'object') errs.push(...check(s.additionalProperties, v[k], `${path}.${k}`));
    }
  }
  for (const [kw, need] of [['anyOf', (n) => n > 0], ['oneOf', (n) => n === 1]]) {
    if (!s[kw]) continue;
    const results = s[kw].map((b) => check(b, v, path));
    const ok = results.filter((r) => r.length === 0).length;
    if (!need(ok)) errs.push(`${path}: ${kw} matched ${ok} branches (${results.map((r) => r[0]).join(' / ')})`);
  }
  return errs;
}

let failed = false;
for (const app of readdirSync(`${root}apps`).filter((d) => !d.startsWith('.') && !d.startsWith('_'))) {
  const file = `${root}apps/${app}/vercel.json`;
  let config;
  try {
    config = JSON.parse(readFileSync(file, 'utf8'));
  } catch (e) {
    if (e.code === 'ENOENT') continue;
    throw e;
  }
  const errs = check(schema, config, 'vercel.json');
  const rule = (source) => config.headers?.find((h) => h.source === source)?.headers.find((x) => x.key.toLowerCase() === 'cache-control')?.value;
  if (rule('/assets/(.*)') !== 'public, max-age=31536000, immutable') errs.push('/assets/(.*) is not cached as immutable');
  for (const s of ['/', '/index.html']) if (!/max-age=0/.test(rule(s) ?? '') || !/must-revalidate/.test(rule(s) ?? '')) errs.push(`${s} is not revalidated`);
  console.log(`${app}/vercel.json: ${errs.length === 0 ? 'valid against the Vercel schema, cache rules as intended' : errs.join('; ')}`);
  failed ||= errs.length > 0;
}
process.exit(failed ? 1 : 0);
