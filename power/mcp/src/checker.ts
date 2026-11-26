/**
 * Heuristic, comment-aware, line-based money-code checker (design D5).
 * It is a fast first pass, not a proof: it reads text, not types or data flow.
 */
import { RULES_BY_ID, type RuleId } from './rules.js';
import { stripComments, type SourceLanguage } from './strip.js';

export interface Violation {
  rule: RuleId;
  /** 1-based line number in the original source. */
  line: number;
  /** Trimmed original source line, at most 200 characters. */
  excerpt: string;
  message: string;
  fix: string;
}

export interface CheckOptions {
  /** Used to pick SQL or TypeScript comment syntax and to spot webhook handlers. */
  filename?: string | null;
}

const MAX_EXCERPT = 200;

// ---------------------------------------------------------------- identifiers

/** Identifier parts that name money. */
const MONEY_PARTS = new Set([
  'amount', 'amounts', 'balance', 'balances', 'price', 'prices', 'total', 'totals', 'subtotal',
  'fee', 'fees', 'tip', 'tips', 'pot', 'pots', 'cents', 'usdc', 'payout', 'payouts', 'refund',
  'refunds', 'refunded', 'paid', 'paidout', 'captured', 'minor', 'wei', 'dollar', 'dollars',
]);
/** A last part that makes the identifier a label, a count or a measurement next to money, not money. */
const LABEL_SUFFIXES = new Set([
  'id', 'ids', 'key', 'keys', 'name', 'names', 'type', 'types', 'status', 'state', 'count', 'counts',
  'at', 'ref', 'refs', 'url', 'kind', 'code', 'asset', 'currency', 'index', 'idx', 'event', 'events',
  'label', 'labels', 'decimals', 'error', 'errors', 'jar', 'circle', 'button',
  'width', 'height', 'size', 'length', 'len', 'page', 'pages', 'px', 'ms', 'bps', 'percent', 'pct',
  'ratio', 'digits', 'rows', 'steps',
]);

/** Identifiers longer than this are not names a person wrote; they are never treated as money. */
export const MAX_IDENTIFIER_CHARS = 128;

const isUpper = (c: string) => c >= 'A' && c <= 'Z';
const isLowerOrDigit = (c: string) => (c >= 'a' && c <= 'z') || (c >= '0' && c <= '9');

/**
 * Splits camelCase, PascalCase, snake_case and kebab-case into lowercase parts,
 * in one pass with no regular expression (an earlier regex was quadratic on a
 * run of capitals). "USDCTotal" splits as "usdc", "total". Identifiers longer
 * than MAX_IDENTIFIER_CHARS give no parts.
 */
export function identifierParts(ident: string): string[] {
  if (ident.length > MAX_IDENTIFIER_CHARS) return [];
  const parts: string[] = [];
  let cur = '';
  for (let i = 0; i < ident.length; i++) {
    const c = ident[i]!;
    if (c === '_' || c === '-' || c === '$' || c === ' ' || c === '\t') {
      if (cur) parts.push(cur.toLowerCase());
      cur = '';
      continue;
    }
    if (cur && isUpper(c)) {
      const prev = ident[i - 1]!;
      const next = ident[i + 1] ?? '';
      if (isLowerOrDigit(prev) || (isUpper(prev) && next >= 'a' && next <= 'z')) {
        parts.push(cur.toLowerCase());
        cur = '';
      }
    }
    cur += c;
  }
  if (cur) parts.push(cur.toLowerCase());
  return parts;
}

export function isMoneyIdentifier(ident: string): boolean {
  const parts = identifierParts(ident);
  if (parts.length === 0 || LABEL_SUFFIXES.has(parts[parts.length - 1]!)) return false;
  // "paid" names money only as paid-out or as the last part (amountPaid); paidThisRound is a count.
  return parts.some((p, i) => MONEY_PARTS.has(p) && (p !== 'paid' || i === parts.length - 1 || parts[i + 1] === 'out'));
}

const IDENT = /[A-Za-z_$][\w$]*/g;
const hasMoneyIdentifier = (line: string): boolean => (line.match(IDENT) ?? []).some(isMoneyIdentifier);
/** Like hasMoneyIdentifier, but ignores the identifiers in `skip` (a callee's own name). */
const hasMoneyIdentifierBesides = (line: string, skip: ReadonlySet<string>): boolean =>
  (line.match(IDENT) ?? []).some((w) => !skip.has(w) && isMoneyIdentifier(w));

/** True when some match of `re` has a money identifier in capture group 1 (or 2). */
function matchesMoney(line: string, re: RegExp): boolean {
  const g = new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`);
  for (const m of line.matchAll(g)) {
    const ident = m[1] ?? m[2];
    if (ident !== undefined && isMoneyIdentifier(ident)) return true;
  }
  return false;
}

// ---------------------------------------------------------------- patterns

/**
 * An identifier captured in group `n`, matched atomically (lookahead + backreference)
 * and only at an identifier start, so a long identifier cannot cause backtracking.
 */
const id = (n: number): string => `(?<![\\w$])(?=([A-Za-z_$][\\w$]*))\\${n}`;
const ID = id(1);

// float-money
const TYPED_NUMBER = new RegExp(String.raw`${ID}\s*(?:\?\s*)?:\s*number\b`);
const FLOAT_OPS = [/\bparseFloat\s*\(/, /\.toFixed\s*\(/, /\bMath\.(?:round|floor|ceil|trunc)\s*\(/, /\bNumber\s*\(/, /(?<![\w.'"$`])\d+\.\d+(?![\w.])/];
/** Money multiplied or divided by a plain number literal (a bigint literal ends in n): `t.amount / 100`, `dollars * 100`. */
const FLOAT_ARITH = [
  new RegExp(String.raw`${ID}\s*[*/](?![*/=])\s*\d[\d_]*(?:\.\d+)?(?![\w.])`),
  new RegExp(String.raw`(?<![\w.$])\d[\d_]*(?:\.\d+)?(?![\w.])\s*[*/](?![*/=])\s*${ID}`),
];
const FLOAT_SQL_COLUMN = new RegExp(
  String.raw`"?${ID}"?\s+(?:real|float4|float8|float|double\s+precision|(?:decimal|numeric)\s*\(\s*\d+\s*,\s*[1-9]\d*\s*\))(?![\w])`,
  'i',
);
const FLOAT_DRIZZLE = new RegExp(String.raw`\b(?:real|doublePrecision|float)\s*\(\s*['"]${ID}['"]`);

// mutable-balance
const SET_KEYWORD = /\bSET\b/gi;
const SET_END = /\b(?:WHERE|FROM|RETURNING)\b|;|`/i;
const SET_TARGET = new RegExp(String.raw`^\s*(?:[\w"]+\.)?"?${ID}"?\s*=(?!=)`);
const DRIZZLE_SET = /\.set\s*\(\s*\{([^}]*)/;
const COMPOUND_ON_STATE = new RegExp(String.raw`(?:[\w$\])]\s*\.\s*${id(1)}|${id(2)}\s*\[[^\]]{0,200}\])\s*(?:\+\+|--|[+\-*/]=)`);
/** `obj.balance = obj.balance - amount` and `this.pot = this.pot + x`: group 2 is the field. */
const SELF_ASSIGN = new RegExp(String.raw`${id(1)}\s*\.\s*(?=([A-Za-z_$][\w$]*))\2\s*=(?!=)\s*\1\s*\.\s*\2(?![\w$])\s*[+\-*/]`, 'g');
/** Prisma: `{ balance: { increment: amount } }`. */
const PRISMA_ATOMIC = new RegExp(String.raw`${ID}\s*:\s*\{\s*(?:increment|decrement|multiply|divide)\s*:`);
/** knex: `.increment('balance', amount)`. */
const KNEX_ATOMIC = new RegExp(String.raw`\.\s*(?:increment|decrement)\s*\(\s*['"]${ID}['"]`);
const BALANCE_COLUMN_SQL = new RegExp(String.raw`"?${ID}"?\s+(?:bigint|integer|int|int8|numeric|decimal|real|float|double\s+precision|money)\b`, 'i');
const BALANCE_COLUMN_DRIZZLE = /\b(?:bigint|integer|numeric|decimal|real|doublePrecision)\s*\(\s*['"](\w+)['"]/;
const ENTRIES_MUTATION = /\bUPDATE\s+(?:ONLY\s+)?"?entries"?\s+SET\b|\bDELETE\s+FROM\s+(?:ONLY\s+)?"?entries"?(?![\w])|\.\s*(?:update|delete)\s*\(\s*entries\s*\)/i;

// missing-idempotency-key
/** Calls that always move money. */
const LEDGER_CALL = /\bpostTransaction\s*\(|\bINSERT\s+INTO\s+"?(?:entries|transactions|ledger\w*)"?(?![\w])|\.\s*insert\s*\(\s*(?:entries|transactions)\s*\)/;
/** Generic verbs: money only when the line also names money (`transfer(file)` in a drag-and-drop handler does not). */
const VERB_CALL = /(?<![\w$])(refund|payout|payOut|transfer|charge)\s*\(/;
const MONEY_FN_DEF = /\bfunction\s*\*?\s*(?:postTransaction|refund|payout|payOut|transfer|charge)\s*\(|^\s*(?:async\s+)?(?:postTransaction|refund|payout|payOut|transfer|charge)\s*\([^)]*\)\s*(?::[^={]*)?\{/;
const MENTIONS_IDEMPOTENCY = /idempoten/i;

// unverified-webhook
const BODY_READ = /\.\s*(?:json|text|arrayBuffer|formData)\s*\(\s*\)|\b(?:req|request)\.body\b/;
/** A call (not an import) of something that verifies a signature. */
const VERIFIER_CALL = /\b(?:verifyWebhook|createWebhookHandler|timingSafeEqual|verify\w*Signature|constructEvent)\s*\(/;
/** Route handlers that take a POST/PUT/PATCH body: Express-style, and Next.js-style exports. */
const ROUTE_HANDLER = /\b(?:app|router|server|fastify|api|routes?)\s*\.\s*(?:post|put|patch|all)\s*\(|\bexport\s+(?:async\s+)?function\s+(?:POST|PUT|PATCH)\b|\bexport\s+const\s+(?:POST|PUT|PATCH)\b/;
/** A route path that reads like a callback from a payment rail. */
const HOOK_PATH = /\.\s*(?:post|put|patch|all)\s*\(\s*['"`][^'"`\n]{0,200}(?:hook|callback|notif|ipn|event)/i;
/** A change of payment state: markPaid(...), setStatus('captured'), status: 'paid', or a ledger call. */
const PAYMENT_STATE_CHANGE =
  /\b(?:mark|set|record|update)\w*(?:paid|captured|refunded|settled|succeeded|failed|completed?|status)\s*\(|\bstatus\s*[:=](?!=)\s*['"](?:paid|captured|refunded|settled|succeeded|failed|completed?)['"]|\bpostTransaction\s*\(/i;
/** A signature-like word; `mac` only as a whole word. */
const SIG = String.raw`(?:[sS]ignature|[sS]ig(?![a-z])|[hH]mac|HMAC|[dD]igest|(?<![A-Za-z])[mM]ac(?![a-z]))`;
/** What may follow a signature word before the comparison: `['x-signature']`, `(body)`, `.toString('hex')`. */
const SIG_TAIL = String.raw`[\w$-]{0,64}(?:['"]?\]|\.\s*[\w$]{1,64}|\([^()\n]{0,200}\)){0,4}`;
const SIGNATURE_COMPARE = [
  new RegExp(String.raw`${SIG}${SIG_TAIL}\s*[!=]==?(?!=)\s*(?!undefined\b|null\b|''|""|0\b)\S`),
  new RegExp(String.raw`(?<![\w.'"\`])[!=]==?(?!=)\s*[\w.$\[\]'"\-]{0,200}${SIG}`),
];
const BENIGN_COMPARE = /\btypeof\b|\.length\b|\b(?:undefined|null)\s*[!=]==?/;

// write-outside-transaction
const WRITE = /\bINSERT\s+INTO\b|\bUPDATE\s+[\w".]+\s+SET\b|\bDELETE\s+FROM\b|\b(?:db|client|pool|conn)\s*\.\s*(?:insert|update|delete)\s*\(|\bpostTransaction\s*\(/i;
/** Opens a database transaction. */
const OPENS_TRANSACTION = /\.\s*transaction\s*\(|\bBEGIN\b|\bwithTransaction\s*\(/;
/** A write made on a transaction handle, or a postTransaction/refund given a caller transaction. */
const ON_TRANSACTION = /\b(?:tx|trx|callerTx|sp)\s*\.\s*(?:insert|update|delete|execute|query)\s*\(|,\s*(?:tx|trx|callerTx|sp)\s*\)/;

// refund-over-capture
const WRITE_ON_LINE = /\bINSERT\s+INTO\b|\bUPDATE\s+[\w".]+\s+SET\b|\bpostTransaction\s*\(|\.\s*insert\s*\(/i;
const REFUND_KIND = /\bkind\s*:\s*['"]refund['"]/;
const REFUND_CAP = /(?:captured|remaining|refundable)\w{0,64}\s*(?<![=-])[<>]=?|(?<![=-])[<>]=?\s*[\w.]{0,100}(?:captured|remaining|refundable)|RefundCapExceeded/i;

// ---------------------------------------------------------------- checker

/** Picks comment syntax from the file extension. */
export function languageFor(filename: string | null | undefined): SourceLanguage {
  return filename && /\.sql$/i.test(filename) ? 'sql' : 'ts';
}

/**
 * The top-level statement each line belongs to (design D5, amended by review
 * fix power 3): evidence that silences a rule (an idempotency key, a refund
 * cap, a verifier call, a transaction) only counts inside the same top-level
 * statement, which for most code is the enclosing top-level function. A new
 * statement starts at brace depth 0 after a line that ends in `;` or `}`.
 * Unbalanced braces make the rest of the file one statement, which only makes
 * the checker more lenient, never stricter.
 */
export function topLevelStatements(codeLines: readonly string[]): number[] {
  const ids: number[] = [];
  let depth = 0;
  let current = -1;
  let ended = true;
  for (const line of codeLines) {
    const trimmed = line.trim();
    if (trimmed !== '' && depth === 0 && ended) current++;
    ids.push(Math.max(current, 0));
    for (const ch of line) {
      if (ch === '{') depth++;
      else if (ch === '}') depth = Math.max(0, depth - 1);
    }
    if (trimmed !== '') ended = /[;}]$/.test(trimmed);
  }
  return ids;
}

const isFloatMoney = (line: string, code: string, lang: SourceLanguage): boolean =>
  matchesMoney(line, FLOAT_SQL_COLUMN) ||
  (lang === 'ts' &&
    (matchesMoney(code, TYPED_NUMBER) ||
      matchesMoney(line, FLOAT_DRIZZLE) ||
      FLOAT_ARITH.some((re) => matchesMoney(code, re)) ||
      (hasMoneyIdentifier(code) && FLOAT_OPS.some((re) => re.test(code)))));

const isBalanceName = (name: string): boolean => identifierParts(name).some((p) => p === 'balance' || p === 'balances');

/**
 * True when any assignment in a SQL SET list on this line targets money (every column, not only the first).
 * Each SET list ends at the next SET (or WHERE/FROM/RETURNING/;/`), so the lists partition the line and the
 * scan stays linear however many SETs there are.
 */
function setsMoneyColumn(line: string): boolean {
  const starts = [...line.matchAll(SET_KEYWORD)].map((m) => ({ from: m.index + m[0].length, at: m.index }));
  for (const [k, { from }] of starts.entries()) {
    let rest = line.slice(from, k + 1 < starts.length ? starts[k + 1]!.at : line.length);
    const end = SET_END.exec(rest);
    if (end) rest = rest.slice(0, end.index);
    let depth = 0;
    let piece = '';
    const pieces: string[] = [];
    for (const ch of rest) {
      if (ch === '(') depth++;
      else if (ch === ')') depth = Math.max(0, depth - 1);
      if (ch === ',' && depth === 0) {
        pieces.push(piece);
        piece = '';
      } else piece += ch;
    }
    pieces.push(piece);
    if (pieces.some((p) => matchesMoney(p, SET_TARGET))) return true;
  }
  return false;
}

function selfAssignsMoney(code: string): boolean {
  for (const m of code.matchAll(SELF_ASSIGN)) if (isMoneyIdentifier(m[2]!)) return true;
  return false;
}

function isMutableBalance(line: string, code: string, lang: SourceLanguage): boolean {
  if (setsMoneyColumn(line) || ENTRIES_MUTATION.test(line)) return true;
  const drizzleSet = DRIZZLE_SET.exec(code);
  if (drizzleSet && [...drizzleSet[1]!.matchAll(new RegExp(String.raw`${ID}\s*:`, 'g'))].some((m) => isMoneyIdentifier(m[1]!))) return true;
  if (lang === 'ts') {
    if (matchesMoney(code, COMPOUND_ON_STATE) || selfAssignsMoney(code)) return true;
    if (matchesMoney(code, PRISMA_ATOMIC) || matchesMoney(line, KNEX_ATOMIC)) return true;
  }
  const sqlCol = BALANCE_COLUMN_SQL.exec(line);
  if (sqlCol && isBalanceName(sqlCol[1]!) && !/\bAS\b|\bSELECT\b|\bsum\s*\(/i.test(line)) return true;
  const drizzleCol = BALANCE_COLUMN_DRIZZLE.exec(line);
  return drizzleCol !== null && isBalanceName(drizzleCol[1]!);
}

const isSignatureCompare = (line: string): boolean =>
  SIGNATURE_COMPARE.some((re) => re.test(line)) && !BENIGN_COMPARE.test(line) && !/timingSafeEqual/.test(line);

/** A money-moving call on this line: always for ledger calls, for generic verbs only with money named on the line. */
function isMoneyCall(line: string, code: string): boolean {
  if (MONEY_FN_DEF.test(code)) return false;
  if (LEDGER_CALL.test(line)) return true;
  const verb = VERB_CALL.exec(code);
  return verb !== null && hasMoneyIdentifierBesides(code, new Set([verb[1]!]));
}

/** Checks one source text. Deterministic; sorted by line, then rule id; one violation per (line, rule). */
export function checkSource(src: string, options: CheckOptions = {}): Violation[] {
  const filename = options.filename ?? null;
  const lang = languageFor(filename);
  const originalLines = src.split('\n');
  const stripped = stripComments(src, lang);
  /** Comments blanked; strings and templates kept (SQL lives in them). */
  const lines = stripped.split('\n');
  /** Comments and '…'/"…" string contents blanked: where evidence is read from. */
  const codeLines = stripComments(src, lang, { blankStrings: true }).split('\n');
  const statementOf = topLevelStatements(codeLines);

  const found = new Map<string, Violation>();
  const report = (rule: RuleId, index: number): void => {
    const key = `${index}:${rule}`;
    if (found.has(key)) return;
    const r = RULES_BY_ID.get(rule)!;
    const excerpt = (originalLines[index] ?? '').trim().slice(0, MAX_EXCERPT);
    found.set(key, { rule, line: index + 1, excerpt, message: r.message, fix: r.fix });
  };

  // Per top-level statement: its lines joined, in both views.
  const statements = new Map<number, { code: string; text: string; lines: number[] }>();
  lines.forEach((line, i) => {
    if (!/\S/.test(line)) return;
    const s = statementOf[i]!;
    const st = statements.get(s) ?? { code: '', text: '', lines: [] };
    st.code += `${codeLines[i]}\n`;
    st.text += `${line}\n`;
    st.lines.push(i);
    statements.set(s, st);
  });
  const statementAt = (i: number) => statements.get(statementOf[i]!)!;

  // Webhook handlers: statements that read a request body, in a file about webhooks or as a rail-callback route.
  const webhookFile = /webhook/i.test(stripped) || /webhook/i.test(filename ?? '');
  const isHandler = (st: { code: string; text: string }) =>
    BODY_READ.test(st.code) &&
    (webhookFile || (ROUTE_HANDLER.test(st.text) && (HOOK_PATH.test(st.text) || PAYMENT_STATE_CHANGE.test(st.text))));
  const handlers = new Set([...statements].filter(([, st]) => isHandler(st)).map(([k]) => k));
  // A verifier called in setup code (a statement that is not itself a handler) covers every handler.
  const setupVerifies = [...statements].some(([k, st]) => !handlers.has(k) && VERIFIER_CALL.test(st.code));

  // Lines with nothing but whitespace after stripping comments cannot match any rule.
  const blank = lines.map((l) => !/\S/.test(l));

  lines.forEach((line, i) => {
    if (blank[i]) return;
    const code = codeLines[i]!;
    if (isFloatMoney(line, code, lang)) report('float-money', i);
    if (isMutableBalance(line, code, lang)) report('mutable-balance', i);
    if (lang === 'ts' && isSignatureCompare(line)) report('unverified-webhook', i);
  });

  // missing-idempotency-key: every money call whose statement never names an idempotency key in code.
  lines.forEach((line, i) => {
    if (blank[i] || handlers.has(statementOf[i]!) || !isMoneyCall(line, codeLines[i]!)) return;
    if (!MENTIONS_IDEMPOTENCY.test(statementAt(i).code)) report('missing-idempotency-key', i);
  });

  // unverified-webhook: the first body read of each handler that calls no verifier.
  for (const k of handlers) {
    const st = statements.get(k)!;
    if (setupVerifies || VERIFIER_CALL.test(st.code)) continue;
    const i = st.lines.find((j) => BODY_READ.test(codeLines[j]!));
    if (i !== undefined) report('unverified-webhook', i);
  }

  // write-outside-transaction: the second write, file-wide, that is neither on a transaction
  // handle nor in a statement that opens a transaction.
  const loose = lines.flatMap((l, i) =>
    !blank[i] &&
    WRITE.test(l) && !MONEY_FN_DEF.test(codeLines[i]!) && !ON_TRANSACTION.test(codeLines[i]!) && !OPENS_TRANSACTION.test(statementAt(i).text)
      ? [i]
      : [],
  );
  if (loose.length >= 2) report('write-outside-transaction', loose[1]!);

  // refund-over-capture: the first refund write in each statement that never compares against a cap.
  const capped = new Map<number, boolean>();
  lines.forEach((line, i) => {
    if (blank[i]) return;
    if (!(REFUND_KIND.test(line) || (/refund/i.test(codeLines[i]!) && WRITE_ON_LINE.test(line)))) return;
    const s = statementOf[i]!;
    if (!capped.has(s)) capped.set(s, REFUND_CAP.test(statementAt(i).code));
    if (!capped.get(s)) {
      report('refund-over-capture', i);
      capped.set(s, true); // one per statement
    }
  });

  return [...found.values()].sort((a, b) => a.line - b.line || (a.rule < b.rule ? -1 : a.rule > b.rule ? 1 : 0));
}

/** Counts violations per rule. */
export function summarize(violations: readonly Violation[]): { total: number; byRule: Partial<Record<RuleId, number>> } {
  const byRule: Partial<Record<RuleId, number>> = {};
  for (const v of violations) byRule[v.rule] = (byRule[v.rule] ?? 0) + 1;
  return { total: violations.length, byRule };
}
