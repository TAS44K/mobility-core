# Public legal and account pages

Pilot pages are static files in `apps/ops/public`. The existing Ops build copies
them into its deployment; they do not require Ops access or JavaScript.

- `/privacy`
- `/delete-account`
- `/terms`
- `/driver-terms`

Render rewrites these clean public paths to the static `.html` files before
the Ops SPA fallback. The `.html` URLs remain working compatibility links.
Ops staging is Blueprint-managed: confirm its Blueprint sync applies these
rules when the change merges, then check both clean URLs after deployment.
For a service that is not Blueprint-managed, add the same four
rewrite rules in Render's Redirects/Rewrites settings; deploying files alone
does not apply `render.yaml` settings.

Both mobile apps link to these pages on the existing Ops staging hostname.
No new hosting service, environment variable or secret is required.

## Company website publication (#274 and #275)

Published on 23 November 2026 through Cloudflare Pages project `trotxi-legal`.
`legal.trotxi.com` is active with SSL enabled and a CNAME to
`trotxi-legal.pages.dev`. The root and www website records were not changed.
Live HTTPS checks returned the expected content for the index, all four legal
pages, the historical Terms, stylesheet, both wordmarks and sitemap. Unknown
paths return 404. The historical Terms have `X-Robots-Tag: noindex, follow`.
Public privacy links remain readable `mailto:` links without JavaScript; the
site's `Cache-Control: no-transform` prevents email-obfuscation rewriting while
preserving the restrictive CSP. The main www website still returned 200.

This verifies publication, not deletion-request delivery, app build settings,
store-console configuration or the company homepage's footer links. The API's
new acceptance version is prepared on this branch; this static deployment did
not activate it in a shared environment.

Use the existing company website and domain. The public addresses are
`https://legal.trotxi.com/terms`, `https://legal.trotxi.com/driver-terms`,
`https://legal.trotxi.com/privacy` and `https://legal.trotxi.com/delete-account`.
The dedicated Cloudflare Pages project is `trotxi-legal`; its static build is
`node apps/legal/build.mjs`. Connect its custom domain through Pages. The root
and www website records stay unchanged. See `apps/legal/README.md` for the exact
publication file list and subsequent deployment command.

The current revision updates journey confirmation before vehicle allocation,
unallocated holds, no-shows, offers and Ride Credit, ratings, saved-card
information, diagnostics, data rights and deletion. Rider Terms are version
`2026-11-22`; Driver Terms remain `2026-10-22`. The existing acceptance rows
are not rewritten. The exact previous Rider Terms are retained at
`/terms-2026-10-14.html` so their acceptance records still identify readable text.

Publish these files together, without a login wall, an account challenge,
analytics additions or an Ops SPA fallback:

- `apps/ops/public/terms.html` at `/terms`
- `apps/ops/public/driver-terms.html` at `/driver-terms`
- `apps/ops/public/privacy.html` at `/privacy`
- `apps/ops/public/delete-account.html` at `/delete-account`
- `apps/ops/public/terms-2026-10-14.html` at `/terms-2026-10-14.html`
- `apps/ops/public/legal.css` at `/legal.css`
- `apps/ops/public/trotxi-wordmark-light.png` and `trotxi-wordmark-dark.png` at the root

Keep clean paths without a trailing slash, or redirect trailing-slash requests
to their clean counterparts before serving HTML, so relative links resolve.
Add Rider Terms, Driver Terms, Privacy and Account deletion to the website footer.
The HTML includes the company canonical addresses; staging continues to serve
the same files for testing. Preserve accessible headings, all contents anchors,
`privacy#drivers`, `privacy#choices` and `delete-account#contact`.

### Coordinating the revised Rider Terms

Do not publish revised contractual text under the old acceptance version.
This source revision changes the API's current Rider Terms version, four signup
validators, the shared app signup constant and their generated contracts together.
Existing users are asked to accept the new version through the terms gate. Driver
acceptance stays separate. Do not mutate existing acceptance rows in the database.

Installed builds may continue to register with the known October signup version.
The server records the version actually submitted; it never treats that as
acceptance of the November text. The existing signed-in terms gate fetches the
current version and asks for explicit acceptance. The acceptance endpoint accepts
only the current version. New builds submit the November version at signup.
Unknown versions remain rejected. Keep the archived October Terms available while
that signup version is supported.

Publish the approved text and archive before activating the new current version.
Do not activate this change in a shared environment as an incidental static-page
deployment. The server and source must not claim the November text is approved or
live merely because it has been drafted here. Publication and activation require
owner approval.

After publication, verify all four URLs return their actual page (not just a
200 homepage), the stylesheet/logos load, links work at narrow widths and 200%
zoom, keyboard focus is visible, and the mailbox can be copied without a mail
app. Verify the page titles and Terms version in an unauthenticated browser.
Only then select the company public-site origin in the reviewed production
mobile policy and production build files under #273. Leave staging unchanged.
Use those exact verified URLs in the store listings and the Play Console data
deletion URL field. A source change does not update either store console.

## App navigation coverage

| App      | Signed out                                                     | Signed in                                                                      |
| -------- | -------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Commuter | Welcome: Terms, Privacy, deletion                              | Help and support: Terms, Privacy, privacy choices, deletion                    |
| Driver   | Sign in: Driver Terms and Privacy; Can't sign in: deletion too | Profile > Driver information: Driver Terms, Privacy, privacy choices, deletion |

Link widgets retain a selectable URL when the external browser returns failure
or throws. Labels describe external opening, touch targets are at least 48
logical pixels and wrapping supports enlarged text. Widget regression tests
cover URLs, failure paths, semantics and large-text targets. Physical-device
screen-reader and browser checks remain release evidence, not inferred from tests.

## Incoming requests

The owner approved `privacy@trotxi.com` forwarding to their monitored Gmail,
then explicitly approved replacing the obsolete Namecheap mail records.
Cloudflare Email Routing now has an active privacy-only rule and a verified
destination. Public MX lookup confirms the three Cloudflare mail servers.
Catch-all forwarding remains disabled. Website, maps, bucket and Resend
subdomain records were not changed. No new application secret is needed.

The pages contain the public alias and mailto request link, not the private
destination. End-to-end incoming delivery still needs confirmation: send a
clearly labelled test from a different mailbox and confirm it reaches the
destination. Do not declare delivery verified merely because DNS is active.

### Previous DNS values (rollback reference)

The following root-domain entries were removed with owner approval. They can
be recreated if necessary; do not mix them with active Cloudflare MX records.

| Type | Name | Value                                              | Priority | TTL  |
| ---- | ---- | -------------------------------------------------- | -------- | ---- |
| MX   | @    | eforward1.registrar-servers.com                    | 10       | Auto |
| MX   | @    | eforward2.registrar-servers.com                    | 10       | Auto |
| MX   | @    | eforward3.registrar-servers.com                    | 10       | Auto |
| MX   | @    | eforward4.registrar-servers.com                    | 15       | Auto |
| MX   | @    | eforward5.registrar-servers.com                    | 20       | Auto |
| TXT  | @    | v=spf1 include:spf.efwd.registrar-servers.com ~all | —        | Auto |

Verify ownership before erasure. Never request PINs, passwords, tokens or card
details. A driver suspension, PIN reset or archive is not account erasure.
Track external cleanup retries and explain legitimately retained records.

### Manual case handling

Use the existing restricted privacy mailbox and a restricted case register, not
public GitHub issues. Assign a case reference and an owner for each incoming
request. Record received time, requested scope, acknowledgement time, identity
verification method/result, authorised action and its audit reference, retained
categories/reasons, external cleanup status and next follow-up date. Avoid copying
credentials, identity documents or raw message bodies into a second system.

1. Acknowledge receipt without confirming whether an account exists. Use the same
   neutral response for an unknown account or an unverified requester.
2. Verify control through the existing authenticated flow or an approved
   operations-assisted check. A supplied phone, email or driver code alone is
   insufficient. Never send a verification code to an arbitrary replacement
   address supplied in the request.
3. Confirm scope with the verified owner. Use the authorised erasure workflow;
   do not perform ad hoc SQL deletion, archive a driver as a substitute or bypass
   permissions. Refer disputed ownership to the privacy owner without disclosure.
4. Record the erasure/audit result, retained records and pending external cleanup.
   Follow retries to completion and tell the verified requester what remains.
5. Keep abusive/repeated unverified messages in mailbox spam controls without
   exposing an account lookup or unauthenticated deletion endpoint. Do not discard
   a legitimate request merely because the app is unavailable to the requester.

**Response target pending owner approval:** proposed acknowledgement within three
working days. Do not publish this as an operational commitment until the mailbox
owner approves it. The acknowledgement target is not a guaranteed erasure deadline.
After approval, add the target to the public deletion page, assign a backup owner
and check overdue cases against the approved target.

### Closure evidence still required

- Company website owner publishes the files and footer links; actual public URLs
  are checked without authentication.
- Privacy owner approves the response target and records ownership of the queue.
- Send a clearly labelled delivery-only test from another mailbox, confirm receipt
  and a reply with its case reference. Do not delete a real account for this test.
- In an isolated test environment, walk through a synthetic deletion request,
  unsuccessful identity check, successful verification, authorised erasure and
  retained-record explanation. Confirm unknown-account replies do not enumerate.
- Complete device/browser accessibility checks and production URL/store setup.

Keep #274 and #275 open until their applicable evidence is recorded. Do not add
production credentials or private mailbox destinations to this repository.

## Before store publication

- Verify incoming request delivery and all four deployed public URLs without login.
- Confirm the legal operator/data-controller identity and postal address.
- Add and verify a monitored company phone number before publishing the Terms.
- Approve the revised Rider Terms and confirm the coordinated acceptance-version rollout.
- Have Ghanaian counsel approve the Terms version linked from signup.
- Review legal bases, international transfers and retained-record durations.
- Confirm disclosures against the deployed SDKs and store data declarations.
- Configure the verified public origin in the production build definitions and
  approved environment policy; keep staging configuration separate.

These pages document current behavior; they are not a certification of legal
or app-store compliance. Commuter authenticated deletion remains in-app.
