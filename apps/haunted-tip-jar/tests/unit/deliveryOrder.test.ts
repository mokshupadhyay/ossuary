import { sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { openDatabase, type AppDb, type Db } from '../../src/db';
import { deliveries } from '../../src/readModel';
import { bareJar } from '../helpers';

/*
 * Review finding apps 1: the delivery log was ordered by its text alias
 * (`seq::text AS seq … ORDER BY seq DESC`), so "99" sorted above "100" and
 * the newest rows fell out of the 20-row list once there were 100 deliveries.
 */

let app: AppDb;
let db: Db;
beforeAll(async () => {
  app = await openDatabase();
  db = app.db;
});
afterAll(async () => {
  await app.close();
});

describe('delivery log order', () => {
  it('with 150 deliveries, the 20 newest come back newest first, in numeric order', async () => {
    const jar = await bareJar(db);
    for (let i = 1; i <= 150; i++) {
      await db.execute(sql`
        INSERT INTO tipjar_deliveries (jar_id, event_id, type, attempt, mode, status, outcome)
        VALUES (${jar.id}, ${`evt_${String(i).padStart(3, '0')}`}, 'payment.captured', 1, 'normal', 200, 'applied')`);
    }
    const rows = await deliveries(db, jar, 20);
    expect(rows.map((r) => r.eventId)).toEqual(Array.from({ length: 20 }, (_, k) => `evt_${String(150 - k).padStart(3, '0')}`));
    const seqs = rows.map((r) => BigInt(r.seq));
    for (let k = 1; k < seqs.length; k++) expect(seqs[k - 1]! > seqs[k]!).toBe(true);
  });
});
