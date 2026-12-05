# Route contact and fleet company identity

On 2 December 2026 the normal Routes & stops → Vehicles → Contact operator workflow opened the fleet profile identified by the selected route's recorded partner. Back to route restored the selected route and Vehicles inspector. Escape and the dialog's Back to route action closed the dialog. An unavailable read offered a retry and recovered when the contact source returned.

| Desktop check at 1440 × 1024            | Figma and application, both appearances                                           |
| --------------------------------------- | --------------------------------------------------------------------------------- |
| Dialog                                  | x 380, y 243.5, width 680, height 537                                             |
| Operator, fleet desk and contact fields | x 408, y 353.5 / 442.5 / 531.5, each 610 × 75                                     |
| Back and Open operator profile          | y 710.5, height 42. Widths 207.984 and 404.016 in Chromium, 208 and 404 in Figma. |

[Light contact frame 3656:34](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=3656-34) · [Dark contact frame 3656:2](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=3656-2) · [Source and regular app comparison](evidence/route-operator-contact.webp) · [Browser interactions](tests/route-partner.mjs)

**Data definitions.** The route partner is the company ID recorded on the route. A successful read of an unlinked route displays “Unknown company” and disables the profile action. A linked company with neither a phone number nor an email displays “Contact details not added”. A failed read displays unavailable fields. “Recorded owned vehicles” counts nonarchived vehicle records explicitly linked to this company's ID. Zero means that query succeeded and found no such records. Fleet desk, phone, email and region remain unavailable where absent.

The OPS-PARTNER-01 test exercises the authenticated HTTP reads on disposable PostgreSQL. Two companies share one display name. The route links to the second, while a vehicle belongs to the first. Their counts are zero and one respectively. Contact updates in the fixture appear on subsequent reads, a missing profile returns 404 and a rider cannot read the route contact. [Database test](../../../services/api-next/tests/operations.pg.test.ts)

**Open work.** The destination reads the linked company's details and recorded vehicle count. The Figma company profiles also have a vehicle directory, operating pool, depot, record responsibility, an All operators destination and Save operator details. Those interactions and profile composition remain open, as do Assign Partner and fleet ownership editing. The route contact pair has desktop evidence only. [Light destination 3512:156674](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=3512-156674) · [Dark destination 3512:156376](https://www.figma.com/design/3QUXXUAFlm9fQl5gPnzZBC/?node-id=3512-156376)

On 3 December, the profile's own Back to route link preserved the selected record, but browser Back reopened the default route. The candidate now records route, filter and inspector tab in the directory URL. In light and dark desktop tests, Back restored the second route and its Vehicles tab, reloading preserved that selection, and Forward reopened the linked company. The independent fixture and all 186 Ops unit tests passed. This browser-history change awaits reconciliation with the held visual source.
