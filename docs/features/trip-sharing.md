# Commuter trip sharing and driver contact

Home has four actions: Pickup info, Call driver, Share trip and Support. The boarding pass stays a separate journey action. No security PIN, biometric or two-step settings are added by this change.

## Sharing

A rider can create an invitation for their own confirmed, funded upcoming or active reservation, even before a bus is assigned. Sharing never reserves another seat. The native share sheet sends an invitation URL under the configured `OPS_ORIGIN` at `/shared-trip/#share=…`. Its random secret stays in the fragment and the receiving page removes it before making requests. The database stores a digest and purpose-separated encrypted copy; logs never include request bodies.

Recipients sign in with their Trotxi commuter phone/password account, accept current terms when needed, and request access. New users create their account in the existing commuter app first. Each account needs the rider's explicit approval. Pending and declined recipients receive no route, vehicle, ETA or location. The rider can decline a request, remove one recipient or stop sharing with everyone. There are at most 25 accounts per invitation, and a terminal request cannot reactivate itself.

Approved reads recheck the recipient session, consent, rider account, reservation, funding, restrictions and journey state before consulting the bounded live cache. The result contains the route, pickup/drop-off, bus and latest bus fix, not rider GPS, raw traces, boarding QR/PIN, payment data, manifest or driver phone. The invitation expires no later than 24 hours after departure or seven days after creation. Cancellation, loss of confirmation, no-show, account erasure, trip completion and reaching a boarded rider's drop-off revoke it and scrub the secret. Expired secrets are also scrubbed by existing GPS maintenance.

The web recipient view is deployed with Ops but loads independently of Ops authentication. Its session storage and commuter web metadata are separate. Web admission is limited to sharing, sign-in/session, account/terms and published geometry reads. It grants no Ops role or payment capability. Production's closed Ops launch page must be replaced by the reviewed application deployment before production sharing links can work.

Pending and unstarted journeys use manual status checks. Active views refresh with jitter, pause while hidden or covered, and preserve the current view during a successful background refresh. A failed permission check clears journey details. Server Retry-After is a lower bound. The mobile view uses the existing 15-second live and 30-second stale/awaiting-fix policy.

## Driver contact

Only the owner of a current confirmed, funded reservation can obtain the assigned driver's contact. It requires an active, unarchived driver account and credentials and becomes available within 48 hours of departure. The app confirms before opening the dialler and checks the assignment again after that confirmation. Contact is unavailable after the journey ends. It is never included in a recipient's shared trip.

## Notifications and deployment

Updated clients opt in with `includeSharing=true`; older installed clients keep their known inbox kinds. Sharing request, approval, decline and revocation records appear in the account-owned inbox and trigger generic push hints through the existing queue. Notices are materialized from durable consent state inside recipient-owned transactions, avoiding cross-user foreign-key lock inversions against erasure. Superseded notices that were not yet materialized are omitted. No names, tokens, GPS or journey details appear in push payloads.

Apply migration 056 before deploying the API. Deploy the updated Ops web assets for `/shared-trip/`, then release the commuter app with the regenerated client. No new provider account, secret or scheduler is needed. Existing push delivery must already be configured. Privacy text documents the sharing disclosure; this PR does not publish pages or send real notifications.
