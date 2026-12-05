import assert from 'node:assert/strict';

const day = 24 * 60 * 60;
const originalResolution = 'The original pickup assistance was completed.';
const reopeningReason = 'The rider reported a new disruption at the previous pickup point.';
const archiveDetails = 'A second disruption at the same stop needs a supervisor to follow up.';
const reviewReason =
  'Please assess whether the new disruption warrants reopening the archived case.';

// Import historical test data directly with its original timestamps. All actions under test
// still go through the regular browser, transport authorization, and real database.
async function historicalCase(f, label, ageSeconds) {
  const { rows } = await f.owner.query(
    `INSERT INTO app.support_cases(person_id,route_id,owner_id,subject,category,priority,description,closure_note,closed_at,created_at)
      VALUES ($1,$2,$3,$4,'journey','normal',$5,$6,
              statement_timestamp() - make_interval(secs=>$7::double precision),
              statement_timestamp() - make_interval(secs=>$7::double precision) - interval '12 hours')
      RETURNING id`,
    [
      f.people.rider,
      f.newCase.routeId,
      f.people.owner,
      label,
      f.newCase.description,
      originalResolution,
      ageSeconds,
    ],
  );
  return rows[0].id;
}

export async function verifyArchivedReview({
  f,
  width,
  theme,
  evidence,
  visit,
  page,
  capture,
  setFault,
  writes,
  button,
  dialog,
  data,
  listPath,
}) {
  async function row(id) {
    return data(await f.call('GET', listPath)).find((r) => r.id === id);
  }
  async function age(id) {
    return (
      await f.owner.query(
        'SELECT extract(epoch FROM statement_timestamp()-closed_at)::double precision AS seconds FROM app.support_cases WHERE id=$1',
        [id],
      )
    ).rows[0].seconds;
  }
  const freshId = await historicalCase(
    f,
    'Previous-week closure eligible for a new response',
    7 * day - 300,
  );
  let main = await visit('owner', freshId, 'Overview');
  await button(main, 'Reopen case').click();
  let form = dialog(page(), 'Reopen support case');
  const under = await age(freshId);
  assert.ok(under < 7 * day && under > 7 * day - 301);
  assert.equal((await row(freshId)).reopenRequiresReview, false);
  await form.getByRole('textbox', { name: 'Reason', exact: true }).fill(reopeningReason);
  await form.getByRole('textbox', { name: 'Details', exact: true }).fill(archiveDetails);
  const note = form.getByText('Previous closure retained. Response deadline unavailable.', {
    exact: true,
  });
  await note.waitFor();
  const visibility = await note.evaluate((el) => {
    const body = el.closest('.support-dialog-body'),
      text = el.getBoundingClientRect(),
      view = body.getBoundingClientRect();
    return {
      scrollTop: body.scrollTop,
      top: text.top,
      bottom: text.bottom,
      viewportTop: view.top,
      viewportBottom: view.bottom,
    };
  });
  assert.equal(visibility.scrollTop, 0);
  assert.ok(
    visibility.top >= visibility.viewportTop - 1 &&
      visibility.bottom <= visibility.viewportBottom - (width === 390 ? 3 : 0),
    JSON.stringify(visibility),
  );
  if (width === 390) {
    const revealed = await note.evaluate((el) => {
      const body = el.closest('.support-dialog-body'),
        before = body.scrollTop;
      body.scrollTop = body.scrollHeight;
      const text = el.getBoundingClientRect(),
        visible = body.getBoundingClientRect();
      const after = { scrollTop: body.scrollTop, remainingBottom: visible.bottom - text.bottom };
      body.scrollTop = before;
      return after;
    });
    assert.ok(revealed.remainingBottom >= -1);
    visibility.afterScroll = revealed;
  }
  evidence.archiveNote = visibility;
  await capture('archive-reopen-form', form);
  const priorWrites = writes.length;
  setFault(theme === 'light' ? 'before' : 'lost');
  await button(form, 'Confirm reopening').click();
  const failure = dialog(page(), 'Change could not be saved');
  await failure.getByText('No change was confirmed', { exact: true }).waitFor();
  const recoveryCard = failure
    .locator('section')
    .filter({ has: page().getByRole('heading', { name: 'Recover this action', exact: true }) });
  const recoveryState = recoveryCard.getByText(
    'The latest confirmed case state remains visible in the queue.',
    { exact: true },
  );
  await recoveryState.waitFor();
  const inside = await recoveryState.evaluate((el) => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect(),
      card = el.closest('section').getBoundingClientRect();
    return {
      left: text.left - card.left,
      right: card.right - text.right,
      top: text.top - card.top,
      bottom: card.bottom - text.bottom,
    };
  });
  assert.ok(
    Object.values(inside).every((n) => n >= -1),
    JSON.stringify(inside),
  );
  evidence.recoveryTextInsets = inside;
  await capture('archive-save-failed', failure);
  if (theme === 'light') {
    assert.ok((await row(freshId)).closedAt);
    await button(failure, 'Keep draft').click();
    const keptDraft = dialog(page(), 'Reopen support case');
    const reasonField = keptDraft.getByRole('textbox', { name: 'Reason', exact: true });
    const detailField = keptDraft.getByRole('textbox', { name: 'Details', exact: true });
    assert.equal(await reasonField.inputValue(), reopeningReason);
    assert.equal(await detailField.inputValue(), archiveDetails);
    assert.ok(await detailField.isEditable());
    await detailField.fill(archiveDetails + ' A timetable was attached.');
    await button(keptDraft, 'Confirm reopening').click();
    await keptDraft.waitFor({ state: 'hidden' });
  } else {
    await button(failure, 'Try again').click();
    await failure.waitFor({ state: 'hidden' });
    const attempts = writes.slice(priorWrites);
    assert.equal(attempts.length, 2);
    assert.equal(attempts[0].key, attempts[1].key);
    assert.equal(attempts[0].body, attempts[1].body);
  }
  assert.ok(page().url().includes(freshId));
  await page().reload();
  await button(main, 'Timeline').click();
  const history = main.getByRole('list', { name: 'Case history' });
  await history.getByText(reopeningReason, { exact: true }).waitFor();
  assert.ok((await history.innerText()).includes(archiveDetails));
  assert.equal((await row(freshId)).closedAt, null);

  if (width === 1440 && theme === 'light') {
    const crossingId = await historicalCase(
      f,
      'Review cutoff while an existing form is open',
      7 * day - 60,
    );
    main = await visit('owner', crossingId, 'Overview');
    await button(main, 'Reopen case').click();
    const inProgress = dialog(page(), 'Reopen support case');
    assert.equal((await row(crossingId)).reopenRequiresReview, false);
    await inProgress.getByRole('textbox', { name: 'Reason', exact: true }).fill(reopeningReason);
    await inProgress.getByRole('textbox', { name: 'Details', exact: true }).fill(archiveDetails);
    // Move only this historical fixture's closure clock across the limit after the real read completed.
    await f.owner.query(
      "UPDATE app.support_cases SET closed_at=statement_timestamp()-interval '7 days 1 second' WHERE id=$1",
      [crossingId],
    );
    const response = page().waitForResponse(
      (r) =>
        r.request().method() === 'POST' &&
        new URL(r.url()).pathname === listPath + '/' + crossingId + '/reopen',
    );
    await button(inProgress, 'Confirm reopening').click();
    const blocked = await response;
    assert.equal(blocked.status(), 409);
    assert.equal((await blocked.json()).error.code, 'reopen_review_required');
    const supervisorGuard = dialog(page(), 'Supervisor review required');
    await supervisorGuard
      .getByText('The standard reopening window has passed', { exact: true })
      .waitFor();
    await button(supervisorGuard, 'Keep case closed').click();
    assert.ok((await row(crossingId)).closedAt);
    const unchanged = data(await f.call('GET', listPath + '/' + crossingId + '/events'));
    assert.equal(unchanged.length, 0);
    evidence.crossingFromOpenForm = {
      status: 409,
      unchangedVersion: true,
      caseRemainsClosed: true,
      requestedReview: false,
    };
  }

  const olderId = await historicalCase(
    f,
    'Archive closure from more than seven days ago',
    7 * day + 60,
  );
  if (width === 1440 && theme === 'light') {
    // This case owner is also the sole active supervisor; nobody else can review their request.
    await f.owner.query('UPDATE app.users SET is_superadmin=true WHERE id=$1', [f.people.owner]);
    await f.owner.query(
      'UPDATE app.users SET ops_invite_pending=true,is_superadmin=false WHERE id=ANY($1::uuid[])',
      [[f.people.lead, f.people.second]],
    );
  }
  main = await visit('owner', olderId, theme === 'light' ? 'Overview' : 'Conversation');
  const olderAge = await age(olderId);
  assert.ok(olderAge > 7 * day);
  assert.equal((await row(olderId)).reopenRequiresReview, true);
  async function gateBounds(gate) {
    return gate.evaluate((el) => {
      const body = el.querySelector('.support-dialog-body'),
        heading = body.querySelector('h3'),
        select = body.querySelector('select');
      const view = body.getBoundingClientRect(),
        h = heading.getBoundingClientRect(),
        s = select.getBoundingClientRect();
      return {
        scrollTop: body.scrollTop,
        viewportTop: view.top,
        viewportBottom: view.bottom,
        headingTop: h.top,
        headingBottom: h.bottom,
        selectTop: s.top,
        selectBottom: s.bottom,
        selectHeight: s.height,
        selectFocused: document.activeElement === select,
      };
    });
  }
  async function openBlocked(entry) {
    if (entry === 'light') {
      await button(main, 'Reopen case').click();
      form = dialog(page(), 'Reopen support case');
      await form.getByRole('textbox', { name: 'Reason', exact: true }).fill(reopeningReason);
      await form.getByRole('textbox', { name: 'Details', exact: true }).fill(archiveDetails);
      await button(form, 'Confirm reopening').click();
    } else {
      await button(main, 'Call log').click({ noWaitAfter: true });
      const log = dialog(page(), 'Case call log');
      await log.getByText('0 recorded calls for this case.', { exact: true }).waitFor();
      await button(log, 'Reopen to call').click();
      form = dialog(page(), 'Reopen selected case');
      await form.getByRole('textbox', { name: 'Reason', exact: true }).fill(reopeningReason);
      await button(form, 'Reopen selected case').click();
    }
    const locked = dialog(page(), 'Supervisor review required');
    await locked
      .getByRole('heading', { name: 'The standard reopening window has passed' })
      .waitFor();
    if (!evidence.gateInitial) evidence.gateInitial = await gateBounds(locked);
    return locked;
  }
  let gate = await openBlocked(theme);
  await gate.getByText('The standard reopening window has passed', { exact: true }).waitFor();
  if (width === 1440 && theme === 'light') {
    const empty = gate.getByRole('combobox', { name: 'Review by' });
    await empty
      .getByRole('option', { name: 'No other active supervisors' })
      .waitFor({ state: 'attached' });
    assert.equal(await empty.getByRole('option').count(), 1);
    assert.ok(await button(gate, 'Request review').isDisabled());
    await f.owner.query(
      'UPDATE app.users SET ops_invite_pending=false, is_superadmin=true WHERE id=$1',
      [f.people.lead],
    );
    await f.owner.query('UPDATE app.users SET is_superadmin=false WHERE id=$1', [f.people.owner]);
    evidence.supervisorRoster = { confirmedOtherSupervisors: 0, requestDisabled: true };
  }
  await button(gate, 'Keep case closed').click();
  const kept = await row(olderId);
  assert.ok(kept.closedAt);
  assert.equal(kept.reopenReview, null);
  await page().reload();
  if (width === 1440 && theme === 'light') {
    await page().route(
      '**/v1/ops/support-supervisors*',
      (route) =>
        route.fulfill({
          status: 503,
          json: { error: { code: 'unavailable', message: 'Supervisor directory unavailable.' } },
        }),
      { times: 1 },
    );
  }
  gate = await openBlocked(theme);
  if (width === 1440 && theme === 'light') {
    await gate
      .getByRole('alert')
      .getByText(/Supervisor directory unavailable/)
      .waitFor();
    const unavailable = gate.getByRole('combobox', { name: 'Review by' });
    await unavailable
      .getByRole('option', { name: 'Supervisors unavailable' })
      .waitFor({ state: 'attached' });
    assert.equal(
      await unavailable.getByRole('option', { name: 'No other active supervisors' }).count(),
      0,
    );
    await button(gate, 'Retry supervisors').click();
    await unavailable
      .getByRole('option', { name: 'Review supervisor' })
      .waitFor({ state: 'attached' });
    evidence.supervisorRoster.recoveredUnavailableRead = true;
  }
  async function requestReview(gate, why, captureFrames) {
    await gate.getByRole('textbox', { name: 'Reason for review', exact: true }).fill(why);
    const select = gate.getByRole('combobox', { name: 'Review by', exact: true });
    await gate.getByRole('textbox', { name: 'Reason for review', exact: true }).press('Tab');
    await select.selectOption(f.people.lead);
    const bounds = await gateBounds(gate);
    assert.ok(bounds.selectFocused);
    assert.ok(bounds.selectHeight >= 44);
    assert.ok(
      bounds.selectTop >= bounds.viewportTop - 1 &&
        bounds.selectBottom <= bounds.viewportBottom + 1,
      JSON.stringify(bounds),
    );
    if (width >= 834)
      assert.ok(
        bounds.headingTop >= bounds.viewportTop - 1 &&
          bounds.headingBottom <= bounds.viewportBottom + 1,
        JSON.stringify(bounds),
      );
    if (captureFrames) {
      evidence.gateAfterSelection = bounds;
      await capture('supervisor-review-required', gate);
      if (width === 390) {
        await gate
          .getByRole('heading', { name: 'The standard reopening window has passed' })
          .scrollIntoViewIfNeeded();
        const restored = await gateBounds(gate);
        assert.ok(
          restored.headingTop >= restored.viewportTop - 1 &&
            restored.headingBottom <= restored.viewportBottom + 1,
          JSON.stringify(restored),
        );
        evidence.gatePhoneHeadingRestored = true;
      }
    }
    await button(gate, 'Request review').click();
    const receipt = dialog(page(), 'Review request sent');
    await receipt.getByText('Supervisor review is pending', { exact: true }).waitFor();
    await receipt.getByText(/The case remains closed/).waitFor();
    const requestCard = receipt
      .locator('section')
      .filter({ has: page().getByRole('heading', { name: 'Request recorded', exact: true }) });
    await requestCard
      .getByText('The assigned supervisor can find this request in My reviews.', { exact: true })
      .waitFor();
    if (captureFrames) await capture('review-request-receipt', receipt);
    await button(receipt, 'Done').click();
  }
  await requestReview(gate, reviewReason, true);
  const pending = await row(olderId);
  assert.equal(pending.closedAt, kept.closedAt);
  assert.equal(pending.ownerId, f.people.owner);
  assert.equal(pending.reopenReview.status, 'pending');
  assert.equal(pending.reopenReview.supervisorId, f.people.lead);
  await page().reload();
  await main.getByText('Reopening review pending', { exact: true }).waitFor();
  assert.equal(await button(main, 'Review reopening request').count(), 0);
  main = await visit('staff', olderId, 'Overview');
  await main
    .getByText('Archive closure from more than seven days ago', { exact: true })
    .last()
    .waitFor();
  assert.equal(await button(main, 'Review reopening request').count(), 0);
  main = await visit('lead', olderId, 'Overview');
  await button(main, 'My reviews').click();
  const queued = main
    .locator('.rk-record')
    .filter({ hasText: 'Archive closure from more than seven days ago' });
  await queued.click();
  await button(main, 'Review reopening request').click();
  const decisionDialog = dialog(page(), 'Review reopening request');
  await decisionDialog.getByText(reviewReason, { exact: true }).waitFor();
  await decisionDialog
    .getByText('Decision reason (required to decline)', { exact: true })
    .waitFor();
  assert.ok(await button(decisionDialog, 'Decline request').isDisabled());
  assert.ok(await button(decisionDialog, 'Approve reopening').isEnabled());
  await capture('supervisor-decision', decisionDialog);
  const declineReason = 'The first review lacked the details needed for a new response.';
  await decisionDialog
    .getByRole('textbox', { name: 'Decision reason', exact: true })
    .fill(declineReason);
  await button(decisionDialog, 'Decline request').click();
  await decisionDialog.waitFor({ state: 'hidden' });
  const declined = await row(olderId);
  assert.equal(declined.closedAt, kept.closedAt);
  assert.equal(declined.reopenReview.status, 'declined');
  assert.equal(declined.ownerId, f.people.owner);
  await page().reload();
  await button(main, 'Timeline').click();
  await main
    .getByRole('list', { name: 'Case history' })
    .getByText(declineReason, { exact: true })
    .waitFor();
  const alternateEntry = theme === 'light' ? 'dark' : 'light';
  main = await visit('owner', olderId, alternateEntry === 'light' ? 'Overview' : 'Conversation');
  gate = await openBlocked(alternateEntry);
  const secondReview = 'A fresh rider statement now identifies the earlier service.';
  await requestReview(gate, secondReview, false);
  const pendingAgain = await row(olderId);
  assert.ok(pendingAgain.closedAt);
  assert.notEqual(pendingAgain.reopenReview.id, pending.reopenReview.id);
  main = await visit('lead', olderId, 'Overview');
  await button(main, 'Review reopening request').click();
  const secondDecision = dialog(page(), 'Review reopening request');
  await secondDecision.getByText(secondReview, { exact: true }).waitFor();
  await button(secondDecision, 'Approve reopening').click();
  await secondDecision.waitFor({ state: 'hidden' });
  const after = await row(olderId);
  assert.equal(after.closedAt, null);
  assert.equal(after.ownerId, f.people.owner);
  await page().reload();
  main = page().locator('main.rk-directory-page');
  await button(main, 'Timeline').click();
  const eventsAfterDecision = data(
    await f.call('GET', listPath + '/' + olderId + '/events', 'lead'),
  );
  assert.deepEqual(
    eventsAfterDecision.map((event) => event.action).sort(),
    [
      'reopened',
      'reopen_review_requested',
      'reopen_review_requested',
      'reopen_review_declined',
    ].sort(),
  );
  const confirmed = eventsAfterDecision.find((event) => event.action === 'reopened');
  assert.equal(confirmed.previousClosure.closureNote, originalResolution);
  assert.equal(confirmed.previousClosure.ownerId, f.people.owner);
  await main
    .getByRole('list', { name: 'Case history' })
    .getByText('Case reopened', { exact: true })
    .waitFor();
  assert.equal(
    await main
      .getByRole('list', { name: 'Case history' })
      .getByText('Reopening review requested', { exact: true })
      .count(),
    2,
  );
  evidence.archive = {
    eligibleAgeSeconds: under,
    guardedAgeSeconds: olderAge,
    previousCallCount: 0,
    returnToSameCase: true,
    reviewEntries: ['archived overview', 'closed call log'],
    retainedClosedUntilDecision: true,
    decisions: ['declined', 'approved'],
    archivedRecovery:
      theme === 'light'
        ? 'retained editable draft after unavailable write'
        : 'same-body receipt replay',

    requesterCannotDecide: true,
    otherStaffCannotDecide: true,
    caseOwnerRetained: true,
  };
}
