import type { PoolClient } from 'pg';

// The caller holds the rider lock and issues the new offer in this transaction.
// Closing the application keeps old clients from accepting a price they never saw.
export async function retireExpiredOffer(
  c: PoolClient,
  userId: string,
  actorId: string,
  applicationId?: string,
): Promise<string | undefined> {
  const expired = (
    await c.query(
      `SELECT a.id, o.id AS offer_id
       FROM app.standby_applications a JOIN app.standby_offers o ON o.application_id=a.id
       WHERE a.user_id=$1 AND ($2::uuid IS NULL OR a.id=$2) AND a.state='offered'
         AND o.state='offered' AND o.expires_at<=clock_timestamp()
         AND o.purchase_id IS NULL AND o.acceptance_key_hash IS NULL
         AND NOT EXISTS (SELECT 1 FROM app.purchases p WHERE p.offer_id=o.id)
       FOR UPDATE OF a,o`,
      [userId, applicationId ?? null],
    )
  ).rows[0];
  if (!expired) return;
  await c.query("UPDATE app.standby_offers SET state='cancelled' WHERE id=$1", [expired.offer_id]);
  await c.query(
    "UPDATE app.standby_applications SET state='withdrawn',updated_at=clock_timestamp() WHERE id=$1",
    [expired.id],
  );
  await c.query(
    `INSERT INTO app.standby_events(application_id,actor_user_id,action,offer_id,reason)
     VALUES ($1,$2,'withdraw_offer',$3,'Replaced expired offer')`,
    [expired.id, actorId, expired.offer_id],
  );
  return expired.offer_id;
}
