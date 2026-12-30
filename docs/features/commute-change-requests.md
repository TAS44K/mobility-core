# Commute-change requests

Source audit: 2026-10-03.

An existing member requests a transfer; Ops reviews recurring capacity.
This is separate from the new subscription standby/offer queue. Submitting
preferences does not change the paid commute.

The commuter Profile flow submits a versioned commute selection, requested
date and pause consent, then shows durable status and decisions. Ops Support
provides the request queue and decision history. Routes & stops → Commute slots
provides the capacity records used for approved transfers.

## API

- Own list/create: `/v1/me/commute-requests`.
- Withdraw: `POST /v1/me/commute-requests/{id}/withdraw`.
- Ops list: `GET /v1/ops/commute-requests`.
- Decision/history: `/v1/ops/commute-requests/{id}/decisions` and `events`.
- Transfer slots: `/v1/ops/commute-slots` and `/{id}/retire`.

Use the exact schema and cursor pagination in the generated contract, not old
route-stop IDs or offset examples. Decisions include waitlist, consented pause,
resume, approval, explicit apply, rejection and cancellation. Approval holds
a matching slot; application on/after the effective date is a separate action.

Current trip and unsettled financial state can block a change. Pauses do not
clear disputes/restrictions. Resume extends coverage by elapsed paused time,
not by creating extra rides or money. Different fare requirements go to review
rather than silently repricing paid service.

Pending or prepaid renewal blocks changes that would conflict with frozen
coverage dates. Resolve the renewal first. Personal vacation pauses are a
separate bounded flow described in [rider services](../backend-rider-services.md).

Erasure closes requests, removes free-text personal data and releases relevant
capacity while retaining restricted audit attribution.

Sources: `services/api-next/src/membership/service.ts`,
`apps/ops/src/screens/Support.tsx`, commuter commute-preference screens.

## Review is separate from application

```mermaid
flowchart TD
  request["Commuter requests change"] --> review["Ops reviews supply"]
  review --> wait["Waitlist or consented pause"]
  review --> approve["Approve and hold matching slot"]
  review --> reject["Reject with decision"]
  wait --> review
  approve --> apply["Explicit apply when eligible"]
  apply --> assignment["New commute assignment"]
```

This is a transfer of an existing member's commute, not the subscription-offer
queue. The commuter can inspect/withdraw eligible requests. Ops makes and records
the decision, then explicitly applies an approved change at its effective date.

Do not switch the client to the requested route merely because the request was
submitted or approved. Re-read current membership/commute after application.
Paused coverage, unsettled travel, capacity, fare differences and renewal locks
can prevent application; show the conflict rather than editing the assignment
directly.

Code: [membership service](../../services/api-next/src/membership/service.ts),
[Ops Support](../../apps/ops/src/screens/Support.tsx).
Tests: [membership decisions](../../services/api-next/tests/membership.pg.test.ts).

## Demand for a new route

In Commuter, choose **Request a new route** from the route search, departures or the new plan form. An unsuccessful search carries the pickup and destination into the form. Use public landmarks, preferred departure times in Ghana, travel days and a preferred plan. Notes are optional. A request leaves existing journeys, coverage and credit unchanged.

A commuter with a complete name and verified phone can have five pending requests, one per directional pickup and destination pair. Withdraw a pending request before replacing it. The form lists pending requests. Offers move to **My waitlist & offers** and the rider inbox.

In Ops, open **Waitlist & offers** and choose **Route demand**.

1. Compare the number of pending riders by corridor. Matching ignores capitalization and extra spaces. Different spellings and reverse journeys remain separate.
2. Use **Create a route** to set up the service in Network. Publish outbound and return patterns, departures and fares for each stop pair. Check coverage for the intended plan dates.
3. Select a rider and choose **Match route**. Review the requested times, public landmarks, days and notes. Select the route and both actual stop pairs and departures.
4. Choose **Review offer** to confirm the price, unused ride credits, dates and reason. **Send offer** creates the normal subscription offer, audit record and rider notification together. The request remains pending if validation fails. An existing open waitlist application or checkout must be resolved first.
5. Track sent offers in the regular waitlist. The rider reviews the terms and chooses whether to pay. Matching never starts checkout or applies a stored credit.

Apply migration `084_route_interests.sql` and refresh runtime grants before deploying the API. Release Ops and Commuter after the API. Account erasure clears the submitted locations, times and notes.
