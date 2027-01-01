// A requested offer is a service response, independent of optional news.
// Use both IDs and the owner so a delayed notice cannot announce different
// terms. Recheck the same availability rules for push and email retries.
export const offerSource = `
  FROM app.rider_notifications n
  JOIN app.standby_applications a ON a.id=n.target_id AND a.user_id=n.user_id
  JOIN app.standby_offers o ON o.id=n.source_id AND o.application_id=a.id
  JOIN app.users u ON u.id=n.user_id AND u.role='commuter' AND u.deleted_at IS NULL`;
export const openOffer = `
  WHERE n.kind='standby_offered' AND n.target_type='standby' AND n.read_at IS NULL
    AND n.created_at>clock_timestamp()-interval '24 hours'
    AND a.state='offered' AND o.state='offered' AND o.expires_at>clock_timestamp()
    AND o.terms IS NOT NULL AND o.purchase_id IS NULL
    AND NOT EXISTS (SELECT 1 FROM app.standby_offers prior
      WHERE prior.application_id=a.id AND prior.id<>o.id)`;
