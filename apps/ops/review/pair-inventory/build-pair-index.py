"""Index recorded evidence against an immutable design-target snapshot. Requires Python 3 and Git."""
import argparse
import csv
import json
import re
import subprocess
from collections import Counter, defaultdict
from hashlib import sha256
from pathlib import Path

BASE = 'apps/ops/review/'
CHECKPOINT = 'checkpoints/2026-12-03/'
STAGES = ['source only', 'reported gap', 'layout only', 'partial interaction', 'tested journey']
parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument('--repo', default='.')
sources = parser.add_mutually_exclusive_group()
sources.add_argument('--tree', default='HEAD', help='Evidence tree or commit in the checkout.')
sources.add_argument('--review-dir', type=Path, help='Read an assembled apps/ops/review tree.')
parser.add_argument('--output', type=Path, default=Path('.'))
args = parser.parse_args()


def git(*parts):
    return subprocess.check_output(['git', '-C', args.repo, *parts], text=True)


def read(path):
    if args.review_dir:
        return (args.review_dir / path).read_text()
    return git('show', f'{args.tree}:{BASE}{path}')


def node_ids(text):
    plain = set(re.findall(r'(?<![\d:])\d+:\d+(?![\d:])', text))
    linked = set(re.findall(r'node-id=(\d+)-(\d+)', text))
    return plain | {f'{a}:{b}' for a, b in linked}


register = json.loads(read('desktop-states.json'))
workspaces = register['workspaces']
figma_base = f"https://www.figma.com/design/{register['fileKey']}/?node-id="
rows = {(s['light'], s['dark']): s for w in workspaces for s in w['states']}
assert len(rows) == sum(len(w['states']) for w in workspaces) == 665
assert len({node for pair in rows for node in pair}) == 1330
if args.review_dir:
    paths = [p.relative_to(args.review_dir).as_posix() for p in args.review_dir.rglob('*.md')]
else:
    paths = [p[len(BASE):] for p in git('ls-tree', '-r', '--name-only', args.tree, '--', BASE).splitlines()]
docs = {p: read(p).splitlines() for p in paths if p.endswith('.md') and not p.startswith('pair-inventory/')}
# References alone never determine status. Each line below is a human-reviewed decision
# about a particular source pair. Validate the actual pair in the cited note before promotion.
records = {}


def add(light, dark, doc, line, stage, scope, scenario_ids='', gap=''):
    pair = (light, dark)
    assert pair in rows and pair not in records, pair
    path = CHECKPOINT + doc[1:] + '.md' if doc.startswith('@') else doc + '.md'
    lines = docs[path]
    if line is None or line > len(lines) or not {light, dark} <= node_ids(lines[line - 1]):
        matches = [n for n, text in enumerate(lines, 1) if {light, dark} <= node_ids(text)]
        if len(matches) != 1:
            raise ValueError(f'Expected one matching citation for {pair} in {path}: {matches}')
        line = matches[0]
    records[pair] = (STAGES[stage], scenario_ids, scope, f'{path}#L{line}', gap)


def group(doc, stage, scope, entries, scenario_ids='', gap=''):
    for line, light, dark in entries:
        add(light, dark, doc, line, stage, scope, scenario_ids, gap)


# Layout acceptance does not check an interaction on that frame. Use the table's actual
# light and dark IDs; search-and-fleet.md uses a different dark Settings reference.
for line in range(31, 47):
    cells = docs['README.md'][line-1].split('|')
    pair = (cells[2].strip(), cells[3].strip())
    if pair[0] not in ['599:608', '822:567'] and not (
        pair[0] == '825:573' and set(pair) <= node_ids(' '.join(docs[CHECKPOINT+'search-and-fleet.md']))
    ):
        add(*pair, 'README', line, 2, cells[4].strip(), gap='Check frame actions and their destinations.')

if ('825:573', '770:564') not in records:
    add('825:573', '770:564', '@search-and-fleet', 8,3, 'Search Settings from the synchronized category field. Dark detail 770:660 belongs to the overview.', 'OPS-SEARCH-02')
add('599:608', '593:480', '@search-and-fleet', 7,3, 'Home search, synchronized typing, occupancy artwork and measured controls.', 'OPS-SEARCH-01, OPS-SEARCH-03, OPS-HOME-SEATS-01')
add('822:567', '766:540', '@support-queue-recovery', 18,3, 'Return to the case queue from search and retry.', '', 'Route sorting, queue metrics and other queue actions remain open.')
add('2225:5748', '2225:5164', '@search-and-fleet', 9,3, 'Search by operator, distinguish company records and open the selected fleet.', 'OPS-SEARCH-03')
add('2226:5865', '2226:5286', '@README', 11,3, 'Save and reopen the selected fleet company.', 'OPS-PARTNER-02, OPS-PARTNER-03')
add('2227:32659', '2227:32039', '@search-and-fleet', 11,3, 'Saved company, conflicts, failed refresh and interrupted receipt.', 'OPS-PARTNER-03, OPS-PARTNER-04')
add('2367:10466', '2367:9981', 'README', 70,3, 'Coverage map counts, layer toggle and return.', '', 'Route traces, status legend and marker detail remain open.')
add('2367:11432', '2367:10947', 'fleet-operator-search', 5,3, 'Company-name search, empty readout, clear and recover the populated roster.', 'DRV-60')
group('README', 3, 'Open and exercise the selected directory inspector tab.',[
 (81, '2128:10851', '2128:10222'),(82, '2128:12020', '2128:11391'),
 (96, '2128:13189', '2128:12560'),(97, '2128:14358', '2128:13729')])
add('2005:737', '2005:210', 'README', 107,3, 'Open stops, filter occurrences, scroll, clear, retry and return.')
group('README', 3, 'Edit or validate the ordered stop occurrences in a private route draft.',[
 (126, '3663:257492', '3663:257463'),(127, '3663:257550', '3663:257521'),(128, '3663:257608', '3663:257579'),
 (134, '2128:8727', '2128:8313'),(152, '3663:257898', '3663:257869')])
add('2128:7810', '2128:7304', 'README', 144,3, 'Removal is announced.', '', 'Subsequent route-builder canvas and validation panel still need comparison.')
group('README', 3, 'Effective-date publication, isolated submission, receipt and navigation.',[
 (164, '2009:857', '2009:416'),(165, '2009:1733', '2009:1297')])
group('README', 3, 'Exercise the selected step of stop-template download and CSV replacement.',[
 (179, '3663:257840', '3663:257811'),(180, '3663:257666', '3663:257637'),
 (181, '3663:257724', '3663:257695'),(182, '3663:257782', '3663:257753')])
group('route-draft-setup', 3, 'Create or copy a draft, handle cancellation, review isolated retry.',[
 (7, '3663:257376', '3663:257347'),(8, '3663:257434', '3663:257405')], 'CAT-17')
add('3651:257370', '3651:257277', 'editable-route-draft', 3,3, 'Save, reload and resume the stored draft and camera.', 'CAT-18')
group('route-version-return', 3, 'Cancel or save a revision, recover the receipt and return to the same editor.',[
 (7, '3651:257401', '3651:257308'),(8, '3651:257432', '3651:257339')], 'CAT-15, CAT-18')
add('3654:61', '3654:8', 'route-map-layers', 3,3, 'Stop markers, vehicle markers and place labels, dismissal and restore.')
add('3656:34', '3656:2', 'route-operator-contact', 11,3, 'Recorded company identity, contacts, retry, profile and return.', 'OPS-PARTNER-01')
add('2006:784', '2006:267', '@fleet-access-and-opening', 12,4, 'Search and select the company and vehicle, check service window, cancel or save, reload the persisted route assignment.', 'OPS-ROUTE-PARTNER-ASSIGN')
add('2002:511', '2002:151', '@fleet-access-and-opening', 12,3, 'Launch Assign Partner and return to the selected route console.', 'OPS-ROUTE-PARTNER-ASSIGN')
add('1874:24261', '1874:23633', '@dispatch-interval-results', 17,3, 'Overlapping driver and vehicle runs, adjacent intervals, unresolved times and retry.', 'OPS-DISPATCH-CONFLICT-01, OPS-DISPATCH-CONFLICT-02', 'Other conflict types, full map and resolved board remain open.')
add('1893:1298', '1893:670', '@dispatch-interval-results', 17,3, 'Manual crew selection, clear, eligibility, confirmation and retained assignment.', 'OPS-DISPATCH-CONFLICT-03', 'Full map and selected-trip composition remain open.')
group('@dispatch-relief', 3, 'Reach the relief suggestion and assignment receipt with actual crew and recorded availability.',[
 (15, '1275:2755', '1275:1865'),(15, '1315:705', '1315:94')], 'OPS-DISPATCH-RELIEF-03', 'Full map compositions and reliable ETA remain open.')
add('3716:25', '3716:2', '@dispatch-relief', 15,4, 'Cancel or confirm relief, revalidate availability, recover the receipt and reopen the same trip.', 'OPS-DISPATCH-RELIEF-03')
add('2537:50515', '2537:49811', '@rider-offer-and-loading', 10,3, 'Selected service offer leads to the withdrawal decision.', 'OPS-RIDER-OFFER-03')
add('2634:65458', '2634:63719', '@rider-offer-and-loading', 10,4, 'Keep or withdraw the selected offer, retain the application and reload.', 'OPS-RIDER-OFFER-03')
add('2634:68934', '2634:67195', '@rider-offer-and-loading', 10,3, 'Withdrawn offer is retained in history on reload, application eligible for reoffer.', 'OPS-RIDER-OFFER-03')
group('@support-escalation', 4, 'Record a named supervisor escalation, confirm, return, acknowledge and reload the case history.',[
 (13, '2761:66738', '2761:66706'),(14, '2761:66800', '2761:66770'),(15, '2761:66860', '2761:66830')], 'OPS-SUPPORT-ESC-03')
for line, light, dark, sid, action in [
 (9, '2777:11752', '2777:11044', '01', 'A deliberate read delay keeps the count unavailable until both sources return.'),
 (10, '2777:10339', '2777:9631', '02', 'Confirmed zero, real New case intake, reload the created case.'),
 (11, '2777:8926', '2777:8218', '03', 'Zero matches with one open case, clear the search, reset filters and return.'),
 (12, '2777:13165', '2777:12457', '04', 'Partial read failure preserves known cases, retry the failed source and recover.')]:
    add(light,dark,'@support-queue-recovery',line,4,action,'OPS-SUPPORT-QUEUE-'+sid,
        'Broader Support filtering, first-response and awaiting-reply metrics remain open.')
handoff_path = CHECKPOINT + 'support-owner-handoff.md'
if handoff_path in docs:
    # A draft note or a single desktop capture is insufficient to promote the new journey.
    handoff_record = json.loads(read(CHECKPOINT + 'support-owner-handoff.json'))
    observed = handoff_record['regularApp']
    required_matrix = {(width, theme) for width in (390, 834, 1440) for theme in ('light', 'dark')}
    accepted_matrix = {(r['width'], r['theme']) for r in observed
                       if set(r.get('states', {})) >= {'accepted', 'declined'}}
    if accepted_matrix != required_matrix:
        raise ValueError('Missing verified regular-app acceptance or decline sessions.')
    note = '@support-owner-handoff'
    add('1304:20139', '1304:110',note,9,3, 'Ownership launcher and retained responsibility. Inactive owner reclaim was covered by a database regression.', 'OPS-SUPPORT-HANDOFF-01, OPS-SUPPORT-HANDOFF-04', 'Broader ownership-board controls and composition remain open.')
    for line, light, dark, test, scope in [
        (10, '2761:2080', '2761:2048', '01', 'Select an active recipient, enter the reason, cancel or review.'),
        (11, '2761:2142', '2761:2112', '01', 'Confirm the chosen recipient and reason, then request acceptance.'),
        (12, '2761:2201', '2761:2172', '01', 'Inspect pending handoff while the current owner remains responsible.'),
        (13, '2761:2259', '2761:2230', '01', 'Recipient accepts, both accounts see retained ownership and history after reload.'),
        (14, '2761:2317', '2761:2288', '02', 'Recipient declines with a reason, the current owner remains responsible and can request again.'),
        (15, '2761:66919', '2761:66890', '03', 'Recover an unconfirmed request without losing recipient or reason; retry has one recorded effect.')]:
        dialog = {'2761:2080': 'assign', '2761:2142': 'review', '2761:2201': 'pending',
                  '2761:2259': 'accepted', '2761:2317': 'declined', '2761:66919': 'failure'}[light]
        matrix = {(r['width'], r['theme']) for r in observed if dialog in r['dialog']}
        gap = '' if matrix == required_matrix else 'Published measurements omit some viewport or appearance combinations for this dialog.'
        add(light, dark, note, line,4 if matrix == required_matrix else 3, scope,'OPS-SUPPORT-HANDOFF-'+test, gap)
else:
    group('@support-queue-recovery', 1, 'Handoff starts from the ownership workspace.',[
     (28, '1304:20139', '1304:110'),(28, '2761:2080', '2761:2048')],
     gap='Acceptance-based transfer and retained responsibility are open at this checkpoint.')
add('2915:11705', '2915:10442', 'README', 61,1, 'Scheduled report delivery.', '', 'Save, run, deliver and audit in an isolated environment.')
add('3413:1619', '3413:788', 'README', 62,1, 'Privileged-access review.', '', 'Verify the privileged decision, enforcement and audit under isolated roles.')
add('3490:4520', '3490:3853', '@finance-plan-records', 23,3, 'Current-month recorded endings, search, correctly owned purchase and return.', 'OPS-FIN-PLAN-02', 'Paid-plan cancellation cause and cohort unavailable. Exact visual parity is open.')
add('3462:4168', '3462:3500', '@provider-comparison', 23,3, 'Page through reconciliation, comparisons, retry and saved Match/Flag decision.', 'OPS-FIN-RECON-01, OPS-FIN-RECON-02, OPS-FIN-COMPARE-01, OPS-FIN-COMPARE-02, OPS-FIN-COMPARE-03, OPS-FIN-COMPARE-04', 'Employer remittance and bank payout remain open.')
add('3462:1496', '3462:807', '@provider-comparison', 23,3, 'Payment KPI navigation and Settled, Pending and Refunded ledger filters.', 'OPS-FIN-NAV-01, OPS-FIN-LEDGER-02')
group('@provider-comparison', 3, 'Decision or feedback for a selected provider comparison.',[
 (23, '3468:265366', '3468:265361'),(23, '3468:265376', '3468:265371')], 'OPS-FIN-COMPARE-02')
add('3468:265342', '3468:265333', '@provider-comparison', 23,3, 'Open and reload the verified purchase and its comparison.', 'OPS-FIN-COMPARE-04')

calls_path = CHECKPOINT + 'support-case-calls.md'
if calls_path in docs:
    call_evidence = json.loads(read(CHECKPOINT + 'support-case-calls.json'))
    calls = call_evidence['regularApp']
    required = {(width, theme) for width in (390, 834, 1440) for theme in ('light', 'dark')}
    observations = {(r['width'], r['theme']) for r in calls
                    if r['recordedBy'] == 'staff_report' and r['blockedDialRequests'] > 0}
    if observations != required:
        raise ValueError('The complete two-appearance case-call matrix is unavailable.')
    note = '@support-case-calls'
    add('1303:86', '1302:59', note, None, 3, 'Overview opens the case participant picker.',
        'OPS-SUPPORT-CALL-01', 'The source Call rider control opens a ringing overlay.')
    add('1306:188', '1305:161', note, None, 3, 'Conversation opens the selected case call log.',
        'OPS-SUPPORT-CALL-02', 'Other conversation and evidence actions remain open.')
    for light, dark, scope, ids, required_dialogs, required_states, gap in [
        ('2763:2366', '2763:2328', 'Case-linked rider and driver contact selection and intercepted telephone links.',
         'OPS-SUPPORT-CALL-01, OPS-SUPPORT-CALL-03', {'participant-picker','driver-picker','contacts-unavailable'},
         {'unlinked liaison','driver case separate','revoked phone denied'}, 'No callable liaison or in-app call session.'),
        ('2763:2491', '2763:2462', 'Staff-reported outcomes, scoped retry, history on reload and redial for an open case.',
         'OPS-SUPPORT-CALL-02', {'history-empty','history-unavailable','history-populated'},
         {'closed history retained without redial','redial verified','ended with measured zero'},
         'Closed-case reopening and device call events remain open.')]:
        matched = {(r['width'], r['theme']) for r in calls
                   if required_dialogs <= set(r['dialogs']) and required_states <= set(r['states'])}
        add(light, dark, note, None, 4 if matched == required else 3, scope, ids, gap)
    # Staff reports and history are tested on their own surfaces. No app render of a
    # role-specific live/terminal overlay is established by saving a similarly named outcome.
    for state, targets in [
        ('ringing', [('2764:2206','2764:2178'),('2764:66902','2764:66874'),('2764:67239','2764:67210')]),
        ('connected', [('2764:2262','2764:2234'),('2764:66958','2764:66930'),('2764:67297','2764:67268')]),
        ('no answer', [('2764:2318','2764:2290'),('2764:67014','2764:66986'),('2764:67355','2764:67326')]),
        ('connection failed', [('2764:2374','2764:2346'),('2764:67070','2764:67042'),('2764:67413','2764:67384')]),
        ('cancelled', [('2764:2430','2764:2402'),('2764:67126','2764:67098'),('2764:67471','2764:67442')]),
        ('ended', [('2764:2486','2764:2458'),('2764:67182','2764:67154'),('2764:67529','2764:67500')])]:
        for role, (light, dark) in zip(('rider','driver','liaison'), targets):
            gap = 'No source-specific call overlay or verified device connection state.'
            if role == 'liaison':
                gap = 'A callable case-linked liaison, source-specific overlay and its actions remain open.'
            add(light, dark, note, None, 1, f'{role.capitalize()} call — {state}.', gap=gap)
    add('2775:71318', '2775:71292', note, None, 1, 'Closed-history reopening form.',
        gap='Reopen the selected closed case for a new call with a recorded reason.')
    add('2775:71370', '2775:71344', note, None, 1, 'Receipt after reopening.',
        gap='Retain the previous closure and return to the reopened case.')

reopen_path = CHECKPOINT + 'support-case-reopening.md'
related_refs = {}
if reopen_path in docs:
    # Each measurement is a retained checkpoint from the regular UI and disposable PostgreSQL,
    # or a completed regular app test. Keep the original branch and source identity on each.
    reopen = json.loads(read(CHECKPOINT + 'support-case-reopening.json'))
    observations = reopen['rendered']['regular']['results'] or []
    required = {(w, t) for w in (390, 834, 1440) for t in ('light', 'dark')}
    note = '@support-case-reopening'

    def valid_dialog(record, name):
        d = record.get('dialogs', {}).get(name, {})
        return (d.get('width', 0) > 0 and d.get('height', 0) > 0
                and d.get('pageOverflow') == 0 and d.get('dialogOverflow') == 0)

    def retained(record):
        p = record.get('preserved', {})
        return (record.get('confirmedFrom') == 'Reopen to call' and p.get('returnToSameCase')
                and p.get('priorClosure') and p.get('priorCalls') == 1 and p.get('eventsAfterReload') == 5)

    def archived(record):
        a = record.get('archive', {})
        return (a.get('returnToSameCase') and a.get('caseOwnerRetained')
                and a.get('retainedClosedUntilDecision') and a.get('requesterCannotDecide')
                and a.get('otherStaffCannotDecide') and set(a.get('decisions', [])) == {'declined','approved'})

    def checkpoint(light, dark, subject, scope, ids, gap, maximum=4, source_only=False):
        pair = (light, dark)
        if not any({light,dark} <= node_ids(line) for line in docs[reopen_path]):
            if source_only:
                return
            raise ValueError(f'Missing paired reopening citation for {pair}')
        prior = records.pop(pair, None)
        seen = set()
        subjects_by_build = defaultdict(set)
        outcomes_observed = set()
        complete_by_build = defaultdict(set)
        for observation in observations:
            if observation.get('kind') not in {'partial','completed'}:
                raise ValueError('Expected a regular-app checkpoint with an explicit completion scope.')
            r = observation['record']
            point = (r['width'], r['theme'])
            if point not in required:
                continue
            subject_match = False
            sufficient = False
            if subject in {'closed-call-log','reopen-form','reopen-receipt'}:
                subject_match = valid_dialog(r,subject)
                sufficient = subject_match and retained(r)
            elif subject in {'archive-reopen-form','archive-save-failed','supervisor-review-required','review-request-receipt'}:
                subject_match = valid_dialog(r,subject)
                sufficient = subject_match and archived(r)
            elif subject == 'same-case-overview':
                subject_match = retained(r) or archived(r)
            elif subject == 'archived-entry':
                subject_match = valid_dialog(r,'archive-reopen-form') or archived(r)
            if subject_match:
                seen.add(point)
                subjects_by_build[observation.get('entrySha256') or 'unrecorded build'].add(point)
            if sufficient:
                outcomes_observed.add(point)
            # Combining size/theme evidence from different binaries would overstate the result.
            build = observation.get('entrySha256') or ''
            if sufficient and observation['kind'] == 'completed' and re.fullmatch(r'[a-f0-9]{64}',build):
                complete_by_build[build].add(point)
        complete = any(points == required for points in complete_by_build.values())
        stage = min(maximum,4 if complete else 3 if seen else 0)
        suffix = ''
        if seen:
            def scope_for_build(build, points):
                where=', '.join(f'{w} {t}' for w,t in sorted(points, key=lambda p: (-p[0],p[1]!='light')))
                identity=build[:8] if len(build)==64 else build
                return f'{where} ({identity})'
            suffix=' Measured at '+', '.join(scope_for_build(b,p) for b,p in sorted(subjects_by_build.items()))+'.'
        if seen and not outcomes_observed:
            entry_scopes={'reopen-form':'Opened the short reason form from closed call history.',
                          'reopen-receipt':'Displayed the reopening receipt for the selected case.',
                          'archive-reopen-form':'Opened the archived form and entered the reason and details.',
                          'archive-save-failed':'Displayed the failed save after submitting the archived reopening form.',
                          'supervisor-review-required':'Displayed the older-case review requirement and its recipient controls.',
                          'review-request-receipt':'Displayed the receipt for the requested supervisor review.'}
            scope=entry_scopes.get(subject,scope)
        if stage==0:
            scope = 'Source actions traced. This reopening interaction has no regular-app viewport measurement.'
        elif stage==3 and maximum==4:
            gap = 'Regular-app evidence does not yet establish this journey across all six viewport and appearance combinations. '+gap
        if stage==4 and subject=='reopen-receipt':
            gap = 'Other actions on the destination case and any telephony event remain outside this receipt.'
        if stage==4 and subject=='archive-reopen-form':
            gap = 'The operational supervisor decision and proposed SLA policy remain separate.'
        add(light,dark,note,None,stage,scope+suffix,ids if stage >= 3 else '',gap)
        current = records[pair]
        if prior:
            previous_stage = STAGES.index(prior[0])
            if previous_stage >= 3:
                main, secondary = (current,prior) if stage >= previous_stage else (prior,current)
                related_refs[pair]=secondary[3]
                tests = ', '.join(dict.fromkeys(s.strip() for s in (prior[1]+', '+current[1]).split(',') if s.strip()))
                # Shared source forms already carry measured calls or ownership workflows.
                # Their original scenario and evidence remain independently discoverable.
                records[pair]=(main[0],tests,prior[2]+' '+current[2],main[3],current[4])
            elif previous_stage == 1 and stage == 0:
                # An existing demonstrated gap remains a gap while there is only source evidence.
                related_refs[pair]=current[3]
                records[pair]=prior
            else:
                related_refs[pair]=prior[3]
    checkpoint('2763:2491','2763:2462','closed-call-log','Closed case history offers Reopen to call.',
               'OPS-SUPPORT-REOPEN-01','Device telephony and earlier provider event history remain unavailable.')
    checkpoint('2775:71318','2775:71292','reopen-form','Enter a reopening reason from the closed log and confirm the selected case.',
               'OPS-SUPPORT-REOPEN-01, OPS-SUPPORT-REOPEN-03','The source short-path guard requires a separately verified Figma repair.')
    checkpoint('2775:71370','2775:71344','reopen-receipt','Read the saved receipt and return to the same case with its earlier closure and call.',
               'OPS-SUPPORT-REOPEN-01','Check closure, calls, ownership and reload for the named journey.')
    checkpoint('2762:66704','2762:66672','archive-reopen-form','Preserve the archived case, reopening reason, details and owner through the direct flow.',
               'OPS-SUPPORT-REOPEN-01, OPS-SUPPORT-REOPEN-REVIEW-01','Check direct and outside-window submissions on the same case.')
    checkpoint('2761:66919','2761:66890','archive-save-failed','Recover the editable archived-case draft or replay its exact command after a lost receipt.',
               'OPS-SUPPORT-REOPEN-03, OPS-SUPPORT-REOPEN-REVIEW-02','The reopening failure path is separate from the earlier case-owner handoff test.')
    checkpoint('2762:66765','2762:66736','supervisor-review-required','After the allowed window, select another eligible supervisor and submit the request.',
               'OPS-SUPPORT-REOPEN-REVIEW-01, OPS-SUPPORT-REOPEN-REVIEW-02','The subsequent supervisor decision has no dedicated source design.')
    checkpoint('2762:66823','2762:66794','review-request-receipt','Dismiss the request receipt with the case still closed and verify the named review outcome.',
               'OPS-SUPPORT-REOPEN-REVIEW-02, OPS-SUPPORT-REOPEN-REVIEW-03','The operational decision screen has no dedicated source design.')
    checkpoint('1335:710','1335:314','same-case-overview','The selected case reopens, retains its history and can be revisited.',
               'OPS-SUPPORT-REOPEN-01','The whole reopened overview and response deadline remain unverified.',maximum=3)
    checkpoint('1334:659','1334:263','archived-entry','The archived case action opens the longer form.',
               'OPS-SUPPORT-REOPEN-01','The full archived overview composition remains unverified.',maximum=3,source_only=True)
    checkpoint('2779:13201','2779:12517','other-closed-entry','',
               '','The separate closed overview composition still needs its own normal-app verification.',maximum=0,source_only=True)

source_note='report-schedule-and-access'
if CHECKPOINT + source_note + '.md' in docs:
    # These records trace prototype actions and isolated service behavior. They do not
    # certify a rendered interaction, even when a component test covers the same input.
    for light,dark,scope in [
        ('2907:83130','2907:83083','Schedule creator and supported draft controls traced.'),
        ('2907:83306','2907:83271','Delivery frequency and its return action traced.'),
        ('2907:83377','2907:83341','Schedule review and confirmation controls traced.'),
        ('2907:83439','2907:83413','Receipt returns to the selected saved schedule.'),
        ('3418:2819','3418:2789','Approval and decline confirmation controls traced.'),
        ('3418:2841','3418:2811','Recorded decision receipt and destination traced.'),
        ('3413:4943','3413:4112','Privileged-user directory source and KPI navigation traced.')
    ]:
        add(light,dark,'@'+source_note,None,0,scope,'','Regular-app desktop and companion interaction comparison remains open.')
    pair=('3413:1619','3413:788')
    src=CHECKPOINT+source_note+'.md'
    hits=[n for n,line in enumerate(docs[src],1) if set(pair)<=node_ids(line)]
    assert len(hits)==1 and pair in records
    related_refs[pair]=f'{src}#L{hits[0]}'

report_path = CHECKPOINT + 'report-schedule-workflow.md'
if report_path in docs:
    report = json.loads(read(CHECKPOINT + 'report-schedule-workflow.json'))
    sessions = report['sessions']
    captures = report['dialogMeasurements']
    expected = {(w, t) for w in (390, 834, 1440) for t in ('light', 'dark')}
    build = report['buildSha256']
    assert re.fullmatch('[0-9a-f]{64}', build)
    assert len(sessions) == 6 and {(r['width'], r['theme']) for r in sessions} == expected
    assert len({r['selectedSchedule'] for r in sessions}) == 6
    assert all(r['persistedSchedules'] == 1 and r['saveAttempts'] == 2
               and r['retainedRecipientCount'] == 1 and r['confirmedRunCount'] == 0
               and r['externalDeliveries'] == 0 and r['retryUsedSameKey']
               and r['unavailableReadObserved'] for r in sessions)
    assert report['authoritativeRecipientDeliveryCount'] is None
    served_reports = report.get('separatelyServedReportsVerification')
    assert len(captures) == 54
    for decision in report['caseScopes']:
        stage = decision['subject']
        pair = tuple(decision['pair'])
        previous = records.pop(pair, None)
        if stage in {'register', 'selected'}:
            # Each is a verified destination or entry within a larger workspace.
            level = 3
        else:
            assert list(pair) == report['sourceAndHandoff']['pairs'][stage][:2]
            observations = [r for r in captures if r['stage'] == stage]
            assert len(observations) == 6
            assert {(r['viewport'], r['theme']) for r in observations} == expected
            for obs in observations:
                assert obs['reference'] == pair[obs['theme'] == 'dark']
                assert obs['footerFullyVisible'] and obs['horizontalOverflow'] == [0, 0, 0]
                assert obs['keyboardPrimary']['focused'] and obs['keyboardPrimary']['focusVisible']
                assert obs['keyboardPrimary']['centerReceivesPointer']
                assert re.fullmatch('[0-9a-f]{64}', obs['sha256'])
                assert obs['viewport'] != 1440 or obs['fullDesktopSizeMatched']
            # Keeping the draft exercised one path of the discard confirmation.
            # A focus test cannot certify that the destructive path discarded the draft.
            level = 3 if stage == 'discard' else 4
        add(*pair, '@report-schedule-workflow', None, level, decision['scope'],
            decision['id'], decision['gap'])
        if previous:
            assert STAGES.index(previous[0]) < level
            related_refs[pair] = previous[3]


    if served_reports:
        # Destructive confirmation was measured through the preview's browser-local
        # transport. It has independent scope from the database-backed cancel action.
        fixture = served_reports['verification']['hosted']['scenarios']
        assert len(fixture) == 6 and {(r['width'], r['theme']) for r in fixture} == expected
        assert all(r['recipientRemovalAndRestore'] and r['dialogs']['removeRecipient']['primaryKeyboardReachable']
                   and r['outgoingMutations'] == 0 for r in fixture)
        removal = served_reports['additionalSourceRemovalFrames']
        assert [f['id'] for f in removal][:2] == ['2908:5163', '2908:5137']
        scope = report['exampleRemovalScope']
        add('2908:5163', '2908:5137', '@report-schedule-workflow', None, 3,
            scope['scope'], scope['id'], scope['gap'])

if 'checkpoints/2026-12-04/report-delivery-history.md' in docs:
    history = json.loads(read('checkpoints/2026-12-04/report-delivery-history.json'))
    expected = {(width, theme) for width in (1440, 834, 390) for theme in ('light', 'dark')}
    observed = history['normal']
    assert len(observed) == 6 and {(row['width'], row['theme']) for row in observed} == expected
    assert all(row['listMeasure']['documentOverflow'] == 0 and row['originalRecipients'] == 2
               and row['confirmedDeliveries'] is None and row['zeroRecipientRun'] == 0 for row in observed)
    add('2912:91607', '2912:90849', 'checkpoints/2026-12-04/report-delivery-history', None, 4,
        'Select a scheduled run, inspect its original recipients, recover a failed read and download its recorded CSV.',
        'OPS-REPORT-HISTORY-01, OPS-REPORT-HISTORY-02, OPS-REPORT-HISTORY-03',
        'Provider outcomes, retry and remaining visual differences are recorded separately.')
    related_refs[('2912:91607', '2912:90849')] = 'checkpoints/2026-12-04/scheduled-report-files.md'
elif 'checkpoints/2026-12-04/scheduled-report-files.md' in docs:
    add('2912:91607', '2912:90849', 'checkpoints/2026-12-04/scheduled-report-files', None, 1,
        'The file download is verified through schedule details.', 'OPS-REPORT-FILE-03',
        'Dedicated history, selected recipient and retry outcomes require their own workflows.')

delivery_doc = 'checkpoints/2026-12-04/report-recipient-retry'
if delivery_doc + '.md' in docs:
    delivery = json.loads(read(delivery_doc + '.json'))
    seen = delivery['normal']
    assert len(seen) == 6 and {(r['width'], r['theme']) for r in seen} == expected
    assert all(r['confirmedInboxDeliveries'] is None and r['lostReceiptReplayedWithSameKey']
               and r['measurements']['confirm']['regionOverflow'] == 0 for r in seen)
    add('2909:83481', '2909:83455', delivery_doc, None, 4,
        'Cancel or confirm the entire reviewed failed set for the selected run; recover the receipt and recheck the original file.',
        'OPS-REPORT-DELIVERY-06, OPS-REPORT-DELIVERY-BATCH', 'The app lists the actual recipient names in the confirmation.')
    add('2912:93184', '2912:92362', delivery_doc, None, 3, 'Inspect a selected recipient rejection and the current retryable scope.',
        'OPS-REPORT-DELIVERY-05', 'Full inspector and Update recipients action.')
    add('2912:94825', '2912:94003', delivery_doc, None, 3, 'Read a recorded retrying handoff and retained recipient history.',
        'OPS-REPORT-DELIVERY-05', 'Full composition and run activity.')
    add('2909:83528', '2909:83507', delivery_doc, None, 3, 'Hold the actual guarded request, then read its queued receipt.',
        'OPS-REPORT-DELIVERY-06', 'Provider processing state and dismissal while processing.')
    add('2909:83627', '2909:83601', delivery_doc, None, 1, 'A subsequent rejection can be retried on the selected run.',
        gap='Standalone needs-attention outcome.')
    add('2909:83575', '2909:83549', delivery_doc, None, 1, 'Provider acceptance is observed separately from recipient confirmation.',
        gap='Confirmed inbox delivery and matching outcome overlay.')

tracking_doc = 'checkpoints/2026-12-05/dispatch-service-health'
if tracking_doc + '.md' in docs:
    tracking = json.loads(read(tracking_doc + '.json'))
    layouts = {(width, theme) for width in (390, 834, 1440) for theme in ('light', 'dark')}
    for suite in ('normal', 'ownerServed'):
        assert {(r['width'], r['theme']) for r in tracking[suite]} == layouts
    assert all(r['retry'] == 'restored' for r in tracking['normal'])
    add('3712:257548', '3712:257186', tracking_doc, None, 3,
        'Selected trip tracking before departure, missing or stale position, failed read and recovery.',
        tracking['scenario'], 'Vehicle diagnostics, fuel, ETA and full-frame parity remain open.')

# Credit only the bounded, measured action for the source pair.
review_day = 'checkpoints/2026-12-05/'
new_journeys = [
    ('3413:1619', '3413:788', 'access-and-receipts', 'OPS-ACCESS-REVIEW-01/04', 'Requested and retained payment export access.', 'Other privilege families and historical coverage.'),
    ('3418:2819', '3418:2789', 'access-and-receipts', 'OPS-ACCESS-REVIEW-02/03', 'Assigned reviewer confirms approval or declines renewal.', 'Physical passkey ceremonies.'),
    ('3418:2841', '3418:2811', 'access-and-receipts', 'OPS-ACCESS-REVIEW-02/03', 'Return to retained decision and check original expiry.', 'Other export types.'),
    ('2909:83685', '2909:83653', 'access-and-receipts', 'OPS-REPORT-MAIL-01/02', 'Selected receiving-mail-server receipt and whole-run file.', 'Inbox placement, reading and retention.'),
    ('2777:83595', '2777:82815', 'support-next-reply', 'OPS-SUPPORT-REPLY-01/02/03', 'Filter by recorded next reply, select case and retain observation on reload.', 'First-response SLA and complete companion design.'),
]
gap_doc = review_day + 'incident-sla-schedule-gap'
if gap_doc + '.md' in docs:
    baseline = json.loads(read(gap_doc + '.json'))
    assert len(baseline['normal']) == 2 and all(s['incidentScopeOptions'] == 0 for s in baseline['normal'])
    add('2906:4059', '2906:2789', gap_doc, None, 1,
        'Source shows an incident SLA schedule. Normal creator only offers network performance.',
        baseline['scenario'], 'Case-linked response evidence and the incident SLA scheduled scope.')
for light, dark, chapter, ids, scope, gap in new_journeys:
    doc = review_day + chapter
    if doc + '.md' not in docs:
        continue
    evidence = json.loads(read(doc + '.json'))
    if chapter == 'support-next-reply':
        normal, served = evidence['normal'], evidence['served']
        assert len(evidence['mixed']) == 12 and all(row['readBeyondFirstPage'] for row in normal)
    else:
        suite = evidence['mail-receipts' if light == '2909:83685' else 'access-reviews']
        normal, served = suite['normal'], suite['servedV41']
    for sessions in (normal, served):
        assert len(sessions) == 6 and {(row['width'], row['theme']) for row in sessions} == {(w, t) for w in (390, 834, 1440) for t in ('light', 'dark')}
    pair = (light, dark)
    previous = records.pop(pair, None)
    if previous:
        related_refs.setdefault(pair, previous[3])
    add(light, dark, doc, None, 4, scope, ids, gap)

# Audit potentially missed exact pair references, including reports of gaps. Never promote
# a pair simply because its IDs co-occur, or substitute one appearance's ID for the other.
referenced = set()
for lines in docs.values():
    for line in lines:
        ids = node_ids(line)
        if len(ids) >= 2:
            referenced.update(pair for pair in rows if set(pair) <= ids)
assert referenced <= records.keys(), ('Classify new paired citations', referenced - records.keys())

args.output.mkdir(parents=True, exist_ok=True)
columns = ['workspace', 'pair_name', 'light', 'dark', 'evidence_level', 'test_ids',
           'checked_scope', 'evidence_link', 'outstanding', 'light_design', 'dark_design']
default = (STAGES[0], '', '', '', 'Frame-specific interaction evidence unavailable.')
if reopen_path in docs:
    columns += ['additional_evidence_link']
groups = defaultdict(Counter)
with (args.output / 'desktop-pair-evidence.csv').open('w', newline='') as stream:
    writer = csv.writer(stream, lineterminator='\n')
    writer.writerow(columns)
    for w in workspaces:
        for s in w['states']:
            pair = (s['light'], s['dark'])
            stage, ids, scope, ref, gap = records.get(pair, default)
            href = '../' + ref if ref else ''
            designs = [figma_base + node.replace(':', '-') for node in pair]
            extra = ['../'+related_refs[pair] if pair in related_refs else ''] if reopen_path in docs else []
            writer.writerow([w['workspace'], s['name'], *pair, stage, ids, scope, href, gap, *designs, *extra])
            groups[w['workspace']][stage] += 1

print('Inventory SHA-256:', sha256(read('desktop-states.json').encode()).hexdigest())
print('Workspace | ' + ' | '.join(STAGES) + ' | total')
for name, counts in groups.items():
    print(' | '.join([name, *(str(counts[k]) for k in STAGES), str(sum(counts.values()))]))
total = sum(groups.values(), Counter())
print(' | '.join(['All', *(str(total[k]) for k in STAGES), str(sum(total.values()))]))

with (args.output / 'desktop-pair-coverage.md').open('w') as out:
    def paragraph(sentence):
        out.write(sentence + '\n\n')

    paragraph('# Desktop pair evidence coverage')
    paragraph(f"Of the {len(rows)} unique light/dark pairs, {total['partial interaction'] + total['tested journey']} "
              f"have frame-specific interaction evidence. {total['tested journey']} have a measured named journey "
              "through the regular app and disposable PostgreSQL at desktop, tablet and phone sizes in both appearances. "
              "A tested action can coexist with outstanding controls on the same screen. The overall completion "
              "percentage is unavailable. [All pairs and their evidence](desktop-pair-evidence.csv) · "
              "[Design inventory](../desktop-states.json)")
    descriptions = [
        ('Source only', 'The inventory identifies both frames. Frame-specific application evidence is unavailable.'),
        ('Reported gap', 'A cited review records a specific unverified operation.'),
        ('Layout only', 'Chromium measured workspace regions. The underlying actions require separate evidence.'),
        ('Partial interaction', 'A recorded action covers part of a frame, or the UI fixture and database test ran separately.'),
        ('Tested journey', 'The linked note traces the named user action across both appearances with a measured frame or dialog and a verified result in the regular app using disposable PostgreSQL.'),
    ]
    out.write('| Evidence level | Pairs | Meaning |\n| --- | ---: | --- |\n')
    for name, meaning in descriptions:
        out.write(f'| {name} | {total[name.lower()]} | {meaning} |\n')
    out.write('\n')
    paragraph('## Distribution')
    out.write('| Workspace | Source only | Reported gap | Layout only | Partial interaction | Tested journey | Total |\n'
              '| --- | ---: | ---: | ---: | ---: | ---: | ---: |\n')
    for name, counts in [*groups.items(), ('All', total)]:
        out.write('| ' + ' | '.join([name, *(str(counts[k]) for k in STAGES), str(sum(counts.values()))]) + ' |\n')
    out.write('\n')
    paragraph('## How to read a row')
    paragraph('The CSV keeps the same workspace order and names as the source inventory. A pair is identified by both source IDs. '
              'The two design links open the exact Figma frames. The evidence link is relative to this directory and points to the applicable passage of the review note. '
              'The note links to measurements, captures or tests. Some earlier notes identify the test by filename alone. '
              'The test-ID column is empty in those rows. A blank outstanding field means the cited assessment has no additional recorded gap for that row.')
    paragraph('A successful layout check, one source ID, a Figma navigation link or a provider-wide test count cannot establish a paired workflow result. '
              'The index counts each pair once at its strongest evidenced level. An entire screen can be signed off only after verifying all applicable controls, appearances, data states and their consequences. '
              'The aggregate here counts scoped evidence. It cannot establish how many complete-product workflows are ready for a pull request.')
    paragraph('The fleet-company presentation destination `3512:156674` / `3512:156376` and the dedicated cancellation overlays '
              '`4073:4353` / `4073:4345` have separate evidence outside the frozen list. The external operator portal had no dedicated companion reference. '
              '[Finance dialogs](../checkpoints/2026-12-03/finance-plan-records.md) · [Fleet references](../route-operator-contact.md)')
    if records[('825:573', '770:564')][0] == 'partial interaction':
        paragraph('The Settings search uses dark detail `770:660` within the dark overview `770:564`. '
                  'Its light overview is `825:573`. The search evidence covers this control. '
                  '[Settings search](../checkpoints/2026-12-03/search-and-fleet.md)')
    else:
        paragraph('The Settings search note cites dark `770:660`. This snapshot pairs light `825:573` with overview `770:564`. '
                  'Search behavior has independent evidence. This snapshot credits only layout to that exact pair. '
                  '[Settings search](../checkpoints/2026-12-03/search-and-fleet.md)')
    if calls_path in docs:
        paragraph('The case-call evidence covers selecting a verified case contact, opening an intercepted telephone link, '
                  'saving a staff-reported outcome and reading the call log. The 18 role-specific ringing, connection and '
                  'terminal overlays remain open. Recording “No answer” is an observed staff action. The device call result '
                  'has no independent measurement in this workflow. [Call scope and source references](../checkpoints/2026-12-03/support-case-calls.md)')
    if reopen_path in docs:
        paragraph('The reopening record identifies each observed viewport and appearance. Where new evidence shares a frame with '
                  'an earlier call-history or handoff scenario, the CSV links both notes. Supervisor decisions have no dedicated design pair. '
                  '[Reopening evidence](../checkpoints/2026-12-03/support-case-reopening.md)')
    if reopen_path in docs and reopen.get('phoneDeadlineGlyphs'):
        paragraph('At 390 × 844 px the archived-form note’s layout box extended 3 px beyond the scroll body. '
                  'The complete last 80 × 9 px of painted text was identical before and after scrolling in each appearance, '
                  'with 2.5 px of clearance and zero painted pixels outside. This fixture measurement is recorded separately '
                  'from app workflow coverage. [Source observations](../checkpoints/2026-12-03/support-case-reopening.json)')
    if report_path in docs:
        paragraph('Reports includes a signed schedule-creation journey, recovery from a lost receipt and return to the selected schedule. The owner-private example also exercises the cancellation and confirmation paths for a recipient. A delivered report requires separate evidence. [Report dialogs, measurements and open controls](../checkpoints/2026-12-03/report-schedule-workflow.md)')
    if 'checkpoints/2026-12-04/scheduled-report-files.md' in docs:
        paragraph('Scheduled run files retain their service dates and trip counts. The owner download passed independently of the dedicated Figma delivery history workspace. [Scheduled CSV evidence](../checkpoints/2026-12-04/scheduled-report-files.md)')
    if 'checkpoints/2026-12-04/report-delivery-history.md' in docs:
        paragraph('Delivery history now has a measured run-selection journey. Its evidence covers filters, original recipients, the selected CSV and read recovery. [History evidence and remaining controls](../checkpoints/2026-12-04/report-delivery-history.md)')
    if delivery_doc + '.md' in docs:
        paragraph('Recipient-level history and the guarded batch retry retain the selected run and original file. [Retry evidence and outstanding delivery states](../checkpoints/2026-12-04/report-recipient-retry.md)')
    paragraph('## Replay')
    digest = sha256(read('desktop-states.json').encode()).hexdigest()
    paragraph('From the repository root, run the script below at the revision containing this index. It reads the committed '
              'evidence tree, checks the unique IDs and each cited pair, then writes the index to the chosen directory. '
              f'The indexed desktop register has SHA-256 `{digest}`. '
              '[Index builder and reviewed mappings](build-pair-index.py)')
    out.write('```sh\npython3 apps/ops/review/pair-inventory/build-pair-index.py --repo . --output /tmp/ops-pair-index\n```\n')
