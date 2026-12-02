/**
 * The pure parts, without the engine: the cell encoding, the feed's reading
 * of the dashboard, the recall block, the footer's words, and the fox.
 */
import { describe, expect, test } from 'claude-code/testing'

import { decodeCells, encodeCells, isRasterSafe } from '../hooks/cells'
import {
  UNKNOWN_ONBOARDING,
  classify,
  countToday,
  dateOf,
  decisionFor,
  firstSentence,
  hm,
  firingIds,
  firingTitle,
  humanDates,
  mechFirings,
  openedIds,
  parseOnboarding,
  parseOnboardingMarker,
  parseRecallBlock,
  savedItems,
  savedSince,
  mechMoments,
  feltWords,
  MECH_FRESH_MS,
  shortDir,
  surfacedIds,
  wrap,
  otherStore,
  parseStoreMarker,
} from '../hooks/feed'
import { foxSvg } from '../hooks/fox-svg'
import { cells, ellipsizeCells, padCells } from '../hooks/width'
import { headRight } from '../hooks/desktop'
import { parseGlance } from '../hooks/feed'
import { leadDate } from '../hooks/sections'
import { FOOTER_ITEMS, footerLines, normAvatar, resumeWords, statusFor } from '../hooks/words'
import {
  BUSY_MAX_MS,
  MECH,
  NOTE_SPAN_MS,
  STAGE_COLS,
  TEXT_256,
  WORK,
  advance,
  fineCell,
  fineCells,
  halfCells,
  momentSteps,
  newDirector,
  normDetail,
  pickTier,
  PNG_FRAMES,
  pngName,
  poseOf,
  runningAgents,
  runs,
  sextantBits,
  sextantGlyph,
  stageRows,
  stepKey,
  isMechMoment,
  FEEL,
  FOCUS,
  SESSION as FOX_SESSION,
  hex6,
  feelingOf,
  isFeelMoment,
  pickVariant,
  topFeeling,
  topMech,
  textHex,
  trigger,
  SLEEP,
  laidFx,
  pngPixels,
  PNG_SCALE,
  PNG_SIZE,
} from '../hooks/fox'
import { FOX_NATIVE } from '../hooks/fox-art-native'
import { FOX_FINAL } from '../hooks/fox-art'
import { SEXTANT_FRAMES } from '../hooks/fox-art-sextant'
import { hookConfig, lookup, parentOf, parseRegistry, settingsHookConfig, under } from '../hooks/scopes'
import { MECHS } from '../hooks/mechanisms'
import { MORE, OPEN_MAX_LINES, bar, clip, heading, layoutBody, openedLines, textOf, wrapN } from '../hooks/sections'
import { CLASSIC_HINT, CLASSIC_HINT_SHORT, TAIL_HINT, quietTail } from '../hooks/tail'
import { P, applyTheme, cozy, normTheme, tron } from '../hooks/theme'
import type { BodyState } from '../hooks/sections'
import { DECISION_T3, EVENTS, RECALL_BLOCK, SESSION, T0, ev } from './world'

describe('cells', () => {
  test('encode and decode round-trip; the alphabet is standard padded base64', () => {
    const words = Uint32Array.of(0x2588, 0xff8800, 0x01000000, 0x2847, 0x00e5ff, 0x001e2c)
    const b64 = encodeCells(words)
    expect(b64).toMatch(/^[A-Za-z0-9+/]+=*$/)
    expect(b64.length % 4).toBe(0)
    expect([...decodeCells(b64)]).toEqual([...words])
    // one orange cell, as the engine's own example writes it
    expect(encodeCells(Uint32Array.of(0x2588, 0xff8800, 0x01000000))).toBe('iCUAAACI/wAAAAAB')
  })

  test('a wide character is not Raster-safe; braille, blocks and the switch caps are', () => {
    expect(isRasterSafe(0x4e00)).toBe(false)
    for (const cp of [0x2800, 0x28ff, 0x2590, 0x258c, 0xe0b6, 0xe0b4, 0x25c6, 0x20]) expect(isRasterSafe(cp)).toBe(true)
  })
})

describe('the feed', () => {
  test('an event proves a mechanism or is left out; this session’s in plain words, the night’s, and other sessions’ marked', () => {
    const rows = EVENTS.map(e => classify(e, SESSION))
    expect(rows[0]).toMatchObject({ mech: 'salience', word: 'kept', text: 'The sidebar draws the brain in braille', who: 'here', twinIds: ['mem:mem_aaaa1111'], memory: { id: 'mem_aaaa1111', title: 'The sidebar draws the brain in braille' } })
    expect(rows[1]).toMatchObject({ mech: 'retrieval', word: 'recalled', text: '2 came to mind', who: 'here', more: ['Release notes go out on Fridays', 'Publishing waits for a review'] })
    expect(rows[2]).toMatchObject({ mech: 'retrieval', who: 'other', twinIds: ['turn:sess-older:7'] })
    expect(rows[3]).toBeNull() // a quiet turn
    expect(rows[4]).toMatchObject({ mech: 'dreaming', mechs: ['dreaming'], word: 'dreamed', who: 'night', dream: 'drm_test0001' })
    expect(rows[5]).toMatchObject({ mech: 'decay', word: 'faded', memory: { id: 'mem_fade0001', title: 'An old plan that faded' } })
    expect(rows[6]).toMatchObject({ mech: 'consolidation', word: 'became core' })
    expect(rows[7]).toBeNull() // a sleep check that faded nothing
    expect(rows[0]?.mechs).toEqual(['salience'])
    expect(rows[1]?.mechs).toEqual(['retrieval'])
    expect(classify(EVENTS[0]!, 'another-session')?.who).toBe('other')
    // a contradiction a session settled is that session's, not the night's
    const settled = (actorId: string) => ({ seq: 1, at: T0, name: 'contradiction.settled', text: 'A session settled a contradiction.', detail: [{ key: 'actor', value: 'session' }, { key: 'actorId', value: actorId }] })
    expect(classify(settled(SESSION), SESSION)?.who).toBe('here')
    expect(classify(settled('sess-else'), SESSION)?.who).toBe('other')
    expect(classify({ ...settled('x'), detail: [{ key: 'actor', value: 'dream' }] }, SESSION)?.who).toBe('night')
  })

  test('one event, every mechanism it proves: its own mechanism first, the rest in `mechs`', () => {
    // a mood-matched recall (2026-10-10 live: 7 of the last 40 turns): Retrieval's row, Emotion lit too
    const mood = ev(501, 'recall.decision', 'On turn 4 I kept “Choosing the cores” as a footnote.', 1, {
      session: SESSION, turn: '4', surfacedCount: '0', footnoteCount: '2', moodMatched: '1',
    })
    const recalled = classify(mood, SESSION)!
    expect(recalled).toMatchObject({ mech: 'retrieval', mechs: ['retrieval', 'emotional'], word: 'recalled', text: '2 came to mind', who: 'here' })
    // a mood match the render trimmed to nothing shown is still Emotion's, said as such
    const trimmed = classify({ ...mood, detail: mood.detail.map(d => (d.key === 'footnoteCount' ? { ...d, value: '0' } : d)) }, SESSION)!
    expect(trimmed).toMatchObject({ mech: 'emotional', mechs: ['emotional'], text: '1 brought closer by a matching mood' })
    // a dream that merged near-copies and wrote a gist (live: 10 of the last 21 dreams wrote one)
    const dream = ev(502, 'dream.changed', 'In a dream I changed 47 things (1 merge, 20 link, 20 replayed, 2 gist, 3 feeling-now).', 1, {
      applied: '49', merge: '1', gist: '2', link: '20', 'nominate-core': '2',
    })
    const dreamed = classify(dream, SESSION)!
    expect(dreamed).toMatchObject({ id: 'seq:502', mech: 'dreaming', word: 'dreamed', who: 'night' })
    expect(dreamed.mechs).toEqual(['dreaming', 'episodic-semantic', 'interference', 'consolidation'])
    // a gist alone is Gist's and Dreaming's; a dream that changed nothing and suggested nothing proves none
    expect(classify(ev(503, 'dream.changed', 'In a dream I changed 1 thing (1 gist).', 1, { applied: '1', gist: '1' }))?.mechs).toEqual(['dreaming', 'episodic-semantic'])
    expect(classify(ev(504, 'dream.changed', 'In a dream I changed nothing; 8 were refused.', 1, { applied: '0', refused: '8' }))).toBeNull()
    expect(classify(ev(505, 'dream.changed', 'It suggested 1 memory for the core.', 1, { applied: '0', 'nominate-core': '1' }))?.mechs).toEqual(['dreaming'])
    // a DECLARED settle is Reconsolidation's alone; a confirmed slot (a detected door) is Interference's
    // alone; a dream merge's rows count as the merge (Group 2b, review 10 C6): never under both
    const changed = ev(506, 'contradiction.settled', 'The dream settled a contradiction as changed.', 1, { how: 'changed', actor: 'dream' })
    expect(classify(changed)).toMatchObject({ mech: 'reconsolidation', mechs: ['reconsolidation'], word: 'settled' })
    expect(classify(ev(507, 'contradiction.settled', 'Settled as open.', 1, { how: 'open', actor: 'dream' }))?.mechs).toEqual(['reconsolidation'])
    expect(classify(ev(511, 'contradiction.settled', 'A newer state confirmed.', 1, { how: 'changed', actor: 'dream', source: 'slot' }))).toMatchObject({ mech: 'interference', mechs: ['interference'], word: 'replaced' })
    expect(classify(ev(512, 'contradiction.settled', 'Merged.', 1, { how: 'changed', actor: 'dream', source: 'dream-merge' }))).toBeNull()
    // a band move is one or the other, never both
    expect(classify(ev(508, 'band.transition', 'Faded.', 1, { site: 'decay', direction: 'down' }))?.mechs).toEqual(['decay'])
    // Every crossing is written at the decay site (2026-10-20): a move up there is a rise;
    // the crossing into identity is the promotion's echo, and a recurve is the build's.
    expect(classify(ev(509, 'band.transition', 'Rose.', 1, { site: 'decay', direction: 'up', to: 'semantic', cause: 'input' }))?.mechs).toEqual(['consolidation'])
    expect(classify(ev(510, 'band.transition', 'Crossed into identity.', 1, { site: 'decay', direction: 'up', to: 'identity', cause: 'promoted' }))).toBeNull()
    expect(classify(ev(513, 'band.transition', 'Recurved.', 1, { site: 'decay', direction: 'up', to: 'semantic', cause: 'recurve' }))).toBeNull()
    // a dream that only folded lights Interference and Consolidation; its settles are the fold's
    expect(classify(ev(514, 'dream.changed', 'Folded.', 1, { applied: '2', fold: '2' }))?.mechs.slice().sort()).toEqual(['consolidation', 'dreaming', 'interference'])
    expect(classify(ev(515, 'contradiction.settled', 'Folded.', 1, { how: 'changed', actor: 'dream', source: 'fold' }))).toBeNull()
  })

  test('a turn’s decision row: which memories were said in full, found by this session and the turn', () => {
    expect(surfacedIds(DECISION_T3)).toEqual(['mem_sur00001'])
    expect(decisionFor([EVENTS[1]!, DECISION_T3], SESSION, 3)).toBe(DECISION_T3)
    expect(decisionFor([DECISION_T3], 'sess-else', 3)).toBeUndefined()
    expect(decisionFor([DECISION_T3], SESSION, 4)).toBeUndefined()
    expect(surfacedIds(ev(1, 'recall.decision', '', 0, { surfaced: 'not json' }))).toEqual([])
  })

  test('the twelve mechanisms, by the website’s names, schemas not built', () => {
    expect(MECHS.map(m => m.short)).toEqual([
      'Salience', 'Emotion', 'Forgetting', 'Interference', 'Retrieval', 'Association',
      'Prospective', 'Consolidation', 'Dreaming', 'Reconsolidation', 'Gist', 'Schemas',
    ])
    expect(MECHS.filter(m => m.notBuilt).map(m => m.id)).toEqual(['schema'])
  })

  test('the recall block: what came to mind and what was quietly available', () => {
    const wrapped = `<system-reminder>\nUserPromptSubmit hook additional context: ${RECALL_BLOCK}\n</system-reminder>`
    expect(parseRecallBlock(wrapped)).toEqual({
      turn: 3,
      surfaced: ['Mike chose 35 columns on 2026-10-10: width is scarce'],
      footnotes: [{ title: 'Release notes go out on Fridays', id: 'mem_rel00001' }],
    })
    expect(parseRecallBlock('<system-reminder>a wake, no recall</system-reminder>')).toBeNull()
  })

  test('the footnote lane reads under every OQ4 header step, old transcripts included', () => {
    for (const header of [
      'Quietly available (ignorable):',
      'Quietly available (ignorable; expand an id with recall before citing one):',
      'Quietly available (may be relevant; expand an id with recall before citing one):',
    ]) {
      const text = ['<!-- counterparts:recall t=2 -->', '', header, '- Release notes go out on Fridays [mem_rel00001]', '<!-- counterparts:recall/end surfaced=0 footnotes=1 affect=0 bytes=1 -->'].join('\n')
      expect(parseRecallBlock(text)?.footnotes).toEqual([{ title: 'Release notes go out on Fridays', id: 'mem_rel00001' }])
    }
  })

  test("footnotes with a standing: the lead becomes a word, the id is the memory's own (the last before any trailing pointers), the pointers are dropped", () => {
    const block = (...items: string[]): string =>
      ['<!-- counterparts:recall t=4 -->', '', 'Quietly available (ignorable; expand an id with recall before citing one):', ...items.map(i => `- ${i}`), '<!-- counterparts:recall/end surfaced=0 footnotes=3 affect=0 bytes=1 -->'].join('\n')
    expect(
      parseRecallBlock(
        block(
          'Earlier (now [mem_new00001]): The pane was 40 columns [mem_old00001]',
          'Unsettled \u2014 may be out of date, see [mem_other001]: Releases go out on Fridays [mem_rel00001]',
          'The pane is 35 columns [mem_cur00001] (earlier: [mem_old00002])',
          'The rail is gone [mem_rail0001] (corrects [mem_rail0000])',
          'A title with no id at all',
          'Linked: Earlier (now [mem_new00002]): The fox sat left [mem_fox00001]',
          'Corrected by [mem_fix00001]: Bars were cells [mem_bar00001] (disagrees with [mem_bar00002])',
          'Earlier (now [mem_new00003]); Unsettled \u2014 may be out of date, see [mem_oth00002]: Two leads [mem_two00001]',
          'Journal: A plain chapter [epi_chap0001]',
        ),
      )?.footnotes,
    ).toEqual([
      { title: 'Earlier: The pane was 40 columns', id: 'mem_old00001' },
      { title: 'Unsettled: Releases go out on Fridays', id: 'mem_rel00001' },
      { title: 'The pane is 35 columns', id: 'mem_cur00001' },
      { title: 'The rail is gone', id: 'mem_rail0001' },
      { title: 'A title with no id at all', id: null },
      // the memory's own id is the last one before any trailing pointers, whatever the lead or frame word holds
      { title: 'Linked: Earlier: The fox sat left', id: 'mem_fox00001' },
      { title: 'Corrected: Bars were cells', id: 'mem_bar00001' },
      { title: 'Earlier: Two leads', id: 'mem_two00001' },
      { title: 'Journal: A plain chapter', id: 'epi_chap0001' },
    ])
  })

  test('saved: note, chapter and session_end under either server name; an update names what it replaces; a refused one saves nothing', () => {
    const note = savedItems('mcp__counterparts__note', { title: 'Sidebar shipped', text: 'long' }, '{"stored":true,"id":"mem_new00001"}', T0, 1)
    expect(note).toEqual([{ key: 'live:1:0', id: 'mem_new00001', title: 'Sidebar shipped', at: T0, replaces: null, replacesId: null, kind: 'new', text: 'long' }])
    expect(savedItems('mcp__counterparts__note', { title: 'Newer', updates: 'mem_old00001' }, '{"stored":true,"id":"mem_n2"}', T0, 2)[0]).toMatchObject({ kind: 'update', replacesId: 'mem_old00001' })
    // `how: open` keeps both: no replacement; a held update (looked unrelated) settled nothing
    expect(savedItems('mcp__counterparts__note', { title: 'Beside', updates: 'mem_old00001', how: 'open' }, '{"stored":true}', T0, 3)[0]?.kind).toBe('new')
    expect(savedItems('mcp__counterparts__note', { title: 'Held', updates: 'mem_old00001' }, '{"stored":true,"settled":{"ok":false,"held":true}}', T0, 4)[0]?.kind).toBe('new')
    // a chapter is a journal entry, not a saved memory
    expect(savedItems('mcp__plugin_counterparts_counterparts__chapter', { title: 'Day 18' }, '{}', T0, 5)).toEqual([])
    const end = savedItems('mcp__counterparts__session_end', { memories: [{ title: 'One', text: 'a' }, { text: 'Two, from its text\nsecond line' }, { title: 'Three', updates: 'mem_old00001' }] }, '{"deposited":3}', T0, 6)
    expect(end.map(s => [s.title, s.kind])).toEqual([['One', 'new'], ['Two, from its text', 'new'], ['Three', 'update']])
    expect(savedItems('mcp__counterparts__session_end', { memories: [{ title: 'x' }] }, '{"deposited":0}', T0, 7)).toEqual([])
    expect(savedItems('mcp__counterparts__note', { text: 'x' }, '{"stored":false,"reason":"duplicate"}', T0, 8)).toEqual([])
    // `remember` is the new name (2026-10-10); `note` still answers
    expect(savedItems('mcp__counterparts__remember', { title: 'Renamed door' }, '{"stored":true,"id":"mem_new00002"}', T0, 11)).toEqual([{ key: 'live:11:0', id: 'mem_new00002', title: 'Renamed door', at: T0, replaces: null, replacesId: null, kind: 'new' }])
    expect(savedItems('mcp__counterparts__remember', { title: 'Held', updates: 'mem_old00001' }, '{"stored":true,"settled":{"ok":false,"held":true}}', T0, 12)[0]?.kind).toBe('new')
    expect(savedItems('mcp__counterparts__recall', { question: 'x' }, '{}', T0, 9)).toEqual([])
    expect(savedItems('mcp__other__note', { text: 'x' }, '{}', T0, 10)).toEqual([])
  })

  test('a recall that opens memories by address: its ids, or a handle that is an id', () => {
    expect(openedIds('mcp__counterparts__recall', { ids: ['mem_a1', 'nonsense', 'mem_b2'] })).toEqual({ ids: ['mem_a1', 'mem_b2'], handle: null })
    expect(openedIds('mcp__counterparts__recall', { handle: 'mem_c3' })).toEqual({ ids: ['mem_c3'], handle: null })
    expect(openedIds('mcp__counterparts__recall', { handle: 'Release notes go out on Fridays' })).toEqual({ ids: [], handle: 'Release notes go out on Fridays' })
    expect(openedIds('mcp__counterparts__recall', { question: 'x', mode: 'facts' })).toEqual({ ids: [], handle: null })
    expect(openedIds('mcp__counterparts__note', { ids: ['mem_a1'] })).toEqual({ ids: [], handle: null })
  })

  test('times fired today from the feed (an older dashboard): rows on the day, a dream’s rows once, counts that a poll adds to', () => {
    const rows = [...EVENTS, ev(402, 'dream.changed', 'Changed 5.', 599, { applied: '5', merge: '1' }, 'drm_test0001')]
      .map(e => classify(e, SESSION))
      .filter((r): r is NonNullable<typeof r> => r !== null)
    const day = dateOf(T0)
    const first = countToday(rows, day, dateOf)
    expect(first.counts).toMatchObject({ salience: 1, retrieval: 2, decay: 1, consolidation: 2, dreaming: 1, interference: 1, schema: null, prospective: 0 })
    // the same dream again (a poll's new row of it) is not a second firing
    const again = countToday([classify(ev(403, 'dream.journaled', 'x', 1, {}, 'drm_test0001'))!], day, dateOf, first.counts, first.dreams)
    expect(again.counts['dreaming']).toBe(1)
    expect(countToday(rows, '2026-10-08', dateOf).counts['salience']).toBe(0)
  })

  test('a mechanism’s firings: what each was about, the memories it names, never its counts; a firing that names nothing is left out', () => {
    // a recall: each memory that came to mind or sat in the footnotes, by id, read whole later
    const retrieval = mechFirings([...EVENTS, DECISION_T3], 'retrieval')
    expect(retrieval.map(f => [f.word, firingIds(f), f.memoryId])).toEqual([
      ['came to mind', ['mem_sur00001'], 'mem_sur00001'],
      ['came to mind', ['mem_rel00001'], 'mem_rel00001'],
    ])
    expect(retrieval.map(f => f.key)).toEqual(['497.0', '497.1'])
    // the row's quoted titles stand until the full ones are read
    expect(firingTitle(retrieval[0]!, {})).toBe('The sidebar is 35 columns wide')
    expect(firingTitle(retrieval[0]!, { mem_sur00001: 'The sidebar is 35 columns wide, measured' })).toBe('The sidebar is 35 columns wide, measured')
    // a fade names its memory; a sleep cycle's counts name none
    expect(mechFirings(EVENTS, 'decay').map(f => [f.word, firingTitle(f, {})])).toEqual([['faded', 'An old plan that faded']])
    // a settle: which holds over which; revision pressure: which argued with which
    const settle = ev(500, 'contradiction.settled', 'settled', 1, { how: 'changed', source: 'slot', holds: '"The new rule" [mem_new00001]', over: '"The old rule" [mem_old00001]' }, 'ctr_x')
    expect(mechFirings([settle], 'interference').map(f => [f.word, firingTitle(f, {})])).toEqual([['replaced', 'The new rule holds over The old rule']])
    const pressure = ev(501, 'revision.pressure', 'argued', 1, { targetId: '"Han\'s promise" [mem_tgt00001]', challengerId: '"Han replied" [mem_chl00001]' }, null)
    expect(firingTitle(mechFirings([pressure], 'reconsolidation')[0]!, {})).toBe("Han replied argued with Han's promise")
    // counts only: a look-up, a link flush, a flagged pair
    const counted = [
      ev(502, 'mcp.recall', '4 memories were opened in full, by name.', 1),
      ev(503, 'associate.flush', '2 pairs of memories that were used together got more connected.', 1, { rows: '4', deposited: '2' }),
      ev(504, 'contradiction.flagged', 'A dream flagged two memories that disagree.', 1, {}, 'ctr_y'),
    ]
    expect(mechFirings(counted, 'retrieval')).toEqual([])
    expect(mechFirings(counted, 'association')).toEqual([])
    expect(mechFirings(counted, 'interference')).toEqual([])
    // a dream: its first sentence (Dreaming); its merges and patterns from the dream's own changes
    const dream = {
      id: 'drm_test0001', date: '2026-10-09', day: 18, journal: 'I dreamed the rail became a river. It carried titles.',
      changes: [
        { action: 'merge', said: 'merged 3 near-copies into one', memories: [{ id: 'mem_mrg00001', text: 'Merging needs his go' }, { id: 'mem_mrg00002', text: 'a copy' }] },
        { action: 'gist', said: 'wrote down a pattern', memories: [{ id: 'mem_gst00001', text: 'Dreamed: a pattern' }] },
        { action: 'merge', said: 'merged', undone: true, memories: [{ id: 'mem_und00001', text: 'undone' }] },
      ],
    }
    const changed = ev(402, 'dream.changed', 'In a dream I changed 5 things.', 599, { applied: '5', merge: '1', gist: '1' }, 'drm_test0001')
    expect(mechFirings([...EVENTS, changed], 'dreaming', [dream]).map(f => [f.word, firingTitle(f, {}), f.memoryId, f.text])).toEqual([
      ['dreamed', 'I dreamed the rail became a river.', null, 'I dreamed the rail became a river. It carried titles.'],
    ])
    expect(mechFirings([changed], 'consolidation', [dream]).map(f => firingTitle(f, {}))).toEqual(['Merging needs his go'])
    expect(mechFirings([changed], 'episodic-semantic', [dream]).map(f => firingTitle(f, {}))).toEqual(['Dreamed: a pattern'])
    // a dream not read: nothing to name
    expect(mechFirings([changed], 'consolidation', [])).toEqual([])
    // a memory with no title at all is left out, never shown as an id
    expect(firingTitle({ key: '1.0', seq: 1, at: 0, word: 'kept', parts: [{ id: 'mem_x', title: null }], memoryId: 'mem_x', text: '' }, {})).toBeNull()
  })

  test('dates in titles, at display time: today’s dropped, any other short and human', () => {
    const now = new Date(2026, 9, 10, 15, 0).getTime()
    expect(humanDates('Sidebar shipped (2026-10-10)', now)).toBe('Sidebar shipped')
    expect(humanDates('2026-10-10: the call', now)).toBe('the call')
    expect(humanDates('Writer and reflection (Mike, 2026-10-10)', now)).toBe('Writer and reflection (Mike)')
    expect(humanDates('A second prod read on 2026-10-10 morning', now)).toBe('A second prod read this morning')
    expect(humanDates('Telling a dream (agreed 2026-09-27, held lightly)', now)).toBe('Telling a dream (agreed Sep 27, held lightly)')
    expect(humanDates('An old thing 2025-01-05', now)).toBe('An old thing Jan 5 2025')
    expect(hm(new Date(2025, 0, 5, 9, 0).getTime(), now)).toBe('Jan 5 2025')
  })

  test('short dates in titles (10-09) read the same way, as this year’s; numbers that are not dates are left alone', () => {
    const now = new Date(2026, 9, 10, 15, 0).getTime()
    // dates: each spelling the live titles use
    expect(humanDates('Han (10-09)', now)).toBe('Han (Oct 9)')
    expect(humanDates('10-09: the wake review', now)).toBe('Oct 9: the wake review')
    expect(humanDates('Wake fix landed 10-09', now)).toBe('Wake fix landed Oct 9')
    expect(humanDates('Coordinator day 10-09, wave 1', now)).toBe('Coordinator day Oct 9, wave 1')
    expect(humanDates('Mike parked it (Mike, 09-30)', now)).toBe('Mike parked it (Mike, Sep 30)')
    expect(humanDates('Release day 12-31.', now)).toBe('Release day Dec 31.')
    // today's, dropped as an ISO today is
    expect(humanDates('Sidebar shipped (10-10)', now)).toBe('Sidebar shipped')
    expect(humanDates('10-10: the call', now)).toBe('the call')
    expect(humanDates('Writer and reflection (Mike, 10-10)', now)).toBe('Writer and reflection (Mike)')
    // not dates: left as written
    for (const t of [
      'Era PR (#377) gap',
      'PR #10-09 merged',
      'counterparts 0.3.16 published',
      'v0.10-12 notes',
      'v10-09 build',
      'met at 10:09',
      'checked 10:09-10:30',
      'a span 10-09:30 long',
      'ISO 2026-10-09 stays ISO-shaped only once',
      '10-09-2026 written the other way',
      'a 10-20 lines cap',
      '10-12 cells wide',
      'about 10-20% faster',
      'impossible 13-09 and 02-30',
      'rows 10-099 and 100-09',
      'id mem_10-09a',
      'see ~/notes/10-09.md',
    ]) {
      expect(humanDates(t, now)).toBe(t.startsWith('ISO') ? 'ISO Oct 9 stays ISO-shaped only once' : t)
    }
  })

  test('the quiet tail always ends with how to open the sidebar; the newest thing is shortened to keep it whole', () => {
    const tail = quietTail('stored: Mike likes ponies (2026-10-09)', 80, T0)
    expect(tail).toBe('stored: Mike likes ponies · /counterparts opens it')
    const long = quietTail(`remembered: ${'a long title '.repeat(10)}`, 60, T0)
    expect(long.endsWith(' · /counterparts opens it')).toBe(true)
    expect(cells(long)).toBeLessThanOrEqual(60)
    expect(quietTail('stored: x', 20, T0)).toBe('/counterparts opens it')
    expect(quietTail(null, 80, T0)).toBe('Watching quietly · nothing new yet · /counterparts opens it')
    expect(quietTail('stored: x', null, T0)).toBe('stored: x · /counterparts opens it')
  })

  test('the tail: a title, then as much of its words as fit, cut at a word; the classic screen points at /tui fullscreen', () => {
    const body = 'Mike plays pickup basketball on Tuesday nights and hikes most weekends'
    const end = ' · /counterparts opens it'
    expect(quietTail('Stored “Pets”', 100, T0, 'Mike likes ponies', undefined)).toBe(`Stored “Pets” — Mike likes ponies${end}`)
    const cut = quietTail('Stored “Pets”', 60, T0, body)
    expect(cut).toBe(`Stored “Pets” — Mike plays pickup…${end}`)
    expect(cells(cut)).toBeLessThanOrEqual(60)
    // no room for a few words: the title alone; a clipped title takes no body
    expect(quietTail('Stored “Pets”', 44, T0, body)).toBe(`Stored “Pets”${end}`)
    expect(quietTail(`Stored “${'long title '.repeat(10)}”`, 60, T0, body).includes(' — ')).toBe(false)
    expect(quietTail('Stored “Pets”', 100, T0, 'Mike likes ponies', CLASSIC_HINT)).toBe('Stored “Pets” — Mike likes ponies · /tui fullscreen shows the memory sidebar')
    expect(quietTail(null, 80, T0, undefined, CLASSIC_HINT)).toBe('Watching quietly · nothing new yet · /tui fullscreen shows the memory sidebar')
    // never wider than the room the engine leaves (cols less its hint prop less 32), at 80, 100 and 120 columns, either hint, any body
    const bodies = [undefined, 'x', 'a'.repeat(200), 'supercalifragilistic '.repeat(20), '日本語のテキストです。'.repeat(20), '😀 emoji 🎉 party '.repeat(15)]
    for (const cols of [80, 100, 120]) for (const hint of [TAIL_HINT, CLASSIC_HINT]) for (const l of ['Stored “Pets”', 'Stored “日本語のタイトル”', `Stored “${'long title '.repeat(10)}”`, null]) for (const b of bodies) {
      const room = cols - 15 - 32
      expect(cells(quietTail(l, room, T0, b, hint))).toBeLessThanOrEqual(room)
    }
    expect(quietTail(null, 33, T0, undefined, CLASSIC_HINT)).toBe(CLASSIC_HINT_SHORT)
  })

  test('a dream: its first sentence and the rest', () => {
    expect(firstSentence('I dreamed the friday evening over again, and the pieces kept lining up. The paper had a model.')).toEqual({
      first: 'I dreamed the friday evening over again, and the pieces kept lining up.',
      rest: 'The paper had a model.',
    })
    expect(firstSentence('No full stop at all')).toEqual({ first: 'No full stop at all', rest: '' })
    expect(firstSentence('“Who said it?” I asked. Then.')).toEqual({ first: '“Who said it?”', rest: 'I asked. Then.' })
  })

  test('a heading’s time: 1:35 today (the mockups’ clock, no am or pm), a date before today', () => {
    expect(hm(T0, T0)).toBe('1:35')
    expect(hm(new Date(2026, 9, 9, 0, 5).getTime(), T0)).toBe('12:05')
    expect(hm(new Date(2026, 9, 9, 8, 7).getTime(), T0)).toBe('8:07')
    expect(hm(new Date(2026, 9, 8, 22, 0).getTime(), T0)).toBe('Oct 8')
  })

  test('events naming no session (a look-up, a reminder, a link flush): from after this session began, this session’s', () => {
    const at = (minutesAgo: number) => T0 - minutesAgo * 60000
    const lookup = (minutesAgo: number) => ({ seq: 9, at: at(minutesAgo), name: 'mcp.recall', text: 'A deliberate look-up.', detail: [] })
    expect(classify(lookup(5), SESSION, at(30))?.who).toBe('here')
    expect(classify(lookup(60), SESSION, at(30))?.who).toBe('other')
    const reminder = { seq: 10, at: at(1), name: 'prospective.plain', text: 'A reminder was said.', detail: [] }
    expect(classify(reminder, SESSION, at(30))?.who).toBe('here')
    // A flush names no session (live keys, 2026-10-10: reason, day, dayFrom, claims, passes, pairs,
    // rows, blocked, evicted, swept, dropped, pendingDropped, corrupt, stuck, oldestMs, a
    // `contiguity` object whose `sessions` is a count, and since 2026-10-11 `deposited`, the
    // links laid), so it is placed by time like the others.
    const flush = (minutesAgo: number) => ({
      seq: 11, at: at(minutesAgo), name: 'associate.flush', text: '2 pairs got more connected.',
      detail: [{ key: 'reason', value: 'flushed' }, { key: 'rows', value: '4' }, { key: 'deposited', value: '2' }, { key: 'contiguity', value: '{"reason":"buffered","sessions":1}' }],
    })
    expect(classify(flush(1), SESSION, at(30))?.who).toBe('here')
    expect(classify(flush(60), SESSION, at(30))?.who).toBe('other')
  })

  test('widths are terminal cells: a wide character takes two, so wrapping and padding never overrun', () => {
    expect(cells('abc')).toBe(3)
    expect(cells('記憶')).toBe(4)
    expect(cells('🧠 brain')).toBe(8)
    expect(cells('e\u0301')).toBe(1) // e and a combining accent: one cell
    for (const line of wrap('記憶の窓 memory window 記憶記憶記憶記憶記憶', 10)) expect(cells(line)).toBeLessThanOrEqual(10)
    expect(cells(ellipsizeCells('記憶記憶記憶', 7))).toBeLessThanOrEqual(7)
    expect(cells(padCells('記憶', 6))).toBe(6)
  })

  test('wrap keeps words whole and cuts only a word longer than the line', () => {
    expect(wrap('the quick brown fox jumps', 10)).toEqual(['the quick', 'brown fox', 'jumps'])
    expect(wrap('abcdefghijkl', 5)).toEqual(['abcde', 'fghij', 'kl'])
  })
})

test('a folder as a person says it: a home folder as ~', () => {
  expect(shortDir('/Users/mike/random')).toBe('~/random')
  expect(shortDir('/home/mike')).toBe('~')
  expect(shortDir('/Users/mikeother')).toBe('~')
  expect(shortDir('/work/project')).toBe('/work/project')
  expect(shortDir('/Users')).toBe('/Users')
  expect(shortDir(null)).toBe('this folder')
})

describe('the scope registry, read as the hooks read it', () => {
  test('entries: a bad one is skipped by itself; a file that is not a registry holds none', () => {
    const text = JSON.stringify({
      version: 1,
      scopes: {
        '/a': { mode: 'paused', since: '2026-10-09', resumeTo: 'on' },
        '/b': { mode: 'sleepy', since: '2026-10-09' },
        '/c': { mode: 'off' },
        'claude-desktop:': { mode: 'off', since: '2026-10-09' },
        '/d': { mode: 'observer', since: '2026-10-09', note: 'reads only' },
      },
    })
    expect(parseRegistry(text)).toEqual({ '/a': 'paused', '/d': 'observer' })
    expect(parseRegistry('{"version":2,"scopes":{"/a":{"mode":"off","since":"x"}}}')).toEqual({})
    expect(parseRegistry('not json')).toEqual({})
    expect(parseRegistry('{"version":1}')).toEqual({})
  })

  test('the longest ancestor governs, segment-aware; two keys for one folder go to the more restrictive', () => {
    const e = (key: string, mode: 'on' | 'observer' | 'off' | 'paused') => ({ key, canonical: key, mode })
    const list = [e('/work', 'paused'), e('/work/project', 'on'), e('/work/pro', 'off')]
    expect(lookup(list, '/work/project/sub')).toEqual({ mode: 'on', matched: '/work/project', canonical: '/work/project' })
    expect(lookup(list, '/work/projects')).toEqual({ mode: 'paused', matched: '/work', canonical: '/work' })
    expect(lookup(list, '/elsewhere')).toEqual({ mode: 'unset', matched: null, canonical: null })
    expect(lookup([e('/x', 'on'), { key: '/x/.', canonical: '/x', mode: 'paused' }], '/x').mode).toBe('paused')
    expect(under('/a/b', '/a/bc')).toBe(false)
  })

  test('which configuration a wired hook names: its own --config after the hook, in every shape an install writes', () => {
    expect(hookConfig('"bun" run "/p/src/adapters/claude-code/bin/hook.ts"')).toBeNull()
    expect(hookConfig('"bun" run "/p/src/adapters/claude-code/bin/hook.ts" --config "/c/claude-code.json"')).toBe('/c/claude-code.json')
    expect(hookConfig('"bun" --no-env-file "--config=/p/src/adapters/empty-bunfig.toml" run "/p/src/adapters/claude-code/bin/hook.ts"')).toBeNull()
    expect(
      hookConfig('"bun" --no-env-file "--config=/p/empty-bunfig.toml" run "/p/src/adapters/claude-code/bin/hook.ts" --config=/c/x.json'),
    ).toBe('/c/x.json')
    expect(hookConfig('"/opt/bin/counterparts" hook --config "/c/y.json"')).toBe('/c/y.json')
    expect(hookConfig('"/opt/bin/counterparts" hook')).toBeNull()
    expect(hookConfig('"/opt/bin/counterparts" dashboard')).toBeUndefined()
    expect(hookConfig('node --import /p/node-hooks.mjs /p/src/adapters/claude-code/bin/hook.ts')).toBeNull()
    expect(hookConfig('"bun" run "/p/other.ts" --config /c/z.json')).toBeUndefined()
    expect(hookConfig('bun run /p/src/adapters/claude-code/bin/hook.ts && echo hi')).toBeUndefined()
    const settings = (command: string) => JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'echo other' }] }], SessionStart: [{ hooks: [{ command }] }] } })
    expect(settingsHookConfig(settings('"bun" run "/p/src/adapters/claude-code/bin/hook.ts" --config "/c/w.json"'))).toBe('/c/w.json')
    expect(settingsHookConfig(settings('"bun" run "/p/src/adapters/claude-code/bin/hook.ts"'))).toBeNull()
    expect(settingsHookConfig(settings('echo nothing of ours'))).toBeUndefined()
    expect(settingsHookConfig('{')).toBeUndefined()
    expect(parentOf('/c/claude-code.json')).toBe('/c')
    expect(parentOf('/claude-code.json')).toBe('/')
  })
})

// ── the body, laid out (the round-3 mockups, 32 text columns) ───────────────

const W = 32
const counts = { salience: 30, emotional: 18, decay: 4, interference: 11, retrieval: 92, association: 22, prospective: 0, consolidation: 4, dreaming: 1, reconsolidation: 10, 'episodic-semantic': 1, schema: null }
const BASE: BodyState = {
  w: W,
  rows: 80,
  now: T0,
  mind: {
    turn: 6,
    at: new Date(2026, 9, 9, 10, 25).getTime(),
    surfaced: [{ id: 'mem_a', title: 'the100 restyle PR #718 behind ?restyle=1, in visual + code review' }],
    footnotes: [
      { id: 'mem_b', title: 'Builder + visual-verifier loop worked on the100 restyle (2026-10-09)' },
      { id: 'mem_c', title: 'the100 wave 2 PRs in fix rounds overnight 2026-10-09', opened: true },
    ],
  },
  saved: [
    { key: 's1', id: 'mem_s1', title: "Mike: use default auto-memory the way a regular user's Claude would, for later on/off comparisons", at: T0, replaces: "Auto-memory MEMORY.md for pwntastic: how it's been used", replacesId: 'mem_r', kind: 'update' },
    { key: 's2', id: 'mem_s2', title: 'Classifier refused a second prod read on 2026-10-10 morning; waiting on Mike', at: T0 - 1, replaces: null, replacesId: null, kind: 'new' },
  ],
  today: { date: '2026-10-09', counts, source: 'dashboard' },
  dream: { id: 'drm_x', at: new Date(2026, 9, 9, 8, 15).getTime(), date: '2026-10-09', first: 'I dreamed the friday evening over again, and the pieces kept lining up.', rest: 'The interpretability paper had a model.' },
  open: null,
  mech: null,
  focus: null,
  dash: 'up',
}

describe('the body, laid out', () => {
  test('a heading: label, a faint rule, the time or count at the right edge; folded, `›`', () => {
    expect(textOf([heading('Memories', '10:25', W)])).toEqual(['Memories ' + '─'.repeat(32 - 9 - 6) + ' 10:25'])
    expect(textOf([heading('Subconscious', '', W)])).toEqual(['Subconscious ' + '─'.repeat(19)])
    expect(textOf([heading('Saved this session', '4', W, { folded: true })])).toEqual(['Saved this session ' + '─'.repeat(9) + ' 4 ›'])
    for (const l of textOf([heading('Mechanisms today', 'times fired', W)])) expect(cells(l)).toBe(W)
  })

  test('wrap past its last line ends at a word with `…`; the first line may be narrower; a clip uses the line to its last cell', () => {
    expect(wrapN('the100 restyle PR #718 behind ?restyle=1, in visual + code review', 32, 3)).toEqual(['the100 restyle PR #718 behind', '?restyle=1, in visual + code', 'review'])
    expect(wrapN("Mike: use default auto-memory the way a regular user's Claude would", 32, 2)).toEqual(['Mike: use default auto-memory', "the way a regular user's Claude…"])
    expect(wrapN('one two three four five six', 10, 99, 7)).toEqual(['one two', 'three four', 'five six'])
    expect(clip('Builder + visual-verifier loop worked on the100', 32)).toBe('Builder + visual-verifier loop…')
    expect(clip('short', 32)).toBe('short')
    expect(cells(clip('記憶記憶記憶記憶記憶記憶記憶記憶記憶', 12))).toBeLessThanOrEqual(12)
  })

  test('half-height bars in half-cell steps, at least one half, on a log scale: 1, 10 and 100 are even steps', () => {
    expect(bar(92, 92, 12)).toBe('▄'.repeat(12))
    expect(bar(1, 92, 12)).toBe('▄▄')
    expect(bar(46, 92, 12)).toBe('▄'.repeat(10))
    expect(bar(0, 92, 12)).toBe('▖')
    const len = (v: number) => [...bar(v, 999, 30)].length
    expect(len(10) - len(1)).toBeGreaterThan(5)
    expect(Math.abs(len(100) - len(10) - (len(10) - len(1)))).toBeLessThanOrEqual(3)
  })

  test('the five sections in order, a blank row between; no line over the width, and no line starts with a bullet, a gutter or an indent but a saved item’s dot', () => {
    const lines = textOf(layoutBody(BASE).lines)
    const heads = lines.filter(l => /^[A-Z][A-Za-z ]+ ─/.test(l)).map(l => l.split(' ─')[0])
    expect(heads).toEqual(['Memories', 'Subconscious', 'Saved this session', 'Mechanisms today', 'Last Dream'])
    expect(lines.slice(0, 4)).toEqual([
      'Memories ' + '─'.repeat(17) + ' 10:25',
      'the100 restyle PR #718 behind',
      '?restyle=1, in visual + code',
      'review',
    ])
    // the time is on Memories; each footnote on up to three lines, today's date dropped from its title
    const sub = lines.indexOf('Subconscious ' + '─'.repeat(19))
    expect(lines.slice(sub + 1, sub + 5)).toEqual(['Builder + visual-verifier loop', 'worked on the100 restyle', 'the100 wave 2 PRs in fix rounds', 'overnight today ↗ opened'])
    const s = lines.findIndex(l => l.startsWith('Saved this session'))
    expect(lines.slice(s + 1, s + 7)).toEqual([
      '● Mike: use default auto-memory',
      "the way a regular user's Claude",
      'would, for later on/off…', // three lines at most
      '● Classifier refused a second',
      'prod read on Oct 10 morning;', // another day's date, short
      'waiting on Mike',
    ])
    expect(lines.join(' ')).not.toContain('replaces') // only when opened
    expect(lines.some(l => l.startsWith('Schemas'))).toBe(false) // not built: not drawn
    expect(lines.find(l => l.startsWith('Prospective'))).toMatch(/^Prospective\s+0$/)
    const d = lines.findIndex(l => l.startsWith('Last Dream'))
    expect(lines[d]).toBe('Last Dream ' + '─'.repeat(16) + ' 8:15')
    expect(lines.slice(d + 1)).toEqual(['I dreamed the friday evening', 'over again, and the pieces kept', 'lining up.'])
    for (const l of lines) {
      expect(cells(l)).toBeLessThanOrEqual(W)
      expect(/^\s+\S/.test(l)).toBe(false)
      expect(/^[·•│▏◐▎]/.test(l)).toBe(false)
    }
    expect(lines.join('\n')).not.toMatch(/\+\d+ more|earlier:|nothing in full|reminded of|saw the titles|on the dashboard/)
  })

  test('nothing said in full: no Memories section, the time on Subconscious; nothing saved: no Saved section', () => {
    const lines = textOf(layoutBody({ ...BASE, mind: { ...BASE.mind!, surfaced: [] }, saved: [] }).lines)
    expect(lines[0]).toBe('Subconscious ' + '─'.repeat(13) + ' 10:25')
    expect(lines.some(l => l.startsWith('Memories') || l.startsWith('Saved'))).toBe(false)
  })

  test('folding to fit: saved items fewer, one at a time, each keeping its lines, then their heading; the dream shortens; a folded section keeps its heading and count', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ ...BASE.saved[1]!, key: `k${String(i)}`, title: `Saved item ${String(i)} with a title long enough to wrap twice over` }))
    expect(layoutBody({ ...BASE, saved: many, rows: 64 }).folds).toEqual([])
    const tall = layoutBody({ ...BASE, saved: many, rows: 41 })
    expect(tall.folds).toEqual(['saved shows 5'])
    // never one line each, cut: every item shown keeps its words (two lines here), its dot on the first only
    const t = textOf(tall.lines)
    const s0 = t.findIndex(l => l.startsWith('Saved this session'))
    expect(t.slice(s0 + 1, s0 + 11)).toEqual(Array.from({ length: 5 }, (_, i) => [`● Saved item ${String(i)} with a title long`, 'enough to wrap twice over']).flat())
    expect(t.some(l => l.startsWith('● ') && l.endsWith('…'))).toBe(false)
    // two rows fewer take one item away, its two lines, rather than a line from each
    expect(layoutBody({ ...BASE, saved: many, rows: 39 }).folds).toEqual(['saved shows 4'])
    // a long session's list draws twelve at most, its heading the whole count
    const dozens = Array.from({ length: 40 }, (_, i) => ({ ...BASE.saved[1]!, key: `d${String(i)}`, title: `Item ${String(i)}` }))
    const all = textOf(layoutBody({ ...BASE, saved: dozens, rows: 200 }).lines)
    expect(all.filter(l => l.startsWith('● Item')).length).toBe(12)
    expect(all).toContain('Saved this session ' + '─'.repeat(10) + ' 40')
    const short = layoutBody({ ...BASE, saved: many, rows: 29 })
    const lines = textOf(short.lines)
    expect(lines.length).toBeLessThanOrEqual(29)
    expect(lines.find(l => l.startsWith('Saved this session'))).toBe('Saved this session ' + '─'.repeat(9) + ' 9 ›')
    expect(short.folds).toContain('saved folded')
    // a section clicked open from its folded heading stays open; another folds instead
    const kept = textOf(layoutBody({ ...BASE, saved: many, rows: 29, focus: 'saved' }).lines)
    expect(kept.filter(l => l.startsWith('● Saved item')).length).toBeGreaterThan(0)
    expect(kept.length).toBeLessThanOrEqual(29)
    // an opened saved item is never folded away
    const open = textOf(layoutBody({ ...BASE, saved: many, rows: 40, open: { key: 'saved:k8', id: 'mem_s2', status: 'ready', title: 'The ninth, opened', text: 'Its own words.', meta: 'fact · learned Oct 9', at: T0 } }).lines)
    expect(open).toContain('● The ninth, opened')
    expect(open).toContain('fact · learned Oct 9')
  })

  test('an opened dream keeps its words while the saved list goes down to two; then its excerpt shortens', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ ...BASE.saved[1]!, key: `k${String(i)}`, title: `Saved item ${String(i)} with a title long enough to wrap twice over` }))
    const dream = { ...BASE.dream!, rest: 'The interpretability paper had a model that writes its reasoning toward whatever answer the hint gives it. Mike said he weighs his words because I lean toward agreeing, and more after that.' }
    const open = { key: 'dream', id: null, status: 'ready' as const, title: null, text: '', meta: null, at: T0 }
    const roomy = layoutBody({ ...BASE, saved: many, dream, open, rows: 36 })
    expect(roomy.folds).toEqual(['chart folded', 'saved shows 5'])
    expect(textOf(roomy.lines).join(' ')).toContain('more after that.')
    const tight = layoutBody({ ...BASE, saved: many, dream, open, rows: 28 })
    expect(tight.folds).toEqual(['chart folded', 'saved shows 2', 'dream excerpt 7 lines'])
  })

  test('an opened mechanism lists what its firings were about, grouped under what and when; an opened dream is the dream itself', () => {
    const mech = { id: 'decay' as const, status: 'ready' as const, at: T0, events: [
      { key: '3.0', seq: 3, at: new Date(2026, 9, 9, 8, 7).getTime(), word: 'faded', title: 'Writer and reflection are different jobs; both write the page for now, and the rest', memoryId: 'mem_1', text: '' },
      { key: '2.0', seq: 2, at: new Date(2026, 9, 9, 8, 7).getTime(), word: 'faded', title: 'Tiny Castles run 4 counterpart playtest: top findings', memoryId: 'mem_2', text: '' },
    ] }
    const lines = textOf(layoutBody({ ...BASE, mech }).lines)
    const f = lines.findIndex(l => l.startsWith('Forgetting'))
    // each firing's title on up to three lines, back at the left edge
    expect(lines.slice(f + 1, f + 7)).toEqual(['faded at 8:07:', 'Writer and reflection are', 'different jobs; both write the', 'page for now, and the rest', 'Tiny Castles run 4 counterpart', 'playtest: top findings'])
    // a wrapped line a shade softer than a firing's first: no bullet says where one ends
    const ev = layoutBody({ ...BASE, mech }).lines
    const first = ev.findIndex(l => l.segs[0]?.t === 'Writer and reflection are')
    expect(ev[first]?.segs[0]?.c).not.toBe(ev[first + 1]?.segs[0]?.c)
    expect(ev[first]?.key).toBe('ev:3.0')
    // nothing it can name: a plain line, never a count; Association (whose flushes count pairs) says what it does
    expect(textOf(layoutBody({ ...BASE, mech: { ...mech, id: 'decay' as const, events: [] } }).lines)).toContain('nothing lately names a memory')
    const assoc = textOf(layoutBody({ ...BASE, mech: { ...mech, id: 'association' as const, events: [] } }).lines).join(' ')
    expect(assoc).toContain("links memories used together; it doesn't record which yet")
    expect(assoc).not.toContain('nothing lately')
    const dream = textOf(layoutBody({ ...BASE, open: { key: 'dream', id: null, status: 'ready', title: null, text: '', meta: null, at: T0 } }).lines)
    expect(dream.join(' ')).toContain('The interpretability paper')
    expect(dream.join(' ')).not.toMatch(/what changed|merged|faded/)
  })

  test('a click opens in place, whatever the length: up to 20 lines whole; longer, 20 lines, the last ending with a cyan `more` that links to the memory', () => {
    expect(OPEN_MAX_LINES).toBe(20)
    const words = (n: number): string => Array.from({ length: n }, (_, i) => `word${String(i)}`).join(' ')
    const short = { key: 'saved:s2', id: 'mem_s2', status: 'ready' as const, title: 'A short one', text: words(20), meta: 'fact', at: T0 }
    const whole = layoutBody({ ...BASE, rows: 200, open: short }).lines
    expect(textOf(whole).join(' ')).toContain('word19')
    expect(whole.some(l => l.link !== undefined)).toBe(false)
    const long = { ...short, text: words(200) }
    const cut = layoutBody({ ...BASE, rows: 200, open: long }).lines
    const body = cut.filter(l => l.key === 'saved:s2' && l.segs[0]?.c === '#b3bcc5')
    expect(body).toHaveLength(20)
    const last = body[19]!
    expect(last.segs.map(x => x.t).join('')).toMatch(/… more$/)
    expect(last.segs[last.segs.length - 1]).toEqual({ t: MORE, c: '#00e5ff' })
    expect(last.link?.key).toBe('more:mem_s2')
    expect(last.link?.from).toBe(cells(last.segs[0]!.t) + 1)
    expect(cells(last.segs.map(x => x.t).join(''))).toBeLessThanOrEqual(W)
    // folded shorter by a short pane, it still ends with `more`
    const tight = layoutBody({ ...BASE, rows: 30, open: long })
    const tl = tight.lines.filter(l => l.key === 'saved:s2' && l.segs[0]?.c === '#b3bcc5')
    expect(tl.length).toBeLessThan(20)
    expect(tl[tl.length - 1]?.link?.key).toBe('more:mem_s2')
    // a saved update says what it replaces only when opened
    expect(textOf(layoutBody({ ...BASE }).lines).join(' ')).not.toContain('replaces')
    const upd = textOf(layoutBody({ ...BASE, open: { ...short, key: 'saved:s1', id: 'mem_s1' } }).lines)
    expect(upd.join(' ')).toContain("replaces Auto-memory MEMORY.md for pwntastic: how it's been used")
  })

  test('a dream whose journal row was not found: no made-up time today, its date before today', () => {
    const today = textOf(layoutBody({ ...BASE, dream: { ...BASE.dream!, at: null, date: '2026-10-09' } }).lines)
    expect(today.find(l => l.startsWith('Last Dream'))).toBe('Last Dream ' + '─'.repeat(21))
    const before = textOf(layoutBody({ ...BASE, dream: { ...BASE.dream!, at: null, date: '2026-10-07' } }).lines)
    expect(before.find(l => l.startsWith('Last Dream'))).toBe('Last Dream ' + '─'.repeat(15) + ' Oct 7')
  })

  test('no status file yet: the chart says, dim, it is waiting for the first session; no line is a click', () => {
    for (const w of [26, 32, 48, 64]) {
      const laid = layoutBody({ ...BASE, w, today: null, dash: 'down' }).lines
      const lines = textOf(laid)
      const at = lines.findIndex(l => l.startsWith('Mechanisms today'))
      const to = lines.findIndex((l, i) => i > at && l.trim() === '')
      expect(lines.slice(at + 1, to).join(' ')).toBe('Waiting for the first session: memory writes what it did here after a turn.')
      for (const l of laid.slice(at + 1, to)) expect(l.key).toBeUndefined()
      expect(lines.join(' ')).not.toMatch(/dashboard/)
    }
  })

  test('another store’s status file: no numbers, one dim line saying so', () => {
    const laid = layoutBody({ ...BASE, today: null, dream: null, dash: 'other' }).lines
    const lines = textOf(laid)
    const at = lines.findIndex(l => l.startsWith('Mechanisms today'))
    expect(lines.slice(at + 1, at + 3).join(' ')).toBe('The status file is another memory’s.')
    expect(laid[at + 1]?.key).toBeUndefined()
  })

  test('a status file over an hour old says its age where the chart says “times fired”; a fresh one does not', () => {
    const fresh = textOf(layoutBody({ ...BASE, statusAt: BASE.now - 5 * 60000 }).lines)
    expect(fresh.some(l => /^Mechanisms today ─+ times fired$/.test(l))).toBe(true)
    const old = textOf(layoutBody({ ...BASE, statusAt: BASE.now - 3 * 3600000 }).lines)
    expect(old.some(l => /^Mechanisms today ─+ 3 h ago$/.test(l))).toBe(true)
  })
})

describe('the footer and the pause, said (v1)', () => {
  test('at the docked pane’s 32 cells each item is one line, label · command; wider, the long labels', () => {
    const at = (w: number) => footerLines(w).map(l => l.label + l.how)
    // `Dashboard · /counterparts:dashboard` is 35 cells: at 32 its command goes under it, whole
    expect(at(32)).toEqual(['Intro · /counterparts:meet', 'Dash · /counterparts:dashboard', 'Pause · say “pause memory here”', 'Hide · /counterparts quiet'])
    expect(at(40)).toEqual(['5-minute intro · /counterparts:meet', 'Dashboard · /counterparts:dashboard', 'Pause here · say “pause memory here”', 'Hide this · /counterparts quiet'])
    for (const w of [16, 20, 26, 28, 32, 38, 48]) {
      const lines = footerLines(w)
      // never over the width while the longest command fits it; narrower, a command is never cut
      if (w >= 23) for (const l of lines) expect(cells(l.label + l.how)).toBeLessThanOrEqual(w)
      // every command is said whole, on some line
      for (const it of FOOTER_ITEMS) expect(lines.some(l => l.how === it.how)).toBe(true)
    }
    // narrower than an item: its short label, then the command under it, indented
    expect(footerLines(26).map(l => l.label + l.how)).toEqual([
      'Intro · /counterparts:meet', 'Dash', '  /counterparts:dashboard', 'Pause', '  say “pause memory here”', 'Hide · /counterparts quiet',
    ])
  })

  test('paused or off, the footer’s pause line says how to resume instead', () => {
    expect(footerLines(40, true).map(l => l.label + l.how)).toContain('Resume here · say “resume memory here”')
    expect(footerLines(32, true).map(l => l.label + l.how)).toEqual([
      'Intro · /counterparts:meet', 'Dash · /counterparts:dashboard', 'Resume', '  say “resume memory here”', 'Hide · /counterparts quiet',
    ])
    expect(footerLines(32, true).some(l => l.how.includes('pause memory'))).toBe(false)
  })

  test('/counterparts resume says how, and changes nothing; the status line says the same', () => {
    const scope = { mode: 'paused', own: true, setBy: '/w/p', dir: '/w/p', error: null, busy: false, unread: null }
    expect(resumeWords(scope)).toBe('Counterparts memory is paused in /w/p. To resume it, say “resume memory here” to Claude.')
    expect(statusFor(scope)).toBe('⏸ Counterparts memory paused in this folder · say “resume memory here”')
    expect(resumeWords({ ...scope, mode: 'on' })).toBe('Counterparts memory isn\'t paused in /w/p.')
    expect(resumeWords({ ...scope, own: false, setBy: '/w' })).toContain('counterparts scope /w --resume')
    expect(resumeWords({ ...scope, own: false, setBy: "/w/it's here" })).toContain("counterparts scope '/w/it'\\''s here' --resume")
    expect(resumeWords({ ...scope, own: false, setBy: '/w' })).toContain('say “resume memory here” to Claude in a session there')
    expect(resumeWords({ ...scope, mode: 'off' })).toContain("counterparts scope /w/p --on")
    expect(resumeWords({ ...scope, mode: 'unknown' })).toContain('say “resume memory here” to Claude')
  })

  test('the avatar as stored: off stays; the brain an older version stored is the fox', () => {
    expect(normAvatar('off')).toBe('off')
    for (const v of ['fox', 'turning', 'still', undefined, null, 'nope']) expect(normAvatar(v)).toBe('fox')
  })
})

describe('the first meeting', () => {
  test('core’s /api/onboarding is read strictly: anything but one of the five states is unknown', () => {
    expect(parseOnboarding('{"meet":"not_started","where":null,"style":null}')).toEqual({ meet: 'not_started', where: null, style: null })
    expect(parseOnboarding('{"meet":"done","where":"everywhere","style":"straight"}')).toEqual({ meet: 'done', where: 'everywhere', style: 'straight' })
    for (const bad of ['', 'not json', '{"error":"not found"}', '{"meet":"maybe"}', '{"meet":1}', '["done"]', 'null', '"done"']) {
      expect(parseOnboarding(bad)).toEqual(UNKNOWN_ONBOARDING)
    }
  })
  test('the wake’s marker names the state on a line of its own; none, or a state not known, is null', () => {
    expect(parseOnboardingMarker('# Waking up\n<!-- counterparts:onboarding meet=not_started -->\nmore')).toBe('not_started')
    for (const s of ['offered', 'later', 'done', 'skipped'] as const) expect(parseOnboardingMarker(`<!-- counterparts:onboarding meet=${s} -->`)).toBe(s)
    for (const bad of ['', '# Waking up', '<!-- counterparts:onboarding meet=maybe -->', '<!-- counterparts:recall t=3 -->', 'counterparts:onboarding meet=done']) {
      expect(parseOnboardingMarker(bad)).toBeNull()
    }
  })
  test('the wake’s one tag line (2026-10-16): the marker, the store’s and the wake’s head on one line, each read as before', () => {
    const line = 'Now: Fri 16 Oct 2026, 9:37 am MDT\n<!-- counterparts:onboarding meet=done --> <!-- counterparts:store id=st_0123456789abcdef --> <!-- counterparts:wake elements=3 bytes=8885 -->\nCounterparts memory, day 25 · 1,808 memories.'
    expect(parseOnboardingMarker(line)).toBe('done')
    expect(parseStoreMarker(line)).toBe('st_0123456789abcdef')
    // Before a bootstrap line, the two markers alone on the line.
    expect(parseOnboardingMarker('<!-- counterparts:onboarding meet=offered --> <!-- counterparts:store id=st_0123456789abcdef -->\nNo briefing has been composed yet')).toBe('offered')
    // And the three lines of before it, as an older core writes them.
    const old = '<!-- counterparts:onboarding meet=later -->\n<!-- counterparts:store id=st_fedcba9876543210 -->\n<!-- counterparts:wake day=25 elements=3 bytes=8885 -->'
    expect(parseOnboardingMarker(old)).toBe('later')
    expect(parseStoreMarker(old)).toBe('st_fedcba9876543210')
  })
  test('one tag (2026-10-20): meet= and store= inside the wake’s head tag, or the session tag in front of a wake with none', () => {
    const head = 'Now: Tue 20 Oct 2026, 7:40 am MDT\n<!-- counterparts:wake meet=done store=st_0123456789abcdef elements=4 bytes=9030 -->\nCounterparts memory, day 29 · 2,138 memories.'
    expect(parseOnboardingMarker(head)).toBe('done')
    expect(parseStoreMarker(head)).toBe('st_0123456789abcdef')
    const session = '<!-- counterparts:session meet=not_started store=st_fedcba9876543210 -->\nCounterparts: this session was resumed; the wake it was handed when it started (above) still holds.'
    expect(parseOnboardingMarker(session)).toBe('not_started')
    expect(parseStoreMarker(session)).toBe('st_fedcba9876543210')
    // Claude Desktop's wake carries no store field.
    expect(parseOnboardingMarker('<!-- counterparts:wake meet=later elements=1 bytes=99 -->')).toBe('later')
    expect(parseStoreMarker('<!-- counterparts:wake meet=later elements=1 bytes=99 -->')).toBeNull()
    for (const bad of ['<!-- counterparts:wake elements=4 bytes=9030 -->', '<!-- counterparts:wake meet=maybe elements=1 bytes=2 -->', '<!-- counterparts:recall meet=done -->', 'counterparts:wake meet=done']) {
      expect(parseOnboardingMarker(bad)).toBeNull()
    }
    expect(parseStoreMarker('<!-- counterparts:wake store=st_xyz elements=1 bytes=2 -->')).toBeNull()
  })
})

describe('the themes', () => {
  test('tron is the mockups’ palette, exactly; cozy has every key, each a colour; a stored name this version does not know is tron', () => {
    expect(tron).toEqual({
      panel: '#05080c', hi: '#dde3e9', text: '#b3bcc5', mid: '#8e98a2', dim: '#66717c', faint: '#1d262e', head: '#c9d1d8',
      accent: '#00e5ff', accent2: '#ffb347', accentDim: '#0b6f7c',
    })
    expect(Object.keys(cozy).sort()).toEqual(Object.keys(tron).sort())
    for (const v of Object.values(cozy)) expect(v).toMatch(/^#[0-9a-f]{6}$/)
    expect(normTheme('cozy')).toBe('cozy')
    for (const v of ['tron', 'neon', undefined, null, 3]) expect(normTheme(v)).toBe('tron')
  })
  test('applyTheme changes the palette in use, and the body’s lines are drawn in it', () => {
    try {
      applyTheme('cozy')
      expect(P.panel).toBe(cozy.panel)
      const used = new Set(layoutBody(BASE).lines.flatMap(l => l.segs.map(s => s.c)))
      // the neutrals (stage colours on dots and bars are the mechanisms', not the theme's)
      for (const k of ['hi', 'text', 'mid', 'dim', 'faint', 'head'] as const) expect(used.has(tron[k])).toBe(false)
      expect(used.has(cozy.head) && used.has(cozy.dim)).toBe(true)
    } finally {
      applyTheme('tron')
    }
    expect(P).toEqual(tron)
  })
})

// ── the fox ────────────────────────────────────────────────────────────────

/** A seeded random: the schedule's moments and holds the same every run. */
function seeded(seed = 7): () => number {
  let x = seed
  return () => {
    x = (x * 1103515245 + 12345) % 2147483648
    return x / 2147483648
  }
}

describe('the fox', () => {
  test('which way a surface draws it: a picture first; where the engine says it drew its alt, sextants where the font has them, else half-blocks', () => {
    expect(pickTier('terminal', 'auto', {})).toBe('image')
    expect(pickTier('terminal', 'auto', { TERM_PROGRAM: 'Apple_Terminal' })).toBe('image')
    // an Image that drew its alt here: auto stops trying, and draws the next best
    for (const p of ['iTerm.app', 'WezTerm', 'vscode', 'ghostty']) expect(pickTier('terminal', 'auto', { TERM_PROGRAM: p }, true)).toBe('fine')
    expect(pickTier('terminal', 'auto', { TERM: 'xterm-kitty' }, true)).toBe('fine')
    expect(pickTier('terminal', 'auto', { TERM_PROGRAM: 'Apple_Terminal' }, true)).toBe('basic')
    expect(pickTier('terminal', 'auto', {}, true)).toBe('basic')
    // no PNG folder found: never a picture, not even when asked for one
    expect(pickTier('terminal', 'auto', { TERM_PROGRAM: 'iTerm.app' }, false, false)).toBe('fine')
    expect(pickTier('terminal', 'images', {}, false, false)).toBe('basic')
    // an explicit choice stands
    expect(pickTier('terminal', 'images', {}, true)).toBe('image')
    expect(pickTier('terminal', 'fine', {})).toBe('fine')
    expect(pickTier('terminal', 'basic', { TERM_PROGRAM: 'iTerm.app' })).toBe('basic')
    for (const s of ['desktop', 'vscode', 'mobile']) expect(pickTier(s, 'basic', {})).toBe('svg')
    expect(normDetail('images')).toBe('images')
    expect(normDetail('sharp')).toBe('auto')
  })

  test('sextant colours land on their xterm-256 colour whether the terminal rounds (chalk) or takes the nearest; the drawing uses them', () => {
    const LV = [0, 95, 135, 175, 215, 255]
    const rgb = (h: string): number[] => {
      const n = parseInt(h.slice(1), 16)
      return [n >> 16, (n >> 8) & 255, n & 255]
    }
    const chalk = (c: number[]): number[] => c.map(v => LV[Math.round((v / 255) * 5)] ?? -1)
    const nearest = (c: number[]): number[] => c.map(v => LV.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a)))
    for (const target of Object.values(TEXT_256)) {
      const want = rgb(target)
      if (want[0] === want[1] && want[1] === want[2]) continue // a grey: the grey ramp, itself
      for (const v of want) expect(LV.includes(v)).toBe(true)
      const [art] = Object.entries(TEXT_256).find(([, t]) => t === target) ?? ['']
      const spelt = rgb(textHex(art) ?? '')
      expect(chalk(spelt)).toEqual(want)
      expect(nearest(spelt)).toEqual(want)
    }
    // Every coloured sextant palette entry and effect has its colour (black, the outline and white pass as they are).
    const six = (c: string): string => '#' + [...c.slice(1)].map(x => x + x).join('')
    const pass = new Set(['#000000', '#110000', '#ffffff'])
    for (const c of [...FOX_FINAL.sextant.palette, ...Object.values(FOX_FINAL.fxPalette)]) {
      const h = c.length === 4 ? six(c) : c
      if (!pass.has(h)) expect(TEXT_256[h]).toBeDefined()
    }
    const used = new Set(fineCells({ frame: 'idle', fx: [] }).flat().flatMap(c => [c.fg, c.bg]))
    expect(used.has('#a42')).toBe(false)
    expect(used.has(textHex('#a42'))).toBe(true) // the fur: the palette is read from 1 ('1' the outline)
    // every cell's colour is in the palette (the notepad's 'j' is its last colour, not past its end)
    const P = FOX_FINAL.sextant.palette.length
    for (const f of Object.values(SEXTANT_FRAMES) as unknown as { fg: readonly string[]; bg: readonly string[] }[]) {
      for (const ch of [...f.fg, ...f.bg].join('')) if (ch !== '.') expect(parseInt(ch, 36)).toBeLessThanOrEqual(P)
    }
    const pad = new Set(fineCells({ frame: 'note0', fx: [] }).flat().flatMap(c => [c.fg, c.bg]))
    expect(pad.has(textHex('#753'))).toBe(true)
  })

  test('sextants: every pattern has its glyph and back; the four that are not sextants are the space and the block glyphs', () => {
    for (let v = 0; v < 64; v++) expect(sextantBits(sextantGlyph(v))).toBe(v)
    expect([sextantGlyph(0), sextantGlyph(21), sextantGlyph(42), sextantGlyph(63)]).toEqual([' ', '▌', '▐', '█'])
    expect(sextantGlyph(1)).toBe('\u{1FB00}')
    expect(sextantGlyph(62)).toBe('\u{1FB3B}')
    // two colours a cell: the two most frequent; a third goes to the nearer of them
    const c = fineCell(['#ff0000', '#ff0000', '#0000ff', '#0000ff', '#ee0000', null])
    expect([c.fg, c.bg].sort()).toEqual(['#0000ff', '#ff0000'])
    expect(fineCell([null, null, null, null, null, null])).toEqual({ ch: ' ', fg: null, bg: null })
    expect(fineCell(['#abc', null, '#abc', null, '#abc', null])).toEqual({ ch: '▌', fg: '#abc', bg: null })
  })

  test('each tier draws the same frame in its footprint: half-blocks 34 x 15 on a Raster, sextants 34 x 16 in Text runs, the picture a PNG, the desktop an Svg under its size cap', () => {
    const idle = { frame: 'idle', fx: [] }
    expect(decodeCells(halfCells(idle)).length).toBe(STAGE_COLS * 15 * 3)
    expect(stageRows('basic')).toBe(15)
    const fine = fineCells(idle)
    expect(fine.length).toBe(16)
    expect(fine.every(l => l.length === STAGE_COLS)).toBe(true)
    expect(fine.flat().some(c => (c.ch.codePointAt(0) ?? 0) >= 0x1fb00)).toBe(true)
    // runs keep every cell
    for (const l of fine) expect([...runs(l).map(r => r.ch).join('')].length).toBe(STAGE_COLS)
    // a nap's z sits beside the head, inside the stage, in the effect's colour
    const zs = [['zSmall', 'zSmall'], ['z', 'z']] as const
    expect(fineCells({ frame: 'nap1', fx: zs }).flat().some(c => c.fg === textHex('#9be') || c.bg === textHex('#9be'))).toBe(true)
    expect([...decodeCells(halfCells({ frame: 'nap1', fx: zs }))].some((v, i) => i % 3 !== 0 && v === 0x99bbee)).toBe(true)
    // the picture tier's files (art/fox/<key>.png): a frame with its effects, else the frame, else idle
    expect(pngName(idle)).toBe('idle.png')
    expect(pngName({ frame: 'perk', fx: [['spark0', 'spark']] })).toBe('perk+spark0.png')
    expect(pngName({ frame: 'perk', fx: [['nothing', 'spark']] })).toBe('perk.png')
    expect(pngName({ frame: 'no-such', fx: [] })).toBe('idle.png')
    expect(PNG_FRAMES.size).toBe(187) // 86 frames (round 9 added six, its batch 1 seven, batch 2 nineteen, batch 3 eighteen, batch 4 eight) and 101 frame + effect pairs (56 of them batch 1's kits, "!", leaf and trail; 12 batch 2's heart, "?", puff and the cames' sparks; 25 batch 3's dots, check, notes, star, air and ticks; batch 4's effects are laid at run time, no pair)
    const svg = foxSvg(idle, 'iVBORw0KGgo')
    expect(svg.source.length).toBeLessThan(131072)
    // the picture alone: the half-blocks under it showed as a ghost edge on the desktop's light page
    expect(svg.source).not.toContain('<rect')
    expect(svg.source).toContain('data:image/png;base64,')
  })

  test('the schedule: a short first hold, then the tail tip flicks; then still holds of 4–9 s, each ending in one small moment; one wake per change of what is on screen', () => {
    const d = newDirector(0)
    const rand = seeded()
    const first = advance(d, 0, rand)
    expect(first.step.frame).toBe('idle')
    expect(first.next).toBeGreaterThanOrEqual(2000)
    expect(first.next).toBeLessThanOrEqual(4000)
    // the early flick: the tip leans, further, back
    const flick: string[] = []
    let u = first.next
    for (let i = 0; i < 3; i++) {
      const a = advance(d, u, rand)
      flick.push(a.step.frame)
      u = a.next
    }
    expect(flick).toEqual(['tailSmall0', 'tailSmall1', 'tailSmall0'])
    const second = advance(d, u, rand)
    expect(second.step.frame).toBe('idle')
    expect(second.next - u).toBeGreaterThanOrEqual(4000)
    expect(second.next - u).toBeLessThanOrEqual(9000)
    let t = second.next
    let shown = stepKey(second.step)
    const seen: string[] = []
    for (let i = 0; i < 40; i++) {
      const a = advance(d, t, rand)
      // each wake shows something new
      expect(stepKey(a.step)).not.toBe(shown)
      shown = stepKey(a.step)
      seen.push(shown)
      expect(a.next).toBeGreaterThan(t)
      t = a.next
    }
    expect(seen.filter(k => k === 'idle').length).toBeGreaterThan(3)
    expect(new Set(seen).size).toBeGreaterThan(2)
  })

  test('the moments: one ear twitch, the tail tip unhurried, the whole tail rare; round 9 (2026-12-01): tilt, lick and scratch rarer still, sitting only; content by event only', () => {
    expect(momentSteps('ear').map(s => s.frame)).toEqual(['ear'])
    expect(momentSteps('tailSmall').reduce((a, s) => a + s.ms, 0)).toBeGreaterThan(1000)
    const w = FOX_FINAL.schedule.weights as Readonly<Record<string, number>>
    expect(w['tail']).toBeLessThan((w['tailSmall'] ?? 0) / 4)
    expect([w['tilt'], w['lick'], w['scratch']]).toEqual([0.8, 0.4, 0.25])
    expect('content' in w).toBe(false)
    for (const m of ['tilt', 'lick', 'scratch', 'content']) {
      expect(m in WORK.weights).toBe(false)
      expect(m in FOX_FINAL.schedule.lieWeights).toBe(false)
    }
    // no step under the shipped 160 ms floor (the sextant tier redraws the pane at each); each enters and leaves
    // on a face the schedule rests on or a blink, so nothing jumps
    for (const m of ['tilt', 'lick', 'scratch', 'content']) {
      const steps = momentSteps(m)
      expect(steps.every(s => s.ms >= 160)).toBe(true)
      expect(steps.every(s => poseOf(s.frame) === 'sit')).toBe(true)
    }
    expect(momentSteps('lick')[0]?.frame).toBe('blink')
    expect(momentSteps('scratch')[0]?.frame).toBe('blink')
    expect(momentSteps('content')[0]?.frame).toBe('blink')
    // every frame a moment names is drawn in every tier
    for (const steps of Object.values(FOX_FINAL.moments) as unknown as (readonly [string, number])[][]) {
      for (const [f] of steps) {
        expect(f in FOX_FINAL.png.frames && f in SEXTANT_FRAMES && f in FOX_FINAL.half.frames).toBe(true)
        expect(pngName({ frame: f, fx: [] })).toBe(`${f}.png`)
      }
    }
  })

  test('after 45 s with nothing happening he lies down, behind a blink; small moments lying; at 2 min he naps from there; a prompt gets him up', () => {
    const d = newDirector(0)
    const rand = seeded(5)
    let t = 0
    const frames: string[] = []
    while (t < 44000) {
      const a = advance(d, t, rand)
      frames.push(a.step.frame)
      t = a.next
    }
    expect(frames.some(f => f.startsWith('lie'))).toBe(false)
    while (t < 60000) {
      const a = advance(d, t, rand)
      frames.push(a.step.frame)
      t = a.next
    }
    expect(d.mode).toBe('lie')
    // sitting to lying happens behind shut eyes: a blink, then the lying blink
    const i = frames.indexOf('lieBlink')
    expect(frames.slice(i - 1, i + 2)).toEqual(['blink', 'lieBlink', 'lie0'])
    const lying: string[] = []
    while (t < 110000) {
      const a = advance(d, t, rand)
      lying.push(a.step.frame)
      t = a.next
    }
    expect(lying.every(f => f.startsWith('lie'))).toBe(true)
    expect(new Set(lying).size).toBeGreaterThan(2)
    trigger(d, 'prompt', t)
    expect(d.mode).toBe('work') // a prompt puts him to work (2026-10-20); with no turn after it, that ends by itself
    const up: string[] = []
    for (let k = 0; k < 3; k++) {
      const a = advance(d, t, rand)
      up.push(a.step.frame)
      t = a.next
    }
    while (up.length < 8) {
      const a = advance(d, t, rand)
      up.push(a.step.frame)
      t = a.next
    }
    // up behind a blink to the sitting face, he looks up (the head tilt, round 9), then a blink to the alert face
    expect(up).toEqual(['lieBlink', 'blink', 'idle', 'tilt0', 'tilt', 'tilt0', 'blink', 'perk'])
    // the turn answered at once: he rests
    trigger(d, 'turnEnd', t)
    // left alone again: lying from 45 s, the nap at 2 min, asleep from lying behind the lying blink
    const start = t
    const later: string[] = []
    while (t < start + 125000) {
      const a = advance(d, t, rand)
      later.push(a.step.frame)
      t = a.next
    }
    expect(d.mode).toBe('nap')
    const n = later.indexOf('nap0')
    expect(later[n - 1]).toBe('lieBlink')
  })

  test('something comes to mind while he lies: he perks up lying down (a spark beside the lying head), then sits up', () => {
    const d = newDirector(0)
    const rand = seeded(5)
    let t = 0
    while (d.mode !== 'lie' || advance(d, t, rand).step.frame !== 'lie0') t = advance(d, t, rand).next
    trigger(d, 'came', t)
    const a = advance(d, t, rand)
    expect(a.step.frame).toBe('liePerk')
    expect(a.step.fx).toEqual([['spark0', 'sparkLie']])
    const seq: string[] = []
    for (let k = 0; k < 8; k++) {
      const s = advance(d, t, rand)
      seq.push(s.step.frame)
      t = s.next
    }
    expect(seq.slice(-4)).toContain('idle')
    expect(d.mode).toBe('idle')
    // a save mid-glance (sitting) goes through a blink first, so the notepad never jumps from a sideways look
    const e = newDirector(0)
    e.cur = { frame: 'lookL', ms: 1400, fx: [], moment: 'glance' }
    e.until = 10
    trigger(e, 'note', 5)
    expect(advance(e, 5, rand).step.frame).toBe('blink')
  })

  test('after two minutes with nothing happening the fox naps, and a prompt wakes it with a stretch', () => {
    const d = newDirector(0)
    const rand = seeded(3)
    let t = 0
    while (t < 140000) t = advance(d, t, rand).next
    expect(d.mode).toBe('nap')
    trigger(d, 'prompt', t)
    expect(d.mode).toBe('work')
    const frames: string[] = []
    for (let i = 0; i < 4; i++) {
      const a = advance(d, t, rand)
      frames.push(a.step.frame)
      t = a.next
    }
    expect(frames).toContain('stretch')
    // a prompt while awake changes nothing on screen
    const before = stepKey(advance(d, t, rand).step)
    trigger(d, 'prompt', t)
    expect(stepKey(advance(d, t, rand).step)).toBe(before)
  })

  test('real state: something came to mind (a spark beside the head), a save (the notepad, twice), the first meeting (hello), a dream (asleep, until it ends)', () => {
    const d = newDirector(0)
    const rand = seeded()
    trigger(d, 'came', 1000)
    const came = advance(d, 1000, rand).step
    expect(came.frame).toBe('perk')
    expect(came.fx.map(f => f[0])).toContain('spark0')
    // the plain variant (round 9 batch 2: the save picks one; `note` itself writes twice)
    trigger(d, 'note', 2000, [], () => 0)
    const notes: string[] = []
    let t = 2000
    for (let i = 0; i < 8; i++) {
      const a = advance(d, t, rand)
      notes.push(a.step.frame)
      t = a.next
    }
    expect(notes.filter(f => f === 'note0').length).toBe(2)
    // from the notepad pose, through a blink back to the sitting face, then hello
    trigger(d, 'hello', t)
    expect(advance(d, t, rand).step.frame).toBe('blink')
    t = advance(d, t, rand).next
    expect(advance(d, t, rand).step.frame).toBe('hello0')
    trigger(d, 'dream', t)
    for (let i = 0; i < 10; i++) t = advance(d, t, rand).next
    expect(d.mode).toBe('dream')
    expect(advance(d, t, rand).step.fx.map(f => f[0]).some(n => n.startsWith('dream'))).toBe(true)
    // a save while dreaming: the dream is what it does
    trigger(d, 'note', t)
    expect(d.mode).toBe('dream')
    trigger(d, 'dreamEnd', t)
    expect(d.mode).toBe('idle')
  })

  test('a tool call is activity (2026-10-20): the idle clock starts over and nothing plays; lying, it gets him up; while a call runs he never lies down', () => {
    // calls every 40 s: two and a half minutes on, still sitting, never a lie-down or a nap
    const d = newDirector(0)
    const rand = seeded(5)
    let t = 0
    const frames: string[] = []
    for (let call = 40000; call <= 160000; call += 40000) {
      while (t < call) {
        const a = advance(d, t, rand)
        frames.push(a.step.frame)
        t = a.next
      }
      // sitting, nothing plays (a lie-down already planned ahead is called off)
      trigger(d, 'busy', t)
      expect(trigger(d, 'busyEnd', t)).toBe(false) // the waiting timer stands
    }
    expect(d.mode).toBe('idle')
    expect(frames.some(f => f.startsWith('lie') || f.startsWith('nap'))).toBe(false)
    // lying, a call gets him up, as a prompt does
    while (d.mode !== 'lie' || advance(d, t, rand).step.frame !== 'lie0') t = advance(d, t, rand).next
    expect(trigger(d, 'busy', t)).toBe(true)
    expect(d.mode).toBe('idle')
    const up: string[] = []
    for (let k = 0; k < 3; k++) {
      const a = advance(d, t, rand)
      up.push(a.step.frame)
      t = a.next
    }
    expect(up).toEqual(['lieBlink', 'blink', 'idle'])
    // that call runs five minutes (a long command): awake all through it; after it ends, lying 45 s on
    const start = t
    const during: string[] = []
    while (t < start + 300000) {
      const a = advance(d, t, rand)
      during.push(a.step.frame)
      t = a.next
    }
    expect(during.some(f => f.startsWith('lie') || f.startsWith('nap'))).toBe(false)
    trigger(d, 'busyEnd', t)
    expect(d.busy).toBe(0)
    const ended = t
    while ((d.mode as string) === 'idle') t = advance(d, t, rand).next
    expect(d.mode).toBe('lie')
    expect(t - ended).toBeGreaterThanOrEqual(FOX_FINAL.schedule.lieAfterMs - 10000)
    // a count left up past BUSY_MAX_MS (an end never heard) stops holding him
    const e = newDirector(0)
    trigger(e, 'busy', 0)
    let u = 0
    while (u < BUSY_MAX_MS + 60000) u = advance(e, u, rand).next
    expect(e.mode).not.toBe('idle')
  })

  test('once he is up, calls only restart the clock (review of #545): a burst of calls lets the stretch and the notepad play out', () => {
    const rand = seeded(3)
    // napping, then a call every 150 ms: the stretch plays through to sitting, not nap0 over and over
    const d = newDirector(0)
    let t = 0
    while (d.mode !== 'nap' || !advance(d, t, rand).step.frame.startsWith('nap')) t = advance(d, t, rand).next
    const seen: string[] = []
    for (let k = 0; k < 20; k++, t += 150) {
      trigger(d, k % 2 === 0 ? 'busy' : 'busyEnd', t)
      seen.push(advance(d, t, rand).step.frame)
    }
    expect(seen).toContain('stretch')
    expect(seen.at(-1)).toBe('idle')
    // lying, a save, then a call ending 100 ms later: the notepad still plays
    const e = newDirector(0)
    let u = 0
    while (e.mode !== 'lie' || advance(e, u, rand).step.frame !== 'lie0') u = advance(e, u, rand).next
    trigger(e, 'note', u)
    expect(trigger(e, 'busyEnd', u + 100)).toBe(false)
    const after: string[] = []
    for (let k = 0; k < 10; k++) {
      const a = advance(e, u, rand)
      after.push(a.step.frame)
      u = a.next
    }
    expect(after).toContain('note0')
    // lying, something comes to mind, then a call begins: he still perks up where he lies
    const f = newDirector(0)
    let v = 0
    while (f.mode !== 'lie' || advance(f, v, rand).step.frame !== 'lie0') v = advance(f, v, rand).next
    trigger(f, 'came', v)
    trigger(f, 'busy', v + 100)
    expect(advance(f, v + 100, rand).step.frame).toBe('liePerk')
  })

  test('tool calls counted (review of #545): parallel calls, an extra end never below none, a leaked count dropped 30 min after it rose', () => {
    const rand = seeded(5)
    const d = newDirector(0)
    trigger(d, 'busy', 0)
    trigger(d, 'busy', 10)
    trigger(d, 'busyEnd', 20)
    expect(d.busy).toBe(1)
    let t = 20
    while (t < 120000) t = advance(d, t, rand).next
    expect(d.mode).toBe('idle') // one call still runs: up all through
    trigger(d, 'busyEnd', t)
    trigger(d, 'busyEnd', t)
    expect(d.busy).toBe(0)
    // one call whose end is never heard, then a call every 20 min: from 30 min on the leak is gone, and he lies down after the last
    const e = newDirector(0)
    trigger(e, 'busy', 0)
    let u = 0
    for (let k = 1; k <= 4; k++) {
      while (u < k * 20 * 60000) u = advance(e, u, rand).next
      trigger(e, 'busy', u)
      trigger(e, 'busyEnd', u + 1000)
    }
    expect(e.busy).toBe(0)
    const last = u
    while (u < last + 60000) u = advance(e, u, rand).next
    expect(e.mode).toBe('lie')
  })

  test('a dream and the calls around it (review of #545): calls do not cut the dream; its end stretches once, not again at the call’s end', () => {
    const rand = seeded()
    const d = newDirector(0)
    trigger(d, 'busy', 0)
    trigger(d, 'dream', 0)
    let t = 0
    for (let k = 0; k < 20; k++) {
      t = advance(d, t, rand).next
      trigger(d, 'busy', t)
      trigger(d, 'busyEnd', t + 50)
    }
    expect(d.mode).toBe('dream')
    trigger(d, 'dreamEnd', t)
    expect(trigger(d, 'busyEnd', t + 10)).toBe(false)
    const frames: string[] = []
    for (let k = 0; k < 8; k++) {
      const a = advance(d, t, rand)
      frames.push(a.step.frame)
      t = a.next
    }
    expect(frames.filter(f => f === 'stretch').length).toBe(1)
    expect(frames.slice(0, 4)).toEqual(['nap0', 'stretch', 'blink', 'idle'])
    expect(d.busy).toBe(0)
  })

  /** The notepad's frames, every variant's (round 9 batch 2: note, noteThink, noteDone). */
  const NOTEPAD_FRAMES = new Set(['note0', 'note1', 'note2', 'noteUp', 'noteSweep0', 'noteSweep1', 'noteGlad'])
  /** Times he took up the notepad: runs of its frames (the plain `note` writes twice in one run). */
  const notepadRuns = (frames: readonly string[]): number => frames.filter((f, i) => NOTEPAD_FRAMES.has(f) && !NOTEPAD_FRAMES.has(frames[i - 1] ?? '')).length

  test('a burst of saves writes on the notepad once (2026-10-20): a second save inside NOTE_SPAN_MS plays nothing more; one after it writes again', () => {
    const d = newDirector(0)
    const rand = seeded()
    expect(trigger(d, 'note', 1000)).toBe(true)
    expect(trigger(d, 'note', 1200)).toBe(false)
    const notes: string[] = []
    let t = 1000
    while (t < 1000 + NOTE_SPAN_MS + 500) {
      const a = advance(d, t, rand)
      notes.push(a.step.frame)
      t = a.next
    }
    expect(notepadRuns(notes)).toBe(1) // one save's notepad (whichever variant), not two
    expect(trigger(d, 'note', 1000 + NOTE_SPAN_MS + 1)).toBe(true)
  })

  // ── the working pose (2026-10-20, an experiment) ──

  /** Frames shown from `t` until `until`, each wake one entry; returns the frames and their holds. */
  const run = (d: ReturnType<typeof newDirector>, from: number, until: number, rand: () => number) => {
    const shown: { frame: string; key: string; at: number; ms: number }[] = []
    let t = from
    while (t < until) {
      const a = advance(d, t, rand)
      shown.push({ frame: a.step.frame, key: stepKey(a.step), at: t, ms: a.next - t })
      t = a.next
    }
    return { shown, t }
  }
  /** The frames after the kits' hop back (kitBack: watchL/watchR, then perk, nod, perk): what follows them. */
  const pastKits = (frames: string[]): string[] => {
    let i = 0
    while (i < frames.length && ['watchL', 'watchR', 'nod', 'perk'].includes(frames[i] ?? '')) i++
    return frames.slice(i)
  }
  // (round 9 batch 3: a turn past FOCUS.afterMs rests in the focus face, which comes in behind its own blink, focusIn)
  const WORK_FRAMES = new Set(['perk', 'tail1', 'tail2', 'tailSmall0', 'tailSmall1', 'ear', 'lookL', 'lookR', 'focus', 'focusBlink', 'focusTs0', 'focusTs1', 'blink'])

  test('working: a prompt puts him to work at once, the alert face with the tail going, short holds; never a yawn, a drowsy blink, a lie-down or a nap; more prompts, the start and calls change nothing', () => {
    const rand = seeded(11)
    const d = newDirector(0)
    let t = run(d, 0, 20000, rand).t
    expect(trigger(d, 'prompt', t)).toBe(true)
    expect(d.mode).toBe('work')
    const first = advance(d, t, rand).step.frame
    // he looks up first (round 9's tilt): from a still hold straight into it; from mid-moment, a blink first
    expect(first === 'tilt0' || first === 'blink').toBe(true)
    // the turn starts, calls run, he is told again: nothing new to draw
    expect(trigger(d, 'turn', t + 10)).toBe(false)
    expect(trigger(d, 'busy', t + 20)).toBe(false)
    expect(trigger(d, 'busyEnd', t + 30)).toBe(false)
    expect(trigger(d, 'prompt', t + 40)).toBe(false)
    // five minutes of a turn, a call a minute
    const shown: { frame: string; key: string; at: number; ms: number }[] = []
    for (let k = 1; k <= 5; k++) {
      const r = run(d, t, t + 60000, rand)
      shown.push(...r.shown)
      t = r.t
      trigger(d, 'busy', t)
      trigger(d, 'busyEnd', t + 500)
    }
    expect(d.mode).toBe('work')
    // the look-up, then a blink to the alert face; from there only working frames
    const atWork = shown.findIndex(s => s.frame === 'perk')
    const lookUp = shown.slice(0, atWork).map(s => s.frame)
    expect(lookUp.every(f => f === 'tilt0' || f === 'tilt' || f === 'blink')).toBe(true)
    expect(lookUp.at(-1)).toBe('blink')
    const frames = shown.slice(atWork).map(s => s.frame)
    expect(frames.every(f => WORK_FRAMES.has(f))).toBe(true)
    // the alert face holds for 1.5–3.5 s at most, never idle's 4–9 s
    const holds = shown.filter(s => s.key === 'perk').map(s => s.ms)
    expect(Math.max(...holds)).toBeLessThanOrEqual(4000)
    // the tail is what moves most: a wag of the whole tail several times a minute
    const wags = shown.filter(s => s.frame === 'tail2').length / 5
    expect(wags).toBeGreaterThanOrEqual(4)
    // and at most a few changes a second: never a running loop
    expect(shown.length / 300).toBeLessThan(3)
    // every working frame is drawn differently from the idle face in every tier
    const idle = { frame: 'idle', fx: [] }
    for (const f of WORK_FRAMES) {
      const step = { frame: f, fx: [] }
      expect(halfCells(step)).not.toBe(halfCells(idle))
      expect(JSON.stringify(fineCells(step))).not.toBe(JSON.stringify(fineCells(idle)))
      expect(pngName(step)).toBe(`${f}.png`)
    }
  })

  test('the turn ends (any main-loop end, its start heard or not): he relaxes behind a blink, the idle clock starts there, lying at 45 s, the nap at 2 min', () => {
    const rand = seeded(4)
    const d = newDirector(0)
    trigger(d, 'turn', 1000)
    let t = run(d, 1000, 200000, rand).t
    expect(d.mode).toBe('work')
    expect(trigger(d, 'turnEnd', t)).toBe(true)
    expect(d.mode).toBe('idle')
    const ended = t
    const back = run(d, t, t + 1000, rand).shown.map(s => s.frame)
    // mid-moment (the tail, a glance) a blink brings back the sitting face; from the alert face, the same blink
    expect(back[0]).toBe('blink')
    expect(back).toContain('idle')
    const r = run(d, ended, ended + 130000, rand)
    const lieAt = r.shown.find(s => s.frame === 'lieBlink')?.at ?? 0
    expect(lieAt - ended).toBeGreaterThanOrEqual(FOX_FINAL.schedule.lieAfterMs - 1000)
    expect(lieAt - ended).toBeLessThan(FOX_FINAL.schedule.lieAfterMs + 1000)
    expect(d.mode).toBe('nap')
    // a reload mid-turn: a fresh fox hears an end it never saw start, and nothing changes
    const e = newDirector(0)
    expect(trigger(e, 'turnEnd', 500)).toBe(false)
    expect(e.mode).toBe('idle')
  })

  test('moments still play while he works and go back to work: something came to mind, a save, hello; a save as the turn ends finishes its notepad first', () => {
    const rand = seeded(2)
    const d = newDirector(0)
    trigger(d, 'turn', 0)
    let t = run(d, 0, 10000, rand).t
    expect(trigger(d, 'came', t)).toBe(true)
    let r = run(d, t, t + 8000, rand)
    expect(r.shown.some(s => s.key === 'perk+spark0')).toBe(true)
    expect(d.mode).toBe('work')
    expect(r.shown.at(-1)?.frame).not.toBe('idle')
    t = r.t
    trigger(d, 'note', t)
    r = run(d, t, t + 12000, rand)
    expect(notepadRuns(r.shown.map(s => s.frame))).toBe(1)
    const afterNote = r.shown.slice(r.shown.findLastIndex(s => s.frame.startsWith('note')) + 1).map(s => s.frame)
    expect(afterNote.length).toBeGreaterThan(0)
    // back to work, not to idle: from the notepad face a blink first (review of #549), then the alert face
    expect(afterNote[0]).toBe('blink')
    expect(afterNote[1]).toBe('perk')
    expect(afterNote.slice(1).every(f => WORK_FRAMES.has(f))).toBe(true)
    t = r.t
    trigger(d, 'hello', t)
    r = run(d, t, t + 8000, rand)
    expect(r.shown.some(s => s.frame === 'hello0')).toBe(true)
    expect(d.mode).toBe('work')
    t = r.t
    // the write-up at a turn's end: the save, then the turn ends 100 ms later; the notepad plays through, then he rests
    t = run(d, t, t + 5000, rand).t
    trigger(d, 'note', t + NOTE_SPAN_MS)
    t += NOTE_SPAN_MS
    advance(d, t, rand)
    trigger(d, 'turnEnd', t + 100)
    r = run(d, t, t + 8000, rand)
    expect(notepadRuns(r.shown.map(s => s.frame))).toBe(1)
    const rest = r.shown.slice(r.shown.findLastIndex(s => s.frame.startsWith('note')) + 1).map(s => s.frame)
    expect(rest).toContain('idle')
    expect(rest).not.toContain('perk')
    expect(d.mode).toBe('idle')
  })

  test('a dream holds the stage over work: calls and the turn do not cut it; its end goes back to work while the turn runs, to sitting once it ended', () => {
    const rand = seeded(9)
    const d = newDirector(0)
    trigger(d, 'turn', 0)
    let t = run(d, 0, 5000, rand).t
    trigger(d, 'dream', t)
    for (let k = 0; k < 10; k++) {
      t = advance(d, t, rand).next
      expect(trigger(d, 'turn', t)).toBe(false)
      trigger(d, 'busy', t)
      trigger(d, 'busyEnd', t + 50)
    }
    expect(d.mode).toBe('dream')
    trigger(d, 'dreamEnd', t)
    expect(d.mode).toBe('work')
    const out = run(d, t, t + 6000, rand).shown.map(s => s.frame)
    expect(out).toContain('stretch')
    expect(out.at(-1) !== undefined && WORK_FRAMES.has(out.at(-1) ?? '')).toBe(true)
    // the turn ends while he dreams: the dream goes on; its end leaves him sitting
    t += 6000
    trigger(d, 'dream', t)
    trigger(d, 'turnEnd', t + 100)
    expect(d.mode).toBe('dream')
    trigger(d, 'dreamEnd', t + 10000)
    expect(d.mode).toBe('idle')
  })

  test('the turn ends during the write-up: a notepad asked for in the same instant, or already on screen, plays through before he rests', () => {
    const rand = seeded(3)
    // the save and the end together, nothing drawn in between
    const d = newDirector(0)
    trigger(d, 'turn', 0)
    const t = run(d, 0, 6000, rand).t
    trigger(d, 'note', t)
    trigger(d, 'turnEnd', t + 1)
    const a = run(d, t + 1, t + 6000, rand).shown.map(s => s.frame)
    expect(notepadRuns(a)).toBe(1)
    expect(d.mode).toBe('idle')
    // the notepad on screen: the end leaves its frame up until it is due
    const e = newDirector(0)
    trigger(e, 'turn', 0)
    let u = run(e, 0, 6000, rand).t
    trigger(e, 'note', u)
    while (advance(e, u, rand).step.frame !== 'note0') u = advance(e, u, rand).next
    const due = advance(e, u, rand).next
    expect(trigger(e, 'turnEnd', u + 10)).toBe(false)
    const b = advance(e, u + 10, rand)
    expect(b.step.frame).toBe('note0')
    expect(b.next).toBe(due)
  })

  test('review of #549: a turn writing for 25 min without a tool call stays at work while its model requests go on; one gone quiet stops at 10 min, and then he sits, lies down at 45 s and naps at 2 min, never straight to a nap', () => {
    const rand = seeded(6)
    const d = newDirector(0)
    trigger(d, 'turn', 0)
    let t = 0
    for (let k = 1; k <= 5; k++) {
      t = run(d, t, k * 5 * 60000, rand).t
      expect(trigger(d, 'step', t)).toBe(false) // nothing on screen changes for it
    }
    expect(d.mode).toBe('work')
    // quiet from here: at work till 10 min after the last request, then resting
    const last = t
    t = run(d, t, last + WORK.quietMs - 5000, rand).t
    expect(d.mode).toBe('work')
    const r = run(d, t, last + WORK.quietMs + 200000, rand)
    const after = r.shown.filter(s => s.at >= last + WORK.quietMs - 5000)
    const firstIdle = after.find(s => s.frame === 'idle')?.at ?? Infinity
    const firstLie = after.find(s => s.frame === 'lieBlink')?.at ?? Infinity
    const firstNap = after.find(s => s.frame === 'nap0')?.at ?? Infinity
    expect(firstIdle).toBeLessThan(firstLie)
    expect(firstLie - firstIdle).toBeGreaterThanOrEqual(FOX_FINAL.schedule.lieAfterMs - 5000)
    expect(firstLie).toBeLessThan(firstNap)
    expect(d.mode).toBe('nap')
  })

  test('review of #549: a main-loop call landing after the turn’s end (an Esc during its dispatch) does not reopen work; before any end was heard (a reload mid-turn), or after a prompt, a call opens the turn', () => {
    const rand = seeded(8)
    const d = newDirector(0)
    trigger(d, 'turn', 0)
    let t = run(d, 0, 20000, rand).t
    trigger(d, 'turnEnd', t)
    trigger(d, 'busy', t + 50)
    expect(trigger(d, 'turnCall', t + 50)).toBe(false)
    trigger(d, 'busyEnd', t + 300)
    expect(d.mode).toBe('idle')
    expect(d.turn).toBe('none')
    // even long after: a call's turn is opened by its start, which is heard
    expect(trigger(d, 'turnCall', t + 600000)).toBe(false)
    expect(d.mode).toBe('idle')
    // a prompt, then a call before the start: at work, and the turn is open
    trigger(d, 'prompt', t + 700000)
    trigger(d, 'turnCall', t + 700100)
    expect(d.turn).toBe('open')
    // a fresh module (a reload mid-turn): its first main-loop call opens the turn
    const e = newDirector(0)
    expect(trigger(e, 'turnCall', 1000)).toBe(true)
    expect(e.mode).toBe('work')
  })

  test('review of #549: from the sitting face to the alert one there is always a blink: a moment ending on it during work, work starting from a still hold, the stretch after a dream', () => {
    const rand = seeded(12)
    const NOT_ALERT = new Set(['idle', 'note0', 'note1', 'note2', 'hello0', 'hello1', 'tilt0', 'tilt'])
    const pairs = (frames: string[]) => frames.slice(1).filter((f, i) => NOT_ALERT.has(frames[i] ?? '') && f === 'perk').length
    const d = newDirector(0)
    let t = run(d, 0, 6000, rand).t
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    const frames: string[] = []
    frames.push(...run(d, t, t + 10000, rand).shown.map(s => s.frame))
    t += 10000
    for (const ev of ['came', 'hello', 'note', 'came'] as const) {
      trigger(d, ev, t)
      frames.push(...run(d, t, t + 8000, rand).shown.map(s => s.frame))
      t += 8000
    }
    trigger(d, 'dream', t)
    t = run(d, t, t + 20000, rand).t
    trigger(d, 'dreamEnd', t)
    frames.push(...run(d, t, t + 6000, rand).shown.map(s => s.frame))
    expect(frames).toContain('perk')
    expect(frames).toContain('hello0')
    expect(frames).toContain('note1')
    expect(frames).toContain('stretch')
    expect(pairs(frames)).toBe(0)
  })

  test('review of #549: a slash command (look) gets him up from lying or a nap and starts the idle clock over, but it is not work', () => {
    const rand = seeded(5)
    const d = newDirector(0)
    let t = 0
    while (d.mode !== 'lie' || advance(d, t, rand).step.frame !== 'lie0') t = advance(d, t, rand).next
    expect(trigger(d, 'look', t)).toBe(true)
    expect(d.mode).toBe('idle')
    expect(d.turn).toBe('none')
    expect(run(d, t, t + 800, rand).shown.map(s => s.frame).slice(0, 3)).toEqual(['lieBlink', 'blink', 'idle'])
    // left alone after it: lying 45 s on, never at work
    const looked = t
    const r = run(d, t, t + 60000, rand)
    expect(r.shown.some(s => s.frame === 'perk')).toBe(false)
    const lieAt = r.shown.find(s => s.frame === 'lieBlink' && s.at > looked + 1000)?.at ?? 0
    expect(lieAt - looked).toBeGreaterThanOrEqual(FOX_FINAL.schedule.lieAfterMs - 1000)
    // asleep: a stretch up; sitting, nothing changes
    const e = newDirector(0)
    let u = 0
    while (u < 140000) u = advance(e, u, rand).next
    expect(e.mode).toBe('nap')
    trigger(e, 'look', u)
    expect(run(e, u, u + 3000, rand).shown.map(s => s.frame)).toContain('stretch')
    expect(trigger(e, 'look', u + 3000)).toBe(false)
  })

  test('lying or asleep, a turn gets him up and to work; a turn whose end is never heard, and a prompt that starts none, end by themselves; a call still running (a permission prompt) holds him at work', () => {
    const rand = seeded(5)
    const d = newDirector(0)
    let t = 0
    while (d.mode !== 'lie' || advance(d, t, rand).step.frame !== 'lie0') t = advance(d, t, rand).next
    expect(trigger(d, 'turn', t)).toBe(true)
    expect(run(d, t, t + 2500, rand).shown.map(s => s.frame).slice(0, 3)).toEqual(['lieBlink', 'blink', 'perk'])
    // the turn's end is never heard (no calls, nothing): at work for WORK.quietMs, then he rests
    t += 2500
    let r = run(d, t, t + WORK.quietMs - 10000, rand)
    expect(d.mode).toBe('work')
    r = run(d, r.t, r.t + 30000, rand)
    expect(d.mode).not.toBe('work')
    // a call waiting on the person (a permission prompt) for 20 minutes: still at work all through
    const e = newDirector(0)
    trigger(e, 'turn', 0)
    trigger(e, 'busy', 1000)
    r = run(e, 0, 20 * 60000, rand)
    expect(e.mode).toBe('work')
    expect(r.shown.every((s, i) => (i === 0 && s.frame === 'blink') || WORK_FRAMES.has(s.frame))).toBe(true)
    trigger(e, 'busyEnd', r.t)
    r = run(e, r.t, r.t + WORK.quietMs + 30000, rand)
    expect(e.mode).not.toBe('work')
    // a prompt that started no turn (nothing after it): back to sitting after WORK.askMs
    const f = newDirector(0)
    trigger(f, 'prompt', 1000)
    run(f, 1000, 1000 + WORK.askMs - 2000, rand)
    expect(f.mode).toBe('work')
    run(f, 1000 + WORK.askMs - 2000, 1000 + WORK.askMs + 5000, rand)
    expect(f.mode).toBe('idle')
  })

  test('round 9 (2026-12-01): a turn that worked a while ends in content (the long blink, the pleased opening, the tail tip), a quick one in the plain blink; content is cut by the next prompt, behind a blink', () => {
    const rand = seeded(21)
    const d = newDirector(0)
    let t = run(d, 0, 10000, rand).t
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    t = run(d, t, t + 30000, rand).t
    expect(trigger(d, 'turnEnd', t)).toBe(true)
    const end = run(d, t, t + 2500, rand).shown.map(s => s.frame)
    expect(end.slice(0, 6)).toEqual(['blink', 'drowsy', 'idle', 'tailSmall0', 'tailSmall1', 'tailSmall0'])
    t += 2500
    // a quick exchange: the prompt's look-up, an answer three seconds later, the plain blink back
    t = run(d, t, t + 8000, rand).t
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    t = run(d, t, t + 3000, rand).t
    trigger(d, 'turnEnd', t)
    const quick = run(d, t, t + 1000, rand).shown.map(s => s.frame)
    expect(quick[0]).toBe('blink')
    expect(quick).not.toContain('drowsy')
    // a prompt while content plays: it is cut, behind a blink, and he looks up
    t = run(d, t, t + 8000, rand).t
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    t = run(d, t, t + 20000, rand).t
    trigger(d, 'turnEnd', t)
    t = run(d, t, t + 1400, rand).t // inside content (on the tail tip)
    trigger(d, 'prompt', t)
    const next = run(d, t, t + 3000, rand).shown.map(s => s.frame)
    expect(next.slice(0, 2)).toEqual(['blink', 'tilt0'])
    expect(next).toContain('perk')
  })

  test('the bug (Mike, 12-01: "when agents are working the fox just sleeps"): a background agent writing for minutes after the main turn ended keeps him at work; he rests, with content, once it finishes, and lies down 45 s later', () => {
    const rand = seeded(31)
    const d = newDirector(0)
    // the live run's timeline (Claude Code 2.1.333, 2026-12-01), seconds from the prompt: the Agent call launched
    // it in the background at 2.5, the main turn ended at 3.4, its calls ran to 34.3, then 47 s of writing with no
    // call, its turn ended at 81.7; the old fox lay down at 79 with it still writing
    let t = run(d, 0, 10000, rand).t
    const at = (s: number) => t + s * 1000
    const t0 = t
    trigger(d, 'prompt', at(0))
    trigger(d, 'turn', at(0))
    run(d, t0, at(1.8), rand)
    trigger(d, 'busy', at(1.8))
    trigger(d, 'agents', at(2.5), ['a1'])
    trigger(d, 'busyEnd', at(2.5))
    expect(runningAgents(d)).toBe(1)
    run(d, at(2.5), at(3.4), rand)
    // the main turn ends: the agent still runs, so he stays at work (no content yet)
    expect(trigger(d, 'turnEnd', at(3.4))).toBe(false)
    expect(d.mode).toBe('work')
    const shown: string[] = []
    let u = at(3.4)
    for (const [s, ev] of [[3.9, 'busy'], [4.0, 'busyEnd'], [7.1, 'busy'], [34.3, 'busyEnd']] as const) {
      shown.push(...run(d, u, at(s), rand).shown.map(x => x.frame))
      trigger(d, 'agentLife', at(s), ['a1'])
      trigger(d, ev, at(s))
      u = at(s)
    }
    // its long answer: a model request begun at 34.3, ended at 81.6, nothing between
    shown.push(...run(d, u, at(81.6), rand).shown.map(x => x.frame))
    expect(d.mode).toBe('work')
    expect(shown.some(f => poseOf(f) !== 'sit' || f === 'yawn' || f === 'drowsy')).toBe(false)
    expect(shown.filter(f => f === 'perk').length).toBeGreaterThan(10)
    // it ends: the list no longer names it
    expect(trigger(d, 'agents', at(81.7), [])).toBe(true)
    expect(runningAgents(d)).toBe(0)
    const after = run(d, at(81.7), at(81.7) + 50000, rand)
    // round 9 batch 1: its kit hops back to him first
    expect(after.shown[0]?.key).toBe('watchL+kit1a')
    expect(pastKits(after.shown.map(s => s.frame)).slice(0, 2)).toEqual(['blink', 'drowsy'])
    const lie = after.shown.find(s => s.frame === 'lieBlink')?.at ?? 0
    expect(lie - at(81.7)).toBeGreaterThanOrEqual(FOX_FINAL.schedule.lieAfterMs - 1000)
  })

  test('a background agent ends and the main loop at once takes a turn to read its report (a task notification, 2.4 s): that turn\'s end still ends the whole stretch in content', () => {
    const rand = seeded(51)
    const d = newDirector(0)
    let t = run(d, 0, 8000, rand).t
    trigger(d, 'agents', t, ['a1'])
    t = run(d, t, t + 90000, rand).t
    trigger(d, 'agents', t, [])
    trigger(d, 'turn', t)
    t = run(d, t, t + 2400, rand).t
    trigger(d, 'turnEnd', t)
    const end = run(d, t, t + 2500, rand).shown.map(s => s.frame)
    expect(end.slice(0, 2)).toEqual(['blink', 'drowsy'])
    // a quick exchange a minute later is its own stretch: the plain blink
    t = run(d, t, t + 60000, rand).t
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    t = run(d, t, t + 4000, rand).t
    trigger(d, 'turnEnd', t)
    expect(run(d, t, t + 1000, rand).shown.map(s => s.frame)).not.toContain('drowsy')
  })

  test('an agent inside one long call (a permission prompt, a 15 min command) stays counted while the call runs; 10 min after the call ends with nothing more, it stops counting', () => {
    const rand = seeded(61)
    const d = newDirector(0)
    let t = run(d, 0, 8000, rand).t
    trigger(d, 'agents', t, ['a1'])
    trigger(d, 'agentLife', t, ['a1'])
    trigger(d, 'busy', t)
    t = run(d, t, t + 15 * 60000, rand).t
    expect(d.mode).toBe('work')
    expect(runningAgents(d)).toBe(1)
    trigger(d, 'agentLife', t, ['a1'])
    trigger(d, 'busyEnd', t)
    const ended = t
    t = run(d, t, ended + WORK.quietMs - 1000, rand).t
    expect(d.mode).toBe('work')
    run(d, t, ended + WORK.quietMs + 5000, rand)
    expect(d.mode).toBe('idle')
  })

  test('review of #888: an agent\'s turn end stops it counting at once, whatever a list read not yet caught up says; its next turn counts it again', () => {
    const rand = seeded(71)
    const d = newDirector(0)
    let t = run(d, 0, 8000, rand).t
    trigger(d, 'agents', t, ['a1'])
    t = run(d, t, t + 30000, rand).t
    expect(trigger(d, 'agentEnd', t, ['a1'])).toBe(true)
    expect(d.mode).toBe('idle')
    // the list read right after still says running: no matter
    expect(trigger(d, 'agents', t + 5, ['a1'])).toBe(false)
    expect(d.mode).toBe('idle')
    // a teammate's next turn
    t = run(d, t, t + 20000, rand).t
    expect(trigger(d, 'agentLife', t, ['a1'])).toBe(true)
    expect(d.mode).toBe('work')
  })

  test('review of #888: an expiry ends work in the plain blink, never content; a sign of life exactly at the boundary keeps the agent', () => {
    const rand = seeded(81)
    const d = newDirector(0)
    let t = run(d, 0, 8000, rand).t
    trigger(d, 'agents', t, ['a1'])
    const at = t
    t = run(d, t, at + WORK.quietMs - 2000, rand).t
    // at the boundary: life first, then the expiry looks
    expect(trigger(d, 'agentLife', at + WORK.quietMs, ['a1'])).toBe(false)
    expect(runningAgents(d)).toBe(1)
    const last = at + WORK.quietMs
    // an event arriving after the silence: the expiry it finds ends work behind the plain blink
    expect(trigger(d, 'busyEnd', last + WORK.quietMs + 10)).toBe(true)
    const end = pastKits(run(d, last + WORK.quietMs + 10, last + WORK.quietMs + 4000, rand).shown.map(s => s.frame))
    expect(end[0]).toBe('blink')
    expect(end).not.toContain('drowsy')
  })

  test('review of #888: work after a dream is its own stretch (a quick turn after it ends in the plain blink); content plays once a stretch, and again only if it was cut unseen', () => {
    const rand = seeded(91)
    const d = newDirector(0)
    let t = run(d, 0, 8000, rand).t
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    t = run(d, t, t + 60000, rand).t
    trigger(d, 'dream', t)
    t = run(d, t, t + 60000, rand).t
    trigger(d, 'dreamEnd', t)
    t = run(d, t, t + 3000, rand).t
    trigger(d, 'turnEnd', t)
    expect(run(d, t, t + 1500, rand).shown.map(s => s.frame)).not.toContain('drowsy')
    // an agent's long stretch: content plays in full; the task-notification turn 3 s later and 2 s long ends in the blink
    t = run(d, t, t + 10000, rand).t
    trigger(d, 'agents', t, ['a1'])
    t = run(d, t, t + 60000, rand).t
    trigger(d, 'agents', t, [])
    const full = pastKits(run(d, t, t + 5000, rand).shown.map(s => s.frame))
    expect(full.slice(0, 2)).toEqual(['blink', 'drowsy'])
    t += 5000
    trigger(d, 'turn', t)
    t = run(d, t, t + 2000, rand).t
    trigger(d, 'turnEnd', t)
    expect(run(d, t, t + 2500, rand).shown.map(s => s.frame)).not.toContain('drowsy')
  })

  test('review of #888: something came to mind as he looks up at a prompt: the tilt finishes, then a blink, then the spark', () => {
    const rand = seeded(101)
    const d = newDirector(0)
    let t = run(d, 0, 6000, rand).t
    trigger(d, 'prompt', t)
    const before = run(d, t, t + 300, rand) // into the tilt
    t = before.t
    expect(d.cur.frame).toBe('tilt')
    trigger(d, 'came', t)
    const shown = [...before.shown, ...run(d, t, t + 5000, rand).shown].map(s => s.frame)
    const at = shown.indexOf('tilt')
    // the tilt runs its course (back through tilt0), a blink, then the spark on the alert face
    expect(shown.slice(at + 1, at + 4)).toEqual(['tilt0', 'blink', 'perk'])
    expect(d.mode).toBe('work')
  })

  test('agents with no main turn: one starting gets him up from a nap and to work; two run, one ends, still at work; the list read again with the same agents changes nothing; one silent 10 min stops counting', () => {
    const rand = seeded(41)
    const d = newDirector(0)
    let t = run(d, 0, 200000, rand).t
    expect(d.mode).toBe('nap')
    expect(trigger(d, 'agents', t, ['a1', 'a2'])).toBe(true)
    expect(d.mode).toBe('work')
    const up = run(d, t, t + 4000, rand).shown.map(s => s.frame)
    expect(up.slice(0, 2)).toEqual(['nap0', 'stretch'])
    expect(up).toContain('perk')
    t += 4000
    expect(trigger(d, 'agents', t, ['a1', 'a2'])).toBe(false)
    expect(trigger(d, 'agents', t, ['a2'])).toBe(false)
    expect(d.mode).toBe('work')
    expect(runningAgents(d)).toBe(1)
    // a2 shows signs of life for 5 min, then nothing: 10 min after its last, it stops counting and he rests
    for (let k = 0; k < 5; k++) {
      t = run(d, t, t + 60000, rand).t
      trigger(d, 'agentLife', t, ['a2'])
    }
    const last = t
    t = run(d, t, last + WORK.quietMs - 1000, rand).t
    expect(d.mode).toBe('work')
    t = run(d, t, last + WORK.quietMs + 5000, rand).t
    expect(runningAgents(d)).toBe(0)
    expect(d.mode).toBe('idle')
    // review of #888: the list still naming it (a subagent held on a background shell, a pane teammate whose
    // `running` outlived its pane) does not count it again, read after read; its own sign of life does
    for (let k = 0; k < 5; k++) {
      expect(trigger(d, 'agents', t, ['a2'])).toBe(false)
      t = run(d, t, t + 60000, rand).t
    }
    expect(runningAgents(d)).toBe(0)
    expect(d.mode).not.toBe('work')
    expect(trigger(d, 'agentLife', t, ['a2'])).toBe(true)
    expect(d.mode).toBe('work')
    expect(runningAgents(d)).toBe(1)
    // once the list stops naming it, it is forgotten: a later id of that name is counted afresh by a read
    trigger(d, 'agentEnd', t, ['a2'])
    trigger(d, 'agents', t + 10, [])
    expect(d.quietAgents.size).toBe(0)
    // a sign of life from an agent not counted changes nothing by itself (the module reads the list for it)
    expect(trigger(d, 'agentLife', t, ['a9'])).toBe(false)
    expect(runningAgents(d)).toBe(0)
  })

  test('savedSince: a new deposit for this session, accepted, newer than the last notepad and fresh; not another session’s, a refused one, an old one, or one already written', () => {
    const now = T0
    const mine = (at: number, accepted = '1', session = SESSION) => ({ ...ev(9001, 'gate.deposit', 'I wrote something down.', 0, { accepted, session }), at })
    expect(savedSince([mine(now - 5000)], SESSION, -Infinity, now)).toBe(true)
    expect(savedSince([mine(now - 5000, '1', 'sess-other')], SESSION, -Infinity, now)).toBe(false)
    expect(savedSince([mine(now - 5000, '0')], SESSION, -Infinity, now)).toBe(false)
    expect(savedSince([mine(now - 5 * 60000)], SESSION, -Infinity, now)).toBe(false)
    // the memory tool's own hook wrote on the notepad as its call returned, after the rows: written already
    expect(savedSince([mine(now - 5000)], SESSION, now - 4000, now)).toBe(false)
    expect(savedSince([mine(now - 5000)], '', -Infinity, now)).toBe(false)
    expect(savedSince([{ ...mine(now - 5000), name: 'gate.chunk' }], SESSION, -Infinity, now)).toBe(false)
  })

  test('which store: the wake’s marker and a dashboard’s answer; another store only when both are known and differ', () => {
    expect(parseStoreMarker('<!-- counterparts:onboarding meet=done -->\n<!-- counterparts:store id=st_0123456789abcdef -->')).toBe('st_0123456789abcdef')
    expect(parseStoreMarker('<!-- counterparts:store id=st_xyz -->')).toBeNull()
    expect(otherStore('st_0123456789abcdef', 'st_fedcba9876543210')).toBe(true)
    expect(otherStore('st_0123456789abcdef', 'st_0123456789abcdef')).toBe(false)
    expect(otherStore(null, 'st_fedcba9876543210')).toBe(false)
    expect(otherStore('st_0123456789abcdef', null)).toBe(false)
  })

  // ── round 9 batch 1 (2026-12-01): the kits, and the memory mechanisms' moments ──

  /** Steps shown from `from` to `until`, each wake one entry, with its moment. */
  const play = (d: ReturnType<typeof newDirector>, from: number, until: number, rand: () => number) => {
    const shown: { moment: string; key: string; frame: string; at: number }[] = []
    let t = from
    while (t < until) {
      const a = advance(d, t, rand)
      shown.push({ moment: a.step.moment, key: stepKey(a.step), frame: a.step.frame, at: t })
      t = a.next
    }
    return { shown, t }
  }
  /** The moments in order, a run of steps of one moment once. */
  const momentsOf = (shown: { moment: string }[]): string[] => shown.map(s => s.moment).filter((m, i, a) => m !== a[i - 1])

  test('kits: the running count 0 -> 1 -> 3 -> 1 -> 0: a kit hops out per agent (kitIn<n>), he oversees them (oversee<n>, looped), they hop back one by one (kitBack<n>), and work ends as ever', () => {
    const rand = seeded(101)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    expect(trigger(d, 'agents', t, ['a'])).toBe(true)
    let p = play(d, t, t + 20000, rand)
    expect(momentsOf(p.shown).filter(m => m !== 'bridge').slice(0, 2)).toEqual(['kitIn1', 'oversee1'])
    expect(p.shown.find(s => s.moment === 'kitIn1')?.key).toBe('perk+kit1g0')
    expect(p.shown.filter(s => s.moment === 'oversee1').every(s => s.key.includes('+kit1'))).toBe(true)
    expect(d.kits).toBe(1)
    t = p.t
    // two more start together: kitIn2 then kitIn3, then oversee3 with all three kits
    expect(trigger(d, 'agents', t, ['a', 'b', 'c'])).toBe(true)
    p = play(d, t, t + 15000, rand)
    expect(momentsOf(p.shown).slice(0, 3)).toEqual(['kitIn2', 'kitIn3', 'oversee3'])
    expect(p.shown.filter(s => s.moment === 'oversee3').every(s => s.key.includes('+kit1') && s.key.includes('+kit2') && s.key.includes('+kit3'))).toBe(true)
    t = p.t
    // two end: kitBack3 then kitBack2, back to oversee1
    expect(trigger(d, 'agents', t, ['a'])).toBe(true)
    p = play(d, t, t + 15000, rand)
    expect(momentsOf(p.shown).slice(0, 3)).toEqual(['kitBack3', 'kitBack2', 'oversee1'])
    expect(d.kits).toBe(1)
    // he perks as each comes back
    expect(p.shown.filter(s => s.moment === 'kitBack3').map(s => s.frame)).toContain('perk')
    t = p.t
    // the last ends: its kit hops back, then content (the stretch ran over 10 s)
    expect(trigger(d, 'agents', t, [])).toBe(true)
    p = play(d, t, t + 8000, rand)
    expect(momentsOf(p.shown).slice(0, 2)).toEqual(['kitBack1', 'content'])
    expect(d.kits).toBe(0)
    expect(d.mode).toBe('idle')
  })

  test('kits: a fourth agent gets no kit; the plain work face for the main turn alone; a turn with agents oversees them, and their end goes back to the plain work face while the turn runs', () => {
    const rand = seeded(103)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    let p = play(d, t, t + 15000, rand)
    expect(p.shown.some(s => s.key.includes('kit'))).toBe(false)
    expect(p.shown.some(s => s.moment === 'work')).toBe(true)
    t = p.t
    // agents start while he works: the work hold is cut at once for the kits
    expect(trigger(d, 'agents', t, ['a', 'b', 'c', 'd'])).toBe(true)
    p = play(d, t, t + 15000, rand)
    expect(p.shown[0]?.moment).toBe('kitIn1')
    expect(momentsOf(p.shown).slice(0, 4)).toEqual(['kitIn1', 'kitIn2', 'kitIn3', 'oversee3'])
    expect(d.kits).toBe(3)
    expect(p.shown.some(s => s.moment === 'work')).toBe(false)
    t = p.t
    // one of four ends: still three kits, nothing changes
    expect(trigger(d, 'agents', t, ['a', 'b', 'c'])).toBe(false)
    // all end while the turn runs: they hop back, then the plain work face; the turn's end, then, ends work
    expect(trigger(d, 'agents', t, [])).toBe(true)
    p = play(d, t, t + 10000, rand)
    expect(momentsOf(p.shown).slice(0, 3)).toEqual(['kitBack3', 'kitBack2', 'kitBack1'])
    expect(p.shown.at(-1)?.key.includes('kit')).toBe(false)
    expect(p.shown.at(-1)?.moment.startsWith('kit')).toBe(false)
    expect(d.mode).toBe('work')
    t = p.t
    trigger(d, 'turnEnd', t)
    expect(play(d, t, t + 3000, rand).shown.some(s => s.key.includes('kit'))).toBe(false)
  })

  test('kits: an agent starting while he lies down gets him up (the get-up), then its kit hops out; asleep, the stretch first; a dream holds the stage and the kits hop out again after it', () => {
    const rand = seeded(107)
    const d = newDirector(0)
    let t = play(d, 0, 60000, rand).t
    expect(d.mode).toBe('lie')
    expect(trigger(d, 'agents', t, ['a'])).toBe(true)
    let p = play(d, t, t + 8000, rand)
    const ms = momentsOf(p.shown)
    expect(ms[0]).toBe('lieOut')
    expect(ms.indexOf('kitIn1')).toBeGreaterThan(0)
    expect(ms).toContain('oversee1')
    expect(p.shown.slice(0, ms.indexOf('kitIn1')).some(s => s.key.includes('kit'))).toBe(false)
    t = p.t
    trigger(d, 'agents', t, [])
    t = play(d, t, t + 200000, rand).t
    expect(d.mode).toBe('nap')
    trigger(d, 'agents', t, ['b'])
    p = play(d, t, t + 8000, rand)
    expect(momentsOf(p.shown)[0]).toBe('napOut')
    expect(momentsOf(p.shown)).toContain('kitIn1')
    t = p.t
    trigger(d, 'dream', t)
    expect(d.kits).toBe(0)
    p = play(d, t, t + 30000, rand)
    expect(p.shown.some(s => s.key.includes('kit'))).toBe(false)
    t = p.t
    trigger(d, 'dreamEnd', t)
    p = play(d, t, t + 8000, rand)
    expect(momentsOf(p.shown).slice(0, 2)).toEqual(['napOut', 'kitIn1'])
  })

  test('kits: work resumed while the last kit hops back (a task-notification turn 1.5 s after the agent ended) cuts content before it was seen, so the stretch still ends in it', () => {
    const rand = seeded(131)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    trigger(d, 'agents', t, ['a'])
    t = play(d, t, t + 60000, rand).t
    const T = t
    trigger(d, 'agents', T, [])
    play(d, T, T + 1500, rand)
    trigger(d, 'turn', T + 1500)
    play(d, T + 1500, T + 4500, rand)
    trigger(d, 'turnEnd', T + 4500)
    expect(momentsOf(play(d, T + 4500, T + 8000, rand).shown)).toContain('content')
  })

  test('kits: overseeing changes what is on screen no faster than the plain work pose (about 1.2 a second; each change a redraw in the sextant and desktop tiers), its holds stretched, every frame kept', () => {
    const rand = seeded(137)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    trigger(d, 'agents', t, ['a', 'b', 'c'])
    t = play(d, t, t + 10000, rand).t
    const p = play(d, t, t + 60000, rand)
    const rate = p.shown.length / 60
    expect(rate).toBeGreaterThan(0.9)
    expect(rate).toBeLessThanOrEqual(1.2)
    // the plain work pose, measured the same way
    const w = newDirector(0)
    let u = play(w, 0, 8000, rand).t
    trigger(w, 'prompt', u)
    trigger(w, 'turn', u)
    u = play(w, u, u + 10000, rand).t
    expect(rate).toBeLessThanOrEqual(play(w, u, u + 120000, rand).shown.length / 120 + 0.05)
    // every frame of the art's loop is still drawn
    const keys = new Set(p.shown.map(s => s.key))
    for (const st of momentSteps('oversee3')) expect(keys.has(stepKey(st))).toBe(true)
  })

  test('napping: only reminded wakes him (the stretch, then the "!"); letGo and linked arriving in the nap are dropped, not kept for when he wakes', () => {
    const rand = seeded(139)
    const d = newDirector(0)
    let t = play(d, 0, 200000, rand).t
    expect(d.mode).toBe('nap')
    expect(trigger(d, 'letGo', t)).toBe(false)
    expect(trigger(d, 'linked', t + 100)).toBe(false)
    expect(d.pending).toBeNull()
    let p = play(d, t, t + 20000, rand)
    expect(p.shown.some(s => s.moment === 'letGo' || s.moment === 'linked')).toBe(false)
    expect(d.mode).toBe('nap')
    t = p.t
    // woken by a prompt a few seconds later: nothing of them plays then either
    trigger(d, 'prompt', t)
    p = play(d, t, t + 10000, rand)
    expect(p.shown.some(s => s.moment === 'letGo' || s.moment === 'linked')).toBe(false)
    trigger(d, 'turnEnd', p.t)
    t = play(d, p.t, p.t + 200000, rand).t
    expect(d.mode).toBe('nap')
    expect(trigger(d, 'reminded', t)).toBe(true)
    p = play(d, t, t + 6000, rand)
    expect(momentsOf(p.shown).slice(0, 2)).toEqual(['napOut', 'reminded'])
    // a letGo queued while he settles into the nap (lieNapIn holds the stage) is dropped once he is asleep
    const e = newDirector(0)
    let u = play(e, 0, 119000, rand).t
    while (e.mode !== 'nap') u = play(e, u, u + 200, rand).t
    expect(trigger(e, 'letGo', u)).toBe(false)
    expect(e.pending).toBeNull()
  })

  test('review of #889: an expiry noticed by a mechanism moment or by came / a save / hello ends work with its kits sent home first (kitBack, then the plain blink), never phantom kits hopping back later', () => {
    for (const ev of ['reminded', 'came', 'note', 'hello'] as const) {
      const rand = seeded(149)
      const d = newDirector(0)
      let t = play(d, 0, 8000, rand).t
      trigger(d, 'agents', t, ['a'])
      t = play(d, t, t + 20000, rand).t
      expect(d.kits).toBe(1)
      // the agent went quiet; nothing advanced the stage before this event noticed the expiry
      const at = t + WORK.quietMs + 1000
      expect(trigger(d, ev, at)).toBe(true)
      expect(runningAgents(d)).toBe(0)
      expect(d.kits).toBe(0)
      expect(d.mode).not.toBe('work')
      const ms = momentsOf(play(d, at, at + 12000, rand).shown)
      expect(ms.slice(0, 3)).toEqual(['kitBack1', 'bridge', ev])
      // the next turn and its end: no kit hops back from nowhere
      const u = at + 60000
      play(d, at + 12000, u, rand)
      trigger(d, 'prompt', u)
      trigger(d, 'turn', u)
      const later = play(d, u, u + 8000, rand)
      trigger(d, 'turnEnd', later.t)
      const after = play(d, later.t, later.t + 5000, rand)
      expect([...later.shown, ...after.shown].some(s => s.moment.startsWith('kit'))).toBe(false)
    }
  })

  test('re-review of #889: the planner notices the expiry first (work over, the kit\'s hop home and the blink queued); came, a save or hello replacing that queue sends the kit home itself, never a phantom kit later', () => {
    for (const ev of ['came', 'note', 'hello'] as const) {
      const rand = () => 0.5
      const d = newDirector(0)
      trigger(d, 'agents', 0, ['a1'])
      let t = 0
      while (t < WORK.quietMs - 10) t = Math.max(t + 1, advance(d, t, rand).next)
      // the plan ahead already ended work: idle, the kit counted home, its hop and the blink queued and not begun
      expect(d.mode).toBe('idle')
      expect(d.kits).toBe(0)
      expect(d.queue.some(s => s.moment === 'kitBack1')).toBe(true)
      expect(d.cur.moment).not.toBe('kitBack1')
      expect(trigger(d, ev, WORK.quietMs + 1)).toBe(true)
      expect(d.kits).toBe(0)
      const ms = momentsOf(play(d, WORK.quietMs + 1, WORK.quietMs + 20000, rand).shown)
      expect(ms.slice(0, 3)).toEqual(['kitBack1', 'bridge', ev])
      const u = WORK.quietMs + 60000
      play(d, WORK.quietMs + 20000, u, rand)
      trigger(d, 'prompt', u)
      trigger(d, 'turn', u + 5)
      const later = play(d, u + 5, u + 15000, rand)
      trigger(d, 'turnEnd', later.t)
      const after = play(d, later.t, later.t + 5000, rand)
      expect([...later.shown, ...after.shown].some(s => s.moment.startsWith('kit'))).toBe(false)
    }
  })

  test('review of #889: came, a save or hello cutting queued kit hops takes their kits back off the count, so they hop out after it (never a jump from 1 kit to 3)', () => {
    for (const ev of ['came', 'note', 'hello'] as const) {
      const rand = seeded(151)
      const d = newDirector(0)
      let t = play(d, 0, 8000, rand).t
      trigger(d, 'agents', t, ['a', 'b', 'c'])
      expect(d.kits).toBe(0)
      play(d, t, t + 500, rand)
      expect(d.cur.moment).toBe('kitIn1')
      trigger(d, ev, t + 500)
      expect(d.kits).toBe(1)
      const ms = momentsOf(play(d, t + 500, t + 20000, rand).shown).filter(m => m !== 'bridge')
      const at = ms.indexOf(ev)
      expect(at).toBeGreaterThanOrEqual(0)
      const rest = ms.slice(at + 1).filter(m => m !== ev)
      expect(rest.slice(0, 3)).toEqual(['kitIn2', 'kitIn3', 'oversee3'])
      expect(d.kits).toBe(3)
    }
  })

  test('review of #889: something comes to mind, then a reminder lands during it: the spark plays out, then the "!"', () => {
    const rand = seeded(157)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    trigger(d, 'came', t)
    expect(trigger(d, 'reminded', t + 300)).toBe(false)
    expect(d.pending?.moment).toBe('reminded')
    const ms = momentsOf(play(d, t, t + 8000, rand).shown).filter(m => m !== 'bridge')
    expect(ms.slice(0, 2)).toEqual(['came', 'reminded'])
  })

  test('reminded, linked, letGo: each plays at once from sitting or at work (and back to work after); from lying he gets up first; a dream drops it', () => {
    const rand = seeded(109)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    expect(trigger(d, 'reminded', t)).toBe(true)
    let p = play(d, t, t + 3000, rand)
    expect(p.shown.find(s => s.moment === 'reminded')?.key).toBe('alert+bang0')
    expect(p.shown.map(s => s.key)).toContain('alert+bang1')
    t = p.t + 60000
    play(d, p.t, t, rand)
    // lying: up first
    expect(d.mode).toBe('lie')
    expect(trigger(d, 'linked', t)).toBe(true)
    p = play(d, t, t + 7000, rand)
    expect(momentsOf(p.shown).slice(0, 2)).toEqual(['lieOut', 'linked'])
    expect(p.shown.map(s => s.key)).toContain('sniff0+trailLink')
    t = p.t + 40000
    play(d, p.t, t, rand)
    // at work: plays over the work face and goes back to it
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    t = play(d, t, t + 5000, rand).t
    expect(trigger(d, 'letGo', t)).toBe(true)
    p = play(d, t, t + 10000, rand)
    expect(p.shown.map(s => s.key)).toContain('watchR+leaf6')
    expect(p.shown.at(-1)?.moment).not.toBe('letGo')
    expect(d.mode).toBe('work')
    // a dream: dropped, never played after it
    t = p.t + 60000
    play(d, p.t, t, rand)
    trigger(d, 'dream', t)
    expect(trigger(d, 'reminded', t + 1000)).toBe(false)
    expect(d.pending).toBeNull()
  })

  test('mechanism moments, debounce and rank: one per burst; one heard while a moment holds the stage waits for it, the highest rank wins (reminded > linked > letGo); it never cuts hello, a save or a kit hop; stale after 20 s, dropped', () => {
    const rand = seeded(113)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    expect(topMech(['letGo', 'reminded', 'linked'])).toBe('reminded')
    expect(topMech(['letGo', 'linked'])).toBe('linked')
    expect(topMech([])).toBeNull()
    // a burst: the second inside MECH.burstMs of the first plays nothing
    expect(trigger(d, 'letGo', t)).toBe(true)
    expect(trigger(d, 'reminded', t + 5000)).toBe(false)
    t = play(d, t, t + 40000, rand).t
    // a save on the notepad holds the stage: letGo then linked then letGo queue in one slot; linked plays after it
    trigger(d, 'note', t)
    expect(trigger(d, 'reminded', t + 100)).toBe(false)
    expect(d.pending?.moment).toBe('reminded')
    trigger(d, 'linked', t + 200)
    expect(d.pending?.moment).toBe('reminded')
    let p = play(d, t, t + 12000, rand)
    const ms = momentsOf(p.shown).filter(m => m !== 'bridge')
    expect(ms.slice(0, 2)).toEqual(['note', 'reminded'])
    expect(ms).not.toContain('linked')
    expect(d.pending).toBeNull()
    // hello holds it too
    t = p.t + 40000
    play(d, p.t, t, rand)
    trigger(d, 'hello', t)
    expect(trigger(d, 'reminded', t + 100)).toBe(false)
    p = play(d, t, t + 10000, rand)
    expect(momentsOf(p.shown).filter(m => m !== 'bridge' && m !== 'lieOut').slice(0, 2)).toEqual(['hello', 'reminded'])
    // a kit hop holds it
    t = p.t + 40000
    play(d, p.t, t, rand)
    trigger(d, 'agents', t, ['a'])
    play(d, t, t + 300, rand)
    expect(trigger(d, 'reminded', t + 300)).toBe(false)
    p = play(d, t + 300, t + 9000, rand)
    expect(momentsOf(p.shown).filter(m => m !== 'bridge' && m !== 'lieOut').slice(0, 2)).toEqual(['kitIn1', 'reminded'])
    // back to overseeing after it
    expect(momentsOf(p.shown)).toContain('oversee1')
    t = p.t
    trigger(d, 'agents', t, [])
    t = play(d, t, t + 40000, rand).t
    // stale: queued behind a save, then a dream begins and runs a minute; after it, the moment is not played
    trigger(d, 'note', t)
    trigger(d, 'reminded', t + 100)
    expect(d.pending).not.toBeNull()
    trigger(d, 'dream', t + 1000)
    play(d, t, t + 61000, rand)
    trigger(d, 'dreamEnd', t + 61000)
    p = play(d, t + 61000, t + 70000, rand)
    expect(momentsOf(p.shown)).not.toContain('reminded')
    expect(d.pending).toBeNull()
    expect(MECH.staleMs).toBe(20000)
  })

  test('mechanism moments, the cooldown (Mike 12-01: forgetting fires 91 times a day, association 52): letGo and linked each at most once in MECH.cooldownMs; reminded only once a burst', () => {
    // (seed 127 until batch 4's weights: its draws now put the tilt on screen at the first letGo, which then waits)
    const rand = seeded(3)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    expect(MECH.cooldownMs.letGo).toBe(10 * 60000)
    expect(MECH.cooldownMs.linked).toBe(10 * 60000)
    expect(MECH.cooldownMs.reminded).toBeUndefined()
    const t0 = t
    expect(trigger(d, 'letGo', t)).toBe(true)
    t = play(d, t, t0 + 60000, rand).t
    // past the burst, inside the cooldown: letGo nothing, linked (its own cooldown) plays
    expect(trigger(d, 'letGo', t)).toBe(false)
    expect(trigger(d, 'linked', t)).toBe(true)
    const t1 = t
    t = play(d, t, t1 + 60000, rand).t
    expect(trigger(d, 'linked', t)).toBe(false)
    // a letGo during the cooldown is not queued either (nothing waits for it)
    trigger(d, 'note', t)
    expect(trigger(d, 'letGo', t + 100)).toBe(false)
    expect(d.pending).toBeNull()
    t = play(d, t, t + 40000, rand).t
    // reminded: no cooldown, once a burst
    expect(trigger(d, 'reminded', t)).toBe(true)
    t = play(d, t, t + 31000, rand).t
    expect(trigger(d, 'reminded', t)).toBe(true)
    // after the cooldown, letGo again
    play(d, t, t0 + 10 * 60000 - 2000, rand)
    expect(trigger(d, 'letGo', t0 + 10 * 60000 - 1000)).toBe(false)
    expect(trigger(d, 'letGo', t0 + 10 * 60000 + 1000)).toBe(true)
  })

  test('mechMoments: which rows call for which moment, fresh and not another session\'s; the art draws every new moment in every tier and the PNGs cover every step', () => {
    const now = 1_000_000_000
    const row = (seq: number, name: string, detail: Record<string, string> = {}, ago = 1000) => ({ seq, at: now - ago, day: 1, name, text: '', tone: 'calm', subject: null, detail: Object.entries(detail).map(([key, value]) => ({ key, value })) })
    const since = now - 3600000
    expect(mechMoments([row(1, 'prospective.fire')], 's', since, now)).toEqual(['reminded'])
    expect(mechMoments([row(1, 'prospective.plain')], 's', since, now)).toEqual(['reminded'])
    expect(mechMoments([row(1, 'associate.flush', { deposited: '3' })], 's', since, now)).toEqual(['linked'])
    expect(mechMoments([row(1, 'associate.flush', { deposited: '0' })], 's', since, now)).toEqual([])
    expect(mechMoments([row(1, 'memory.pruned')], 's', since, now)).toEqual(['letGo'])
    expect(mechMoments([row(1, 'sleep.cycle', { faded: '2' })], 's', since, now)).toEqual(['letGo'])
    expect(mechMoments([row(1, 'sleep.cycle', { faded: '0' })], 's', since, now)).toEqual([])
    expect(mechMoments([row(1, 'band.transition', { site: 'decay', direction: 'down' })], 's', since, now)).toEqual(['letGo'])
    expect(mechMoments([row(1, 'band.transition', { site: 'decay', direction: 'up' })], 's', since, now)).toEqual([])
    // a turn's links and a dream's replay are association, not this
    expect(mechMoments([row(1, 'dream.begun', { replayLinks: '4' }), row(2, 'recall.decision', { linksReached: '2', surfacedCount: '1' })], 's', since, now)).toEqual([])
    // stale rows (a pane shown again after a while) and rows from before this session began (another's) play nothing
    expect(mechMoments([row(1, 'prospective.fire', {}, MECH_FRESH_MS + 1)], 's', since, now)).toEqual([])
    expect(mechMoments([row(1, 'prospective.fire', {}, 1000)], 's', now - 500, now)).toEqual([])
    const all = mechMoments([row(1, 'memory.pruned'), row(2, 'associate.flush', { deposited: '1' }), row(3, 'prospective.fire')], 's', since, now)
    expect(topMech(all)).toBe('reminded')
    // the art: every new moment's frames and effects in every tier, each step's PNG prebuilt
    const tiers = [FOX_FINAL.png, { ...FOX_FINAL.sextant, frames: SEXTANT_FRAMES }, FOX_FINAL.half] as unknown as { frames: Record<string, unknown>; fx: Record<string, unknown>; fxPlace: Record<string, unknown> }[]
    for (const m of ['oversee1', 'oversee2', 'oversee3', 'kitIn1', 'kitIn2', 'kitIn3', 'kitBack1', 'kitBack2', 'kitBack3', 'reminded', 'letGo', 'linked']) {
      const steps = momentSteps(m)
      expect(steps.length).toBeGreaterThan(0)
      for (const st of steps) {
        for (const tier of tiers) {
          expect(tier.frames[st.frame]).toBeDefined()
          for (const [name, place] of st.fx) {
            expect(tier.fx[name]).toBeDefined()
            expect(tier.fxPlace[place]).toBeDefined()
          }
        }
        expect(pngName(st)).toBe(`${stepKey(st)}.png`)
      }
    }
    expect(isMechMoment('letGo')).toBe(true)
    expect(isMechMoment('came')).toBe(false)
  })

  // ── round 9 batch 2 (2026-12-01): the feelings, and the variants of note and came ──

  /** Each feeling's telling step: the frame (with its effect) only it draws. */
  const FEEL_KEY: Record<string, string> = {
    feelJoy: 'joyT2', feelProud: 'stretch', feelWarm: 'blink+heart1', feelCalm: 'nod', feelCurious: 'tiltR+q1', feelSad: 'sad', feelUneasy: 'worryL', feelAngry: 'huff+puff1',
  }

  test('feelings: a word of each family plays that family\'s moment, from sitting and at work (a blink first, then back to work); an alias, any case and a first-wheel key read as their word; a word off the wheel plays nothing', () => {
    const words: Record<string, string> = { feelJoy: 'glad', feelProud: 'proud', feelWarm: 'grateful', feelCalm: 'at ease', feelCurious: 'surprised', feelSad: 'wistful', feelUneasy: 'anxious', feelAngry: 'annoyed' }
    for (const [m, w] of Object.entries(words)) {
      expect(feelingOf(w)).toBe(m as never)
      expect(isFeelMoment(m)).toBe(true)
      const d = newDirector(0)
      const rand = seeded(131)
      const t = play(d, 0, 8000, rand).t
      expect(trigger(d, m as never, t)).toBe(true)
      const p = play(d, t, t + 4000, rand)
      expect(p.shown.filter(s => s.moment === m).map(s => s.key)).toContain(FEEL_KEY[m])
      expect(d.mode).toBe('idle')
    }
    expect(feelingOf('thankful')).toBe('feelWarm')
    expect(feelingOf('  Curious ')).toBe('feelCurious')
    expect(feelingOf('fear.insecure')).toBe('feelUneasy')
    expect(feelingOf('blorp')).toBeNull()
    expect(feelingOf('')).toBeNull()
    expect(isFeelMoment('came')).toBe(false)
    // a poll's first words, newest first: the newest on the wheel; none on it, nothing
    expect(topFeeling(['blorp', 'glad', 'sad'])).toBe('feelJoy')
    expect(topFeeling(['blorp'])).toBeNull()
    expect(topFeeling([])).toBeNull()
    // at work: over the alert face behind a blink, then back to it
    const d = newDirector(0)
    const rand = seeded(137)
    trigger(d, 'turn', 0)
    const t = play(d, 0, 6000, rand).t
    expect(trigger(d, 'feelSad', t)).toBe(true)
    const p = play(d, t, t + 8000, rand)
    const ms = momentsOf(p.shown)
    expect(ms.slice(0, 2)).toEqual(['bridge', 'feelSad'])
    expect(ms.slice(ms.indexOf('feelSad') + 1)[0]).toBe('bridge')
    expect(p.shown.at(-1)?.frame === 'perk' || WORK_FRAMES.has(p.shown.at(-1)?.frame ?? '')).toBe(true)
    expect(d.mode).toBe('work')
  })

  test('feelings, the pace: at most one in FEEL.cooldownMs (3 min), counted from when one begins; one dropped spends nothing; lying down or napping a feeling is skipped (nothing wakes or gets him up); a dream drops it', () => {
    expect(FEEL.cooldownMs).toBe(3 * 60000)
    const rand = seeded(139)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    expect(trigger(d, 'feelJoy', t)).toBe(true)
    const t0 = t
    t = play(d, t, t0 + 30000, rand).t
    expect(trigger(d, 'feelSad', t)).toBe(false)
    expect(d.pending).toBeNull()
    // lying (45 s after the last activity): skipped, he stays down, and nothing is spent
    const e = newDirector(0)
    let u = play(e, 0, 50000, rand).t
    expect(e.mode).toBe('lie')
    expect(trigger(e, 'feelWarm', u)).toBe(false)
    expect(e.pending).toBeNull()
    expect(e.feelAt).toBe(-Infinity)
    let p = play(e, u, u + 5000, rand)
    expect(momentsOf(p.shown)).not.toContain('feelWarm')
    expect(momentsOf(p.shown)).not.toContain('lieOut')
    // napping: likewise
    u = play(e, p.t, 130000, rand).t
    expect(e.mode).toBe('nap')
    expect(trigger(e, 'feelCalm', u)).toBe(false)
    p = play(e, u, u + 5000, rand)
    expect(p.shown.every(s => poseOf(s.frame) === 'asleep')).toBe(true)
    // up again (a prompt), sitting after the turn: a feeling plays (the skipped ones spent nothing)
    trigger(e, 'prompt', p.t)
    trigger(e, 'turnEnd', p.t + 2000)
    u = play(e, p.t, p.t + 6000, rand).t
    expect(trigger(e, 'feelCalm', u)).toBe(true)
    // past the cooldown, the first director's next feeling plays
    t = play(d, t, t0 + FEEL.cooldownMs + 1000, rand).t
    trigger(d, 'look', t)
    t = play(d, t, t + 3000, rand).t
    expect(trigger(d, 'feelSad', t)).toBe(true)
    // a dream: dropped, never played after it
    t = play(d, t, t + FEEL.cooldownMs + 1000, rand).t
    trigger(d, 'dream', t)
    expect(trigger(d, 'feelJoy', t + 1000)).toBe(false)
    expect(d.pending).toBeNull()
  })

  test('feelings and the slot: a feeling never cuts a moment (a save, hello, a mechanism moment): it waits in the one slot if free and plays after; a mechanism moment outranks it there; a feeling waiting more than 20 s is dropped', () => {
    const rand = seeded(149)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    // a save, then its feeling 2 s later: the notepad plays out, then the feeling
    trigger(d, 'note', t)
    expect(trigger(d, 'feelWarm', t + 2000)).toBe(false)
    expect(d.pending?.moment).toBe('feelWarm')
    let p = play(d, t, t + 10000, rand)
    expect(momentsOf(p.shown).filter(m => m !== 'bridge').slice(0, 2)).toEqual(['note', 'feelWarm'])
    // a mechanism moment and a feeling in the same poll: the mechanism plays, the feeling waits its turn in the slot
    t = play(d, p.t, p.t + FEEL.cooldownMs, rand).t
    trigger(d, 'turn', t)
    t = play(d, t, t + 3000, rand).t
    expect(trigger(d, 'reminded', t)).toBe(true)
    expect(trigger(d, 'feelCurious', t)).toBe(false)
    expect(d.pending?.moment).toBe('feelCurious')
    p = play(d, t, t + 10000, rand)
    expect(momentsOf(p.shown).filter(m => m !== 'bridge').slice(0, 2)).toEqual(['reminded', 'feelCurious'])
    // the slot taken by a mechanism moment: the feeling is not kept; a mechanism replaces a waiting feeling
    t = play(d, p.t, p.t + FEEL.cooldownMs + 40000, rand).t
    trigger(d, 'hello', t)
    trigger(d, 'linked', t + 100)
    expect(trigger(d, 'feelJoy', t + 200)).toBe(false)
    expect(d.pending?.moment).toBe('linked')
    p = play(d, t, t + 12000, rand)
    expect(momentsOf(p.shown)).not.toContain('feelJoy')
    t = play(d, p.t, p.t + 40000, rand).t
    trigger(d, 'hello', t)
    trigger(d, 'feelJoy', t + 100)
    expect(d.pending?.moment).toBe('feelJoy')
    trigger(d, 'letGo', t + 200)
    expect(d.pending?.moment).toBe('letGo')
    // stale: a feeling queued behind a dream that runs a minute is dropped
    t = play(d, t, t + 40000, rand).t
    trigger(d, 'note', t)
    trigger(d, 'feelSad', t + 100)
    expect(d.pending?.moment).toBe('feelSad')
    trigger(d, 'dream', t + 1000)
    play(d, t, t + 61000, rand)
    trigger(d, 'dreamEnd', t + 61000)
    p = play(d, t + 61000, t + 70000, rand)
    expect(momentsOf(p.shown)).not.toContain('feelSad')
    expect(d.pending).toBeNull()
    expect(FEEL.staleMs).toBe(20000)
  })

  test('variants: note and came each play one of their variants by the art\'s weights, never the same twice running; each variant\'s steps are named note or came', () => {
    expect(FOX_FINAL.variants.note).toEqual({ note: 0.45, noteThink: 0.3, noteDone: 0.25 })
    expect(FOX_FINAL.variants.came).toEqual({ came: 0.5, cameWag: 0.3, cameLook: 0.2 })
    for (const v of ['noteThink', 'noteDone']) expect(momentSteps(v).every(s => s.moment === 'note')).toBe(true)
    for (const v of ['cameWag', 'cameLook']) expect(momentSteps(v).every(s => s.moment === 'came')).toBe(true)
    const rand = seeded(151)
    for (const base of ['note', 'came'] as const) {
      const d = newDirector(0)
      const seen: string[] = []
      for (let i = 0; i < 300; i++) seen.push(pickVariant(d, base, rand))
      for (let i = 1; i < seen.length; i++) expect(seen[i]).not.toBe(seen[i - 1])
      expect(new Set(seen)).toEqual(new Set(Object.keys(FOX_FINAL.variants[base])))
    }
    // through trigger: saves a while apart, came at each prompt; the frames each variant draws show up, never one twice running
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    const notes: string[] = []
    const cames: string[] = []
    for (let i = 0; i < 12; i++) {
      trigger(d, 'note', t, [], rand)
      notes.push(d.lastVariant.note ?? '')
      t = play(d, t, t + 5000, rand).t
      trigger(d, 'came', t, [], rand)
      cames.push(d.lastVariant.came ?? '')
      const p = play(d, t, t + 4000, rand)
      expect(p.shown.filter(s => s.moment === 'came').length).toBeGreaterThan(0)
      t = p.t
    }
    for (const list of [notes, cames]) for (let i = 1; i < list.length; i++) expect(list[i]).not.toBe(list[i - 1])
    // lying, came stays cameLie (no variant spent)
    t = play(d, t, t + 50000, rand).t
    expect(d.mode).toBe('lie')
    const last = d.lastVariant.came
    trigger(d, 'came', t, [], rand)
    expect(d.lastVariant.came).toBe(last)
    expect(momentsOf(play(d, t, t + 4000, rand).shown)[0]).toBe('cameLie')
  })

  test('variants at a turn boundary: a noteThink or noteDone as the turn ends, and a cameWag or cameLook as work begins or ends, play through like note and came', () => {
    /** A rand that picks the variant at `at` of the cumulative weights, then the seeded one. */
    const pickAt = (at: number) => () => at
    for (const [v, at, frame] of [['noteThink', 0.6, 'noteUp'], ['noteDone', 0.9, 'noteGlad']] as const) {
      const rand = seeded(157)
      const d = newDirector(0)
      trigger(d, 'turn', 0)
      const t = play(d, 0, 6000, rand).t
      trigger(d, 'note', t, [], pickAt(at))
      expect(d.lastVariant.note).toBe(v)
      play(d, t, t + 500, rand)
      expect(trigger(d, 'turnEnd', t + 500)).toBe(false)
      const p = play(d, t + 500, t + 8000, rand)
      expect(p.shown.map(s => s.frame)).toContain(frame)
      const end = p.shown.findLastIndex(s => s.moment === 'note')
      expect(p.shown.slice(end + 1).map(s => s.frame)).toContain('idle')
      expect(d.mode).toBe('idle')
    }
    for (const [v, at, frame] of [['cameWag', 0.6, 'perkT2'], ['cameLook', 0.9, 'perkUp']] as const) {
      const rand = seeded(163)
      const d = newDirector(0)
      let t = play(d, 0, 6000, rand).t
      // after the prompt's tilt, as the turn begins: the variant plays out, then work
      trigger(d, 'prompt', t)
      trigger(d, 'came', t + 100, [], pickAt(at))
      expect(d.lastVariant.came).toBe(v)
      trigger(d, 'turn', t + 200)
      let p = play(d, t, t + 6000, rand)
      expect(momentsOf(p.shown).filter(m => m !== 'bridge').slice(0, 2)).toEqual(['tilt', 'came'])
      expect(p.shown.map(s => s.key)).toContain(`${frame}+spark1`)
      // at work, the variant again (another one) as the turn ends: it plays through
      t = p.t
      trigger(d, 'came', t, [], pickAt(0))
      play(d, t, t + 300, rand)
      expect(trigger(d, 'turnEnd', t + 300)).toBe(false)
      p = play(d, t + 300, t + 6000, rand)
      expect(p.shown.filter(s => s.moment === 'came').length).toBeGreaterThan(0)
      expect(d.mode).toBe('idle')
    }
  })

  test('feltWords: a deposit or a recall carrying a feeling, this session\'s and fresh, gives its first memory\'s first word, newest first; the art draws every new moment in every tier and the PNGs cover every step', () => {
    const now = 1_000_000_000
    const felt = (list: { id: string; words: string[] }[]) => ({ felt: JSON.stringify(list) })
    const row = (seq: number, name: string, detail: Record<string, string> = {}, ago = 1000) => ({ seq, at: now - ago, day: 1, name, text: '', tone: 'calm', subject: null, detail: Object.entries(detail).map(([key, value]) => ({ key, value })) })
    const since = now - 3600000
    const mine = { session: 's', accepted: '1' }
    expect(feltWords([row(1, 'gate.deposit', { ...mine, ...felt([{ id: 'mem_a', words: ['glad', 'proud'] }]) })], 's', since, now)).toEqual(['glad'])
    expect(feltWords([row(1, 'recall.decision', { ...mine, surfacedCount: '2', ...felt([{ id: 'mem_a', words: [] }, { id: 'mem_b', words: ['wistful'] }]) })], 's', since, now)).toEqual(['wistful'])
    // newest first; a row with no words, another session's, a stale one and one from before the session give nothing
    expect(feltWords([row(1, 'gate.deposit', { ...mine, ...felt([{ id: 'mem_a', words: ['sad'] }]) }, 5000), row(2, 'gate.deposit', { ...mine, ...felt([{ id: 'mem_b', words: ['calm'] }]) }, 2000)], 's', since, now)).toEqual(['calm', 'sad'])
    expect(feltWords([row(1, 'gate.deposit', mine)], 's', since, now)).toEqual([])
    expect(feltWords([row(1, 'gate.deposit', { ...mine, session: 'other', ...felt([{ id: 'mem_a', words: ['sad'] }]) })], 's', since, now)).toEqual([])
    expect(feltWords([row(1, 'gate.deposit', { ...mine, ...felt([{ id: 'mem_a', words: ['sad'] }]) }, MECH_FRESH_MS + 1)], 's', since, now)).toEqual([])
    expect(feltWords([row(1, 'gate.deposit', { accepted: '1', ...felt([{ id: 'mem_a', words: ['sad'] }]) }, 1000)], 's', now - 500, now)).toEqual([])
    expect(feltWords([row(1, 'gate.deposit', { accepted: '1', ...felt([{ id: 'mem_a', words: ['sad'] }]) }, 1000)], 's', since, now)).toEqual(['sad'])
    // the art: every new moment's frames and effects in every tier, each step's PNG prebuilt
    const tiers = [FOX_FINAL.png, { ...FOX_FINAL.sextant, frames: SEXTANT_FRAMES }, FOX_FINAL.half] as unknown as { frames: Record<string, unknown>; fx: Record<string, unknown>; fxPlace: Record<string, unknown> }[]
    for (const m of [...Object.keys(FEEL_KEY), 'noteThink', 'noteDone', 'cameWag', 'cameLook']) {
      const steps = momentSteps(m)
      expect(steps.length).toBeGreaterThan(0)
      for (const st of steps) {
        for (const tier of tiers) {
          expect(tier.frames[st.frame]).toBeDefined()
          for (const [name, place] of st.fx) {
            expect(tier.fx[name]).toBeDefined()
            expect(tier.fxPlace[place]).toBeDefined()
          }
        }
        expect(pngName(st)).toBe(`${stepKey(st)}.png`)
      }
    }
    // the new colours land on hand-picked 256-colour entries
    for (const c of ['#f7a', '#dde', '#99a']) expect(TEXT_256[hex6(c)]).toBeDefined()
  })

  // ── round 9 batch 3 (2026-12-01): the rest of the mechanisms, and the session's moments ──

  test('batch 3 mechMoments: weighed (revision.pressure, contradiction.proposed/.flagged), settled (contradiction.settled, not a dream\'s merge or fold), both in one poll weighSettle, merged (memory.merged, a dream\'s merge or fold), becameCore (band.promoted); another session\'s and stale rows nothing', () => {
    const now = 1_000_000_000
    const row = (seq: number, name: string, detail: Record<string, string> = {}, ago = 1000) => ({ seq, at: now - ago, day: 1, name, text: '', tone: 'calm', subject: null, detail: Object.entries(detail).map(([key, value]) => ({ key, value })) })
    const since = now - 3600000
    const of = (...rows: ReturnType<typeof row>[]) => mechMoments(rows, 's', since, now)
    for (const n of ['revision.pressure', 'contradiction.flagged']) expect(of(row(1, n))).toEqual(['weighed'])
    // a proposal as core writes it today (pair, holds, over, rule, cosine, sameSession, faded, bandDrop, day; no session):
    // whose deposit it was is unknown, so it plays nothing
    const proposed = { pair: 'cp_1', holds: 'mem_a', over: 'mem_b', rule: 'slot', cosine: '0.91', sameSession: 'true', faded: 'false', bandDrop: '0', day: '1' }
    expect(of(row(1, 'contradiction.proposed', proposed))).toEqual([])
    // one naming this session (should core store it) plays; another session's does not
    expect(of(row(1, 'contradiction.proposed', { ...proposed, session: 's' }))).toEqual(['weighed'])
    expect(of(row(1, 'contradiction.settled', { source: 'session', actor: 'session', actorId: 's' }))).toEqual(['settled'])
    expect(of(row(1, 'contradiction.settled', { source: 'slot' }))).toEqual(['settled'])
    expect(of(row(1, 'contradiction.settled', { source: 'dream-merge' }))).toEqual([])
    expect(of(row(1, 'contradiction.settled', { source: 'fold' }))).toEqual([])
    expect(of(row(1, 'memory.merged'))).toEqual(['merged'])
    expect(of(row(1, 'dream.changed', { merge: '2' }))).toEqual(['merged'])
    expect(of(row(1, 'dream.changed', { fold: '1' }))).toEqual(['merged'])
    expect(of(row(1, 'dream.changed', { applied: '3' }))).toEqual([])
    expect(of(row(1, 'band.promoted'))).toEqual(['becameCore'])
    // a weighed and a settled in one poll: the two in one
    expect(of(row(1, 'revision.pressure'), row(2, 'contradiction.settled', { source: 'session' }))).toEqual(['weighSettle'])
    // another session's (a settle it made names it as its actor; a proposal its session), a stale row: nothing
    expect(of(row(1, 'contradiction.settled', { source: 'session', actor: 'session', actorId: 'other' }))).toEqual([])
    expect(of(row(1, 'contradiction.proposed', { ...proposed, session: 'other' }))).toEqual([])
    expect(of(row(1, 'band.promoted', {}, MECH_FRESH_MS + 1))).toEqual([])
    // ranks: reminded 3 > becameCore 2.6 > settled = weighSettle 2.2 > linked 2 > merged 1.6 > weighed 1.3 > letGo 1
    expect(topMech(['weighed', 'merged', 'letGo'])).toBe('merged')
    expect(topMech(['merged', 'linked', 'weighSettle'])).toBe('weighSettle')
    expect(topMech(['becameCore', 'settled', 'reminded'])).toBe('reminded')
    expect(topMech(['becameCore', 'settled'])).toBe('becameCore')
    expect(topMech(['weighed', 'letGo'])).toBe('weighed')
    for (const m of ['weighed', 'settled', 'weighSettle', 'merged', 'becameCore']) expect(isMechMoment(m)).toBe(true)
  })

  test('batch 3 mechanism moments: each plays from sitting with its effect (the dots, the check, the notes, the star); weighSettle the dots then the check', () => {
    const want: Record<string, string[]> = {
      weighed: ['weighL+think1', 'weighR+think1+think2+think3'],
      settled: ['idle+check0', 'nod+check1'],
      weighSettle: ['weighR+think1+think2+think3', 'nod+check1'],
      merged: ['patDown+notes1', 'watchL+notes3'],
      becameCore: ['proudUp+star0', 'proudUp+star2'],
    }
    for (const [m, keys] of Object.entries(want)) {
      const rand = seeded(201)
      const d = newDirector(0)
      const t = play(d, 0, 8000, rand).t
      expect(trigger(d, m as Parameters<typeof trigger>[1], t)).toBe(true)
      const p = play(d, t, t + 5000, rand)
      const shown = p.shown.map(s => s.key)
      for (const k of keys) expect(shown).toContain(k)
      // in order
      expect(shown.indexOf(keys[0] ?? '')).toBeLessThan(shown.indexOf(keys[1] ?? ''))
    }
  })

  test('batch 3 cooldowns: weighed and settled 5 min, merged 10 min, becameCore none; weighSettle is held by both clocks (settled cooling: weighed alone; both: nothing)', () => {
    expect(MECH.cooldownMs.weighed).toBe(5 * 60000)
    expect(MECH.cooldownMs.settled).toBe(5 * 60000)
    expect(MECH.cooldownMs.merged).toBe(10 * 60000)
    expect(MECH.cooldownMs.becameCore).toBeUndefined()
    const rand = seeded(203)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    // at work (a turn with a model request now and then), so he never lies down between them
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    const work = (until: number) => {
      while (t < until) {
        t = play(d, t, Math.min(until, t + 20000), rand).t
        trigger(d, 'step', t)
      }
      return t
    }
    t = work(t + 5000)
    const t0 = t
    expect(trigger(d, 'merged', t)).toBe(true)
    t = work(t0 + 60000)
    expect(trigger(d, 'merged', t)).toBe(false)
    // becameCore: none, only the burst
    expect(trigger(d, 'becameCore', t)).toBe(true)
    t = work(t + 40000)
    expect(trigger(d, 'becameCore', t)).toBe(true)
    t = work(t + 40000)
    // settled now: its clock runs 5 min; weighSettle inside it plays weighed alone
    expect(trigger(d, 'settled', t)).toBe(true)
    const ts = t
    t = work(t + 40000)
    expect(trigger(d, 'weighSettle', t)).toBe(true)
    let p = play(d, t, t + 5000, rand)
    expect(momentsOf(p.shown)).toContain('weighed')
    expect(momentsOf(p.shown)).not.toContain('weighSettle')
    t = p.t
    t = work(t + 40000)
    // both cooling: nothing
    expect(trigger(d, 'weighSettle', t)).toBe(false)
    // past both: the two in one
    t = work(ts + 6 * 60000)
    expect(trigger(d, 'weighSettle', t)).toBe(true)
    p = play(d, t, t + 6000, rand)
    expect(momentsOf(p.shown)).toContain('weighSettle')
    // the merged clock: 10 min from its start
    expect(trigger(d, 'merged', t0 + 10 * 60000 - 1000)).toBe(false)
  })

  test('batch 3 burst: a settled within 60 s of a weighed beginning is exempt (it waits for weighed, then plays: the dots, then the check); a settled after another moment inside the burst plays nothing', () => {
    const rand = seeded(207)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    expect(trigger(d, 'weighed', t)).toBe(true)
    play(d, t, t + 1000, rand)
    // one poll (15 s) later, mid-burst
    expect(trigger(d, 'settled', t + 1000)).toBe(false)
    expect(d.pending?.moment).toBe('settled')
    let p = play(d, t + 1000, t + 8000, rand)
    expect(momentsOf(p.shown).filter(m => m !== 'bridge').slice(0, 2)).toEqual(['weighed', 'settled'])
    expect(p.shown.map(s => s.key)).toContain('nod+check1')
    // after a merged, a settled inside the burst: nothing
    t = play(d, p.t, p.t + 6 * 60000, rand).t
    expect(trigger(d, 'merged', t)).toBe(true)
    p = play(d, t, t + 5000, rand)
    expect(trigger(d, 'settled', p.t)).toBe(false)
    expect(d.pending).toBeNull()
    // a weighed waiting in the slot behind a save, and its settled arriving: weighSettle plays after the save
    const e = newDirector(0)
    let u = play(e, 0, 8000, rand).t
    trigger(e, 'note', u)
    expect(trigger(e, 'weighed', u + 100)).toBe(false)
    expect(trigger(e, 'settled', u + 200)).toBe(false)
    expect(e.pending?.moment).toBe('weighSettle')
    p = play(e, u, u + 12000, rand)
    expect(momentsOf(p.shown).filter(m => m !== 'bridge')).toContain('weighSettle')
    u = p.t
  })

  test('review of #892: a feeling waiting in the slot does not let a mechanism moment past the burst', () => {
    const rand = seeded(211)
    const d = newDirector(0)
    const t = play(d, 0, 8000, rand).t
    expect(trigger(d, 'letGo', t)).toBe(true)
    play(d, t, t + 5000, rand)
    // a save holds the stage; a feeling waits in the slot
    trigger(d, 'note', t + 5000)
    expect(trigger(d, 'feelJoy', t + 5100)).toBe(false)
    expect(d.pending?.moment).toBe('feelJoy')
    // 10 s after letGo began: the same burst; it must not replace the feeling and play
    expect(trigger(d, 'reminded', t + 10000)).toBe(false)
    expect(d.pending?.moment).toBe('feelJoy')
    const p = play(d, t + 10000, t + 20000, rand)
    expect(momentsOf(p.shown)).not.toContain('reminded')
  })

  test('review of #892: a feeling (or a cooled mechanism moment) cut by a save or a recall spends no cooldown', () => {
    const rand = seeded(213)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    // at work, so he never lies down between them
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    t = play(d, t, t + 5000, rand).t
    expect(trigger(d, 'feelJoy', t)).toBe(true)
    play(d, t, t + 300, rand)
    expect(d.feelAt).toBe(t)
    // a save cuts it 300 ms in
    trigger(d, 'note', t + 300)
    expect(d.feelAt).toBe(-Infinity)
    t = play(d, t + 300, t + 10000, rand).t
    // so the next feeling plays (within 3 min of the cut one)
    expect(trigger(d, 'feelSad', t)).toBe(true)
    expect(d.feelAt).toBe(t)
    t = play(d, t, t + 40000, rand).t
    // a merged cut by a recall: its 10-min clock goes back
    expect(trigger(d, 'merged', t)).toBe(true)
    play(d, t, t + 400, rand)
    trigger(d, 'came', t + 400)
    expect(d.mechAt.merged ?? -Infinity).toBe(-Infinity)
    t = play(d, t + 400, t + 40000, rand).t
    expect(trigger(d, 'merged', t)).toBe(true)
    // one that played out keeps its clock
    t = play(d, t, t + 40000, rand).t
    const kept = d.mechAt.merged
    expect(kept).toBeGreaterThan(0)
    trigger(d, 'note', t)
    expect(d.mechAt.merged).toBe(kept)
  })

  test('review of #892: pickVariant at the float edge (a draw of 1, or one that leaves the remainder at 0) picks a valid variant, never the last one played', () => {
    const d = newDirector(0)
    for (const base of ['note', 'came'] as const) {
      for (let i = 0; i < 4; i++) {
        const last = d.lastVariant[base]
        const v = pickVariant(d, base, () => 1)
        expect(v).not.toBe(last)
        expect(momentSteps(v).length).toBeGreaterThan(0)
        const w = pickVariant(d, base, () => 0.9999999999999999)
        expect(w).not.toBe(v)
      }
    }
  })

  test('becameCore wakes a nap (the stretch, then the star); merged and weighed arriving in a nap are dropped; a merged heard as a dream ends waits for the get-up', () => {
    const rand = seeded(217)
    const d = newDirector(0)
    let t = play(d, 0, 130000, rand).t
    expect(d.mode).toBe('nap')
    expect(trigger(d, 'merged', t)).toBe(false)
    expect(trigger(d, 'weighed', t)).toBe(false)
    expect(d.pending).toBeNull()
    expect(trigger(d, 'becameCore', t)).toBe(true)
    let p = play(d, t, t + 6000, rand)
    expect(momentsOf(p.shown).slice(0, 2)).toEqual(['napOut', 'becameCore'])
    expect(p.shown.map(s => s.key)).toContain('proudUp+star2')
    // a dream, its end and the night's merge in one poll: napOut, then merged
    t = p.t + 1000
    play(d, p.t, t, rand)
    trigger(d, 'dream', t)
    t = play(d, t, t + 30000, rand).t
    trigger(d, 'dreamEnd', t)
    expect(trigger(d, 'merged', t)).toBe(false)
    expect(d.pending?.moment).toBe('merged')
    p = play(d, t, t + 8000, rand)
    expect(momentsOf(p.shown).slice(0, 2)).toEqual(['napOut', 'merged'])
  })

  test('focused: once a main turn has run 2 min he takes the focus face (focusIn once), its holds 3-7 s and its calm moments (the tail tip, a slow blink; no wag, no glance); the kits\' oversee wins; the turn\'s end ends it', () => {
    expect(FOCUS.afterMs).toBe(120000)
    const rand = seeded(221)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    const t0 = t
    // keep the turn alive (a model request every 20 s)
    const run = (until: number) => {
      const shown: { moment: string; key: string; frame: string; at: number }[] = []
      while (t < until) {
        const next = Math.min(until, t + 20000)
        shown.push(...play(d, t, next, rand).shown)
        t = next
        trigger(d, 'step', t)
      }
      return shown
    }
    const early = run(t0 + 119000)
    expect(momentsOf(early)).not.toContain('focusIn')
    expect(momentsOf(early)).toContain('workWag')
    const late = run(t0 + 240000)
    const ms = momentsOf(late)
    expect(ms.filter(m => m === 'focusIn').length).toBe(1)
    const focused = ms.slice(ms.indexOf('focusIn'))
    expect(focused).not.toContain('workWag')
    expect(focused).not.toContain('workGlance')
    expect(ms.some(m => m === 'focusTail' || m === 'focusBlink')).toBe(true)
    expect(late.filter(s => s.moment === 'focus').every(s => s.frame === 'focus')).toBe(true)
    // a save mid-focus: one blink back to the focus face, no second focusIn
    trigger(d, 'note', t)
    const after = run(t + 15000)
    expect(momentsOf(after)).not.toContain('focusIn')
    expect(after.map(s => s.frame)).toContain('focus')
    // an agent: the kits' loop, not the focus face
    trigger(d, 'agents', t, ['a'])
    const kits = run(t + 20000)
    expect(momentsOf(kits)).toContain('oversee1')
    trigger(d, 'agents', t, [])
    // the turn ends: content (a long stretch), then sitting; the next turn starts over (no focus for 2 min)
    trigger(d, 'turnEnd', t)
    play(d, t, t + 5000, rand)
    expect(d.focused).toBe(false)
    expect(d.mode).toBe('idle')
  })

  test('sniffAir: a web call at work plays it (nose up, the air); at most once in 2 min; one while a moment holds the stage is dropped and spends nothing; not at work, nothing', () => {
    expect(FOX_SESSION.sniffAirCooldownMs).toBe(120000)
    const rand = seeded(223)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    expect(trigger(d, 'web', t)).toBe(false)
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    t = play(d, t, t + 5000, rand).t
    expect(trigger(d, 'web', t)).toBe(true)
    let p = play(d, t, t + 4000, rand)
    expect(p.shown.map(s => s.key)).toContain('sniffUp2+air1')
    expect(p.shown.at(-1)?.moment).not.toBe('sniffAir')
    expect(d.mode).toBe('work')
    t = p.t
    trigger(d, 'step', t)
    expect(trigger(d, 'web', t)).toBe(false)
    // past the cooldown, a save on screen: dropped, the clock unspent
    t = play(d, t, t + 20000, rand).t
    trigger(d, 'step', t)
    t = play(d, t, t + 20000, rand).t
    trigger(d, 'step', t)
    t = play(d, t, t + 20000, rand).t
    trigger(d, 'step', t)
    t = play(d, t, t + 20000, rand).t
    trigger(d, 'step', t)
    t = play(d, t, t + 20000, rand).t
    trigger(d, 'step', t)
    t = play(d, t, t + 21000, rand).t
    trigger(d, 'step', t)
    const before = d.sniffAt
    trigger(d, 'note', t)
    expect(trigger(d, 'web', t + 100)).toBe(false)
    expect(d.sniffAt).toBe(before)
    expect(d.pending).toBeNull()
    p = play(d, t, t + 8000, rand)
    expect(momentsOf(p.shown)).not.toContain('sniffAir')
    expect(trigger(d, 'web', p.t)).toBe(true)
  })

  test('shakeOff: a failed call at work plays it (eyes squeezed, the shake, the ticks); at most once in 3 min; dropped while held', () => {
    expect(FOX_SESSION.shakeOffCooldownMs).toBe(180000)
    const rand = seeded(227)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    t = play(d, t, t + 5000, rand).t
    expect(trigger(d, 'fail', t)).toBe(true)
    const p = play(d, t, t + 3000, rand)
    expect(p.shown.map(s => s.key)).toEqual(expect.arrayContaining(['shakeL+shk', 'shakeR+shk', 'shake0']))
    t = p.t
    trigger(d, 'step', t)
    expect(trigger(d, 'fail', t + 1000)).toBe(false)
    // held (a recall playing): dropped, the clock unspent
    trigger(d, 'came', t + 200000)
    expect(trigger(d, 'fail', t + 200100)).toBe(false)
    expect(d.shakeAt).toBeLessThan(t + 200000)
  })

  test('welcome back: a prompt after 20 min with no prompt, turn, call or agent: welcome in place of the tilt (sitting), lieOut then welcome (lying), welcomeNap in place of napOut and the tilt (asleep); under 20 min, the tilt; mechanism moments are not life; came follows it', () => {
    expect(FOX_SESSION.welcomeAfterMs).toBe(20 * 60000)
    const rand = seeded(229)
    // 21 min with nothing but a reminder (a mechanism moment is not life) and a slash command (not life either, but it
    // gets him up and starts the idle clock over: from there he lies down at 45 s and naps at 2 min)
    const at = (lieOrNap: 'lie' | 'nap') => {
      const d = newDirector(0)
      play(d, 0, 10 * 60000, rand)
      trigger(d, 'reminded', 10 * 60000)
      play(d, 10 * 60000, 21 * 60000, rand)
      trigger(d, 'look', 21 * 60000)
      const t = play(d, 21 * 60000, 21 * 60000 + (lieOrNap === 'lie' ? 60000 : 150000), rand).t
      expect(d.mode).toBe(lieOrNap)
      return { d, t }
    }
    const asleep = at('nap')
    trigger(asleep.d, 'prompt', asleep.t)
    let p = play(asleep.d, asleep.t, asleep.t + 5000, rand)
    expect(momentsOf(p.shown)[0]).toBe('welcomeNap')
    expect(momentsOf(p.shown)).not.toContain('napOut')
    expect(momentsOf(p.shown)).not.toContain('tilt')
    const lying = at('lie')
    trigger(lying.d, 'prompt', lying.t)
    p = play(lying.d, lying.t, lying.t + 5000, rand)
    expect(momentsOf(p.shown).slice(0, 2)).toEqual(['lieOut', 'welcome'])
    // under 20 min: the tilt; and something coming to mind as he looks up follows the welcome as it follows the tilt
    const f = newDirector(0)
    let v = play(f, 0, 8000, rand).t
    trigger(f, 'prompt', v)
    expect(momentsOf(play(f, v, v + 2000, rand).shown)).toContain('tilt')
    trigger(f, 'turnEnd', v + 2000)
    v = play(f, v + 2000, v + 2000 + 21 * 60000, rand).t
    trigger(f, 'look', v)
    v = play(f, v, v + 3000, rand).t
    expect(f.mode).toBe('idle')
    trigger(f, 'prompt', v)
    trigger(f, 'came', v + 100)
    p = play(f, v, v + 8000, rand)
    expect(momentsOf(p.shown).filter(m => m !== 'bridge').slice(0, 2)).toEqual(['welcome', 'came'])
  })

  test('settleIn: the session_end call marks its turn, whose end plays settleIn in place of content; he holds the wrap through the rest of that turn, a slash command and the poll\'s rows; a prompt gets him up (settleOut, then the tilt); so do a save, a recall, hello and an agent starting', () => {
    const rand = seeded(233)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    t = play(d, t, t + 20000, rand).t
    trigger(d, 'note', t)
    expect(trigger(d, 'bye', t)).toBe(false)
    expect(d.bye).toBe(true)
    t = play(d, t, t + 5000, rand).t
    trigger(d, 'turnCall', t)
    trigger(d, 'step', t)
    expect(trigger(d, 'turnEnd', t)).toBe(true)
    let p = play(d, t, t + 5000, rand)
    expect(momentsOf(p.shown)).toContain('settleIn')
    expect(momentsOf(p.shown)).not.toContain('content')
    expect(p.shown.at(-1)?.frame).toBe('tailWrap')
    expect(d.mode).toBe('wrap')
    // the turn's stragglers, a slash command, the poll's rows: still wrapped, long past when he would lie down
    t = p.shown.at(-1)?.at ?? t
    for (const ev of ['busy', 'busyEnd', 'turnCall', 'step', 'turnEnd', 'look', 'linked', 'feelWarm', 'merged'] as const) trigger(d, ev, t)
    p = play(d, t, t + 10 * 60000, rand)
    expect(p.shown.every(s => s.frame === 'tailWrap')).toBe(true)
    expect(d.mode).toBe('wrap')
    // a prompt (10 min on: under the 20 of a welcome back): settleOut, then the tilt, then work
    t += 10 * 60000
    trigger(d, 'prompt', t)
    p = play(d, t, t + 4000, rand)
    expect(momentsOf(p.shown).slice(0, 2)).toEqual(['settleOut', 'tilt'])
    expect(d.mode).toBe('work')
    for (const [ev, then] of [['note', 'note'], ['came', 'came'], ['hello', 'hello'], ['agents', 'kitIn1'], ['reminded', 'reminded']] as const) {
      const e = newDirector(0)
      let u = play(e, 0, 8000, rand).t
      expect(trigger(e, 'bye', u)).toBe(true)
      u = play(e, u, u + 6000, rand).t
      expect(e.mode).toBe('wrap')
      trigger(e, ev, u, ev === 'agents' ? ['a'] : [])
      const q = play(e, u, u + 8000, rand)
      const ms = momentsOf(q.shown)
      expect(ms[0]).toBe('settleOut')
      expect(ms).toContain(then)
      expect(e.mode).not.toBe('wrap')
    }
  })

  test('settleIn: with no turn running (a /clear) it plays now; a prompt after the session_end call means the session goes on (no settling); a turn that expires unheard ends in the plain blink', () => {
    const rand = seeded(239)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    expect(trigger(d, 'bye', t)).toBe(true)
    expect(momentsOf(play(d, t, t + 5000, rand).shown)).toContain('settleIn')
    expect(trigger(d, 'bye', t + 5000)).toBe(false)
    // marked, then a prompt: the session goes on
    const e = newDirector(0)
    let u = play(e, 0, 8000, rand).t
    trigger(e, 'prompt', u)
    trigger(e, 'turn', u)
    u = play(e, u, u + 15000, rand).t
    trigger(e, 'bye', u)
    trigger(e, 'prompt', u + 1000)
    trigger(e, 'turnEnd', u + 2000)
    let p = play(e, u + 2000, u + 8000, rand)
    expect(momentsOf(p.shown)).not.toContain('settleIn')
    // marked, then the turn's end never heard: it expires into the plain blink
    const f = newDirector(0)
    let v = play(f, 0, 8000, rand).t
    trigger(f, 'prompt', v)
    trigger(f, 'turn', v)
    v = play(f, v, v + 5000, rand).t
    trigger(f, 'bye', v)
    p = play(f, v, v + 11 * 60000, rand)
    expect(momentsOf(p.shown)).not.toContain('settleIn')
    expect(f.mode).not.toBe('wrap')
    void t
  })

  test('settled in, what still runs does not get him up: an agent\'s next sign of life and its end, then the turn reading its report (within 10 s of the end); an agent starting does', () => {
    const rand = seeded(241)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    // an agent ran and went quiet (its end heard), then the session's end with no turn running: settled in now
    trigger(d, 'agents', t, ['a'])
    t = play(d, t, t + 5000, rand).t
    trigger(d, 'agentEnd', t, ['a'])
    t = play(d, t, t + 5000, rand).t
    expect(trigger(d, 'bye', t)).toBe(true)
    t = (play(d, t, t + 6000, rand).shown.at(-1)?.at ?? t) + 1000
    expect(d.mode).toBe('wrap')
    // its next sign of life (a teammate's next turn) and its end, then the main loop's turn reading its report
    trigger(d, 'agentLife', t, ['a'])
    trigger(d, 'agentEnd', t + 50, ['a'])
    trigger(d, 'turn', t + 100)
    trigger(d, 'turnCall', t + 200)
    trigger(d, 'step', t + 300)
    trigger(d, 'turnEnd', t + 400)
    expect(d.mode).toBe('wrap')
    const p = play(d, t, t + 120000, rand)
    expect(p.shown.every(s => s.frame === 'tailWrap')).toBe(true)
    // an agent starting: up (settleOut), then its kit
    t += 120000
    trigger(d, 'agents', t, ['b'])
    expect(momentsOf(play(d, t, t + 8000, rand).shown).slice(0, 2)).toEqual(['settleOut', 'kitIn1'])
  })

  test('review of #895: session_end with a background agent still running: the turn\'s end sends the kit home and settles him in; the agent\'s end and the turn reading its report leave him wrapped', () => {
    const rand = seeded(243)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    trigger(d, 'agents', t + 100, ['bg'])
    t = play(d, t, t + 15000, rand).t
    expect(d.kits).toBe(1)
    trigger(d, 'note', t)
    trigger(d, 'bye', t)
    t = play(d, t, t + 5000, rand).t
    trigger(d, 'turnEnd', t)
    let p = play(d, t, t + 8000, rand)
    const ms = momentsOf(p.shown).filter(m => m !== 'bridge')
    expect(ms.indexOf('kitBack1')).toBeGreaterThanOrEqual(0)
    expect(ms.indexOf('kitBack1')).toBeLessThan(ms.indexOf('settleIn'))
    expect(d.mode).toBe('wrap')
    expect(d.kits).toBe(0)
    // the agent ends; the main loop's turn reads its report (a task notification): still wrapped
    t = p.t
    trigger(d, 'agentEnd', t, ['bg'])
    trigger(d, 'agents', t + 100, [])
    trigger(d, 'turn', t + 200)
    trigger(d, 'step', t + 300)
    trigger(d, 'turnEnd', t + 5000)
    p = play(d, t, t + 60000, rand)
    expect(p.shown.every(s => s.frame === 'tailWrap')).toBe(true)
    expect(d.mode).toBe('wrap')
  })

  test('review of #895: settled in, a turn not started by a prompt gets him up (a slash command or skill running the model after a /clear, a /loop or a peer\'s message), all but the one reading an agent\'s report', () => {
    const rand = seeded(253)
    const wrapped = () => {
      const d = newDirector(0)
      const t = play(d, 0, 8000, rand).t
      expect(trigger(d, 'bye', t)).toBe(true) // a /clear: no turn running, settled now
      return { d, t: (play(d, t, t + 6000, rand).shown.at(-1)?.at ?? t) + 1000 }
    }
    // a slash command that runs the model: `look`, then its turn
    let { d, t } = wrapped()
    expect(trigger(d, 'look', t)).toBe(false)
    expect(d.mode).toBe('wrap')
    expect(trigger(d, 'turn', t + 100)).toBe(true)
    expect(d.mode).toBe('work')
    let p = play(d, t + 100, t + 5000, rand)
    expect(momentsOf(p.shown)[0]).toBe('settleOut')
    expect(p.shown.map(s => s.frame)).toContain('perk')
    // a /loop's turn (no prompt, no agent): up
    ;({ d, t } = wrapped())
    trigger(d, 'turn', t)
    expect(momentsOf(play(d, t, t + 5000, rand).shown)[0]).toBe('settleOut')
    expect(d.mode).toBe('work')
    // an agent's end, its report read 3 s later: still wrapped; a turn 11 s after an end is another, and gets him up
    ;({ d, t } = wrapped())
    trigger(d, 'agentEnd', t, ['bg'])
    trigger(d, 'turn', t + 3000)
    trigger(d, 'turnEnd', t + 6000)
    p = play(d, t, t + 8000, rand)
    expect(p.shown.every(s => s.frame === 'tailWrap')).toBe(true)
    expect(d.mode).toBe('wrap')
    trigger(d, 'agentEnd', t + 10000, ['bg2'])
    trigger(d, 'turn', t + 21000)
    expect(d.mode).toBe('work')
  })

  test('review of #895: the session\'s end heard during a dream is kept: after the dream he settles in', () => {
    const rand = seeded(245)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    trigger(d, 'dream', t)
    t = play(d, t, t + 20000, rand).t
    expect(trigger(d, 'bye', t)).toBe(false)
    expect(d.bye).toBe(true)
    t = play(d, t, t + 20000, rand).t
    trigger(d, 'dreamEnd', t)
    const p = play(d, t, t + 10000, rand)
    expect(momentsOf(p.shown).slice(0, 2)).toEqual(['napOut', 'settleIn'])
    expect(d.mode).toBe('wrap')
  })

  test('review of #895: an agent starting while he is focused: a blink, then the kit hops out (never a cut from the focus face)', () => {
    const rand = seeded(247)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    const t0 = t
    while (t < t0 + 130000) {
      t = play(d, t, t + 20000, rand).t
      trigger(d, 'step', t)
    }
    expect(d.focused).toBe(true)
    // land on the focus face itself
    while (advance(d, t, rand).step.frame !== 'focus') t = advance(d, t, rand).next
    trigger(d, 'agents', t, ['a'])
    const p = play(d, t, t + 5000, rand)
    const k = p.shown.findIndex(s => s.moment === 'kitIn1')
    expect(k).toBeGreaterThan(0)
    expect(p.shown[k - 1]?.frame).toBe('blink')
  })

  test('review of #895: a weighed cut by a recall gives back its burst clock too: the settled heard right after plays', () => {
    const rand = seeded(249)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    t = play(d, t, t + 5000, rand).t
    expect(trigger(d, 'weighed', t)).toBe(true)
    play(d, t, t + 300, rand)
    trigger(d, 'came', t + 300)
    expect(d.mechLast).toBe(-Infinity)
    t = play(d, t + 300, t + 6000, rand).t
    expect(trigger(d, 'settled', t)).toBe(true)
  })

  test('focused, the kits hop out and home again: back to the focus face behind a blink, never cut from the alert face', () => {
    const rand = seeded(251)
    const d = newDirector(0)
    let t = play(d, 0, 8000, rand).t
    trigger(d, 'prompt', t)
    trigger(d, 'turn', t)
    const t0 = t
    while (t < t0 + 130000) {
      t = play(d, t, t + 20000, rand).t
      trigger(d, 'step', t)
    }
    expect(d.focused).toBe(true)
    trigger(d, 'agents', t, ['a'])
    t = play(d, t, t + 15000, rand).t
    trigger(d, 'agents', t, [])
    const p = play(d, t, t + 15000, rand)
    const i = p.shown.findIndex(s => s.frame === 'focus')
    expect(i).toBeGreaterThan(0)
    expect(p.shown[i - 1]?.frame).toBe('blink')
  })

  test('batch 3 art: every new moment\'s frames and effects in every tier, each step\'s PNG prebuilt; REAL/HELD and the work schedule know the names; the new colours have 256-colour entries', () => {
    const tiers = [FOX_FINAL.png, { ...FOX_FINAL.sextant, frames: SEXTANT_FRAMES }, FOX_FINAL.half] as unknown as { frames: Record<string, unknown>; fx: Record<string, unknown>; fxPlace: Record<string, unknown> }[]
    for (const m of ['weighed', 'settled', 'weighSettle', 'merged', 'becameCore', 'focusIn', 'focusTail', 'focusBlink', 'sniffAir', 'shakeOff', 'welcome', 'welcomeNap', 'settleIn', 'settleOut']) {
      const steps = momentSteps(m)
      expect(steps.length).toBeGreaterThan(0)
      for (const st of steps) {
        for (const tier of tiers) {
          expect(tier.frames[st.frame]).toBeDefined()
          for (const [name, place] of st.fx) {
            expect(tier.fx[name]).toBeDefined()
            expect(tier.fxPlace[place]).toBeDefined()
          }
        }
        expect(pngName(st)).toBe(`${stepKey(st)}.png`)
      }
    }
    for (const c of ['#7d6', '#fc3', '#bcb', '#aab', '#dde']) expect(TEXT_256[hex6(c)]).toBeDefined()
    expect(poseOf('tailWrap')).toBe('wrap')
    expect(poseOf('tailWrapBlink')).toBe('wrap')
  })

  // ── round 9 batch 4: the last idle and sleep moments ──

  const B4 = ['sniffGround', 'flutter', 'sneeze', 'pounce', 'earFlick', 'circleIn', 'lieYawn', 'napPaw', 'napEar', 'dreamPaw', 'dreamEar']
  /** A director put into a moment now (its steps queued and begun), in `mode`: the pure tests' way to stand him mid-moment. */
  const into = (d: ReturnType<typeof newDirector>, name: string, mode: ReturnType<typeof newDirector>['mode'], t: number) => {
    d.mode = mode
    d.queue = momentSteps(name)
    d.until = t
    return advance(d, t, () => 0.5)
  }
  /** Steps on, without new draws mattering, until `frame` is on screen; the time it is. */
  const until = (d: ReturnType<typeof newDirector>, t: number, done: (frame: string) => boolean): number => {
    let u = t
    for (let i = 0; i < 100 && !done(d.cur.frame); i++) {
      u = d.until
      advance(d, u, () => 0.5)
    }
    return u
  }

  test('batch 4 art: every new moment in every tier; its effects have no PNG of their own (no prebuilt pair: the frame\'s PNG, the effects laid over), with native rows for every frame they are laid on; the new colours have 256-colour entries of their own', () => {
    // (the picture tier's effects: fxNative, laid at run time; png.fx holds only the effects with a PNG of their own)
    const tiers = [{ ...FOX_FINAL.png, fx: FOX_FINAL.fxNative }, { ...FOX_FINAL.sextant, frames: SEXTANT_FRAMES }, FOX_FINAL.half] as unknown as { frames: Record<string, unknown>; fx: Record<string, unknown>; fxPlace: Record<string, unknown> }[]
    for (const m of B4) {
      const steps = momentSteps(m)
      expect(steps.length).toBeGreaterThan(0)
      for (const st of steps) {
        for (const tier of tiers) {
          expect(tier.frames[st.frame]).toBeDefined()
          for (const [name, place] of st.fx) {
            expect(tier.fx[name]).toBeDefined()
            expect(tier.fxPlace[place]).toBeDefined()
          }
        }
        if (laidFx(st)) {
          // no file holds the pair: the frame's own, and the picture laid at run time from the native rows
          expect(pngName(st)).toBe(`${st.frame}.png`)
          expect(pngPixels(st)).not.toBeNull()
        } else expect(pngName(st)).toBe(`${stepKey(st)}.png`)
      }
    }
    // the shipped pairs stay prebuilt (nap0+z, nap1+zSmall+z, nap0+dream0 inside the twitch passes)
    expect(laidFx({ frame: 'nap0', fx: [['z', 'z']] })).toBe(false)
    expect(laidFx({ frame: 'napPaw', fx: [['z', 'z'], ['twkP', 'twkP']] })).toBe(true)
    expect(laidFx({ frame: 'napPaw', fx: [] })).toBe(false)
    // the butterfly and the beetle: entries of their own, kept off the nose, the leaf and the check
    const fly = TEXT_256[hex6('#fa7')], bug = TEXT_256[hex6('#9c5')]
    expect(fly).toBeDefined()
    expect(bug).toBeDefined()
    const others = Object.entries(TEXT_256).filter(([k]) => k !== hex6('#fa7') && k !== hex6('#9c5')).map(([, v]) => v)
    expect(others).not.toContain(fly)
    expect(others).not.toContain(bug)
  })

  test('batch 4 poses: the twitch frames are asleep (an event on one gets him up behind napOut), lieYawn lying, the crouch, the hop, the sneeze and earL sitting', () => {
    expect(poseOf('napPaw')).toBe('asleep')
    expect(poseOf('napEar')).toBe('asleep')
    expect(poseOf('nap0')).toBe('asleep')
    expect(poseOf('lieYawn')).toBe('lie')
    for (const f of ['crouch', 'crouchT', 'hop', 'sneeze', 'earL']) expect(poseOf(f)).toBe('sit')
  })

  test('batch 4 weights: the final pass (sitting and lying REPLACED), the sleep passes and circleIn\'s odds', () => {
    expect(FOX_FINAL.schedule.weights).toEqual({ blink: 4, tailSmall: 3, glance: 2, ear: 1.4, earFlick: 1.4, tilt: 0.8, sniffGround: 0.6, flutter: 0.45, tail: 0.5, lick: 0.4, yawn: 0.3, scratch: 0.25, sneeze: 0.2, pounce: 0.15 })
    expect(FOX_FINAL.schedule.lieWeights).toEqual({ lieBlink: 4, lieEar: 2, lieGlance: 1.5, lieBreathe: 1.5, lieYawn: 0.3 })
    expect(SLEEP.napWeights).toEqual({ nap: 20, napPaw: 0.5, napEar: 0.35 })
    expect(SLEEP.dreamWeights).toEqual({ dream: 12, dreamPaw: 0.6, dreamEar: 0.4 })
    expect(SLEEP.circleP).toBe(0.35)
  })

  test('batch 4 sitting: sniffGround, flutter, sneeze, pounce and earFlick come up in the idle schedule (seeded, hours of sitting), the fillers most, the sneeze and the pounce rarest; the ear flicks on both sides', () => {
    const rand = seeded(41)
    const d = newDirector(0)
    const count: Record<string, number> = {}
    let t = 0
    // six hours sitting: someone looks in every 30 s (a slash command), so he never lies down
    while (t < 6 * 3600000) {
      const r = play(d, t, t + 30000, rand)
      for (const m of momentsOf(r.shown)) count[m] = (count[m] ?? 0) + 1
      t = r.t
      trigger(d, 'look', t)
    }
    for (const m of ['sniffGround', 'flutter', 'sneeze', 'pounce', 'earFlick', 'ear']) expect(count[m] ?? 0).toBeGreaterThan(0)
    expect(count['lieIn'] ?? 0).toBe(0)
    const n = (m: string) => count[m] ?? 0
    expect(n('earFlick')).toBeGreaterThan(n('sniffGround'))
    expect(n('sniffGround')).toBeGreaterThan(n('sneeze'))
    expect(n('flutter')).toBeGreaterThan(n('pounce'))
    expect(n('earFlick')).toBeGreaterThan(n('sneeze') + n('pounce'))
  })

  test('batch 4 lying and sleep: lieYawn among the lying moments; about one lie-down in three is circleIn, named lieIn, ending on lie0; the nap\'s and the dream\'s twitch passes are named nap and dream, their twitch steps drawn with the ticks', () => {
    const rand = seeded(17)
    const d = newDirector(0)
    // hours of nothing happening: sit, lie down, nap, wake after napMaxMs, again
    const r = play(d, 0, 8 * 3600000, rand)
    const lieDowns = r.shown.filter((s, i, a) => s.moment === 'lieIn' && a[i - 1]?.moment !== 'lieIn')
    const circles = r.shown.filter((s, i, a) => s.moment === 'lieIn' && s.frame === 'stretch' && a[i - 1]?.frame !== 'stretch')
    expect(lieDowns.length).toBeGreaterThan(30)
    expect(circles.length / lieDowns.length).toBeGreaterThan(0.2)
    expect(circles.length / lieDowns.length).toBeLessThan(0.5)
    // no moment is named circleIn: it is lieIn wherever names count
    expect(r.shown.some(s => s.moment === 'circleIn' || s.moment === 'napPaw' || s.moment === 'napEar')).toBe(false)
    expect(momentSteps('circleIn').at(-1)?.frame).toBe('lie0')
    expect(momentSteps('circleIn').every(s => s.moment === 'lieIn')).toBe(true)
    expect(r.shown.some(s => s.moment === 'lieYawn' && s.frame === 'lieYawn')).toBe(true)
    const twitch = r.shown.filter(s => s.frame === 'napPaw' || s.frame === 'napEar')
    expect(twitch.length).toBeGreaterThan(0)
    expect(twitch.every(s => s.moment === 'nap' && (s.key.endsWith('+twkP') || s.key.endsWith('+twkE')))).toBe(true)
    // a dream: its passes drawn by dreamWeights, the twitch ones named dream
    const dd = newDirector(0)
    trigger(dd, 'dream', 1000)
    const dr = play(dd, 1000, 1000 + 18 * 60000, rand)
    const dt = dr.shown.filter(s => s.frame === 'napPaw' || s.frame === 'napEar')
    expect(dt.length).toBeGreaterThan(0)
    expect(dt.every(s => s.moment === 'dream' && s.key.includes('+dream0+'))).toBe(true)
    expect(['dreamPaw', 'dreamEar'].every(m => momentSteps(m).every(st => st.moment === 'dream'))).toBe(true)
    expect(['napPaw', 'napEar'].every(m => momentSteps(m).every(st => st.moment === 'nap'))).toBe(true)
  })

  test('batch 4 at a turn boundary: a prompt during circleIn\'s sitting part gets the blink (not lieOut), then the tilt; in its lying part lieOut; a call during its stretch a blink, never a cut; a prompt on a nap twitch gets him up behind napOut; a dream twitch ends behind napOut', () => {
    let d = newDirector(0)
    let t = 60000
    into(d, 'circleIn', 'lie', t)
    t = until(d, t, f => f === 'lookR')
    expect(d.cur.moment).toBe('lieIn')
    expect(trigger(d, 'prompt', t)).toBe(true)
    let seq = play(d, t, t + 3000, () => 0.5).shown
    expect(seq[0]?.frame).toBe('blink')
    expect(momentsOf(seq).slice(0, 2)).toEqual(['bridge', 'tilt'])
    expect(d.mode).toBe('work')
    // its lying part: lieOut
    d = newDirector(0)
    into(d, 'circleIn', 'lie', t)
    t = until(d, t, f => f === 'lieBlink')
    trigger(d, 'prompt', t)
    seq = play(d, t, t + 3000, () => 0.5).shown
    expect(momentsOf(seq).slice(0, 2)).toEqual(['lieOut', 'tilt'])
    // a call (no prompt) during its stretch: the blink back to the sitting face, never a cut to it
    d = newDirector(0)
    into(d, 'circleIn', 'lie', t)
    t = until(d, t, f => f === 'stretch')
    expect(trigger(d, 'busy', t)).toBe(true)
    seq = play(d, t, t + 1000, () => 0.5).shown
    expect(seq[0]?.frame).toBe('blink')
    // a nap twitch on screen: napOut (the stretch), then the tilt
    d = newDirector(0)
    into(d, 'napPaw', 'nap', t)
    t = until(d, t, f => f === 'napPaw')
    expect(d.cur.moment).toBe('nap')
    trigger(d, 'prompt', t)
    seq = play(d, t, t + 3000, () => 0.5).shown
    expect(momentsOf(seq).slice(0, 2)).toEqual(['napOut', 'tilt'])
    // a dream twitch: the dream's end is napOut, as from any dream pass
    d = newDirector(0)
    trigger(d, 'dream', t)
    into(d, 'dreamEar', 'dream', t)
    t = until(d, t, f => f === 'napEar')
    expect(d.cur.moment).toBe('dream')
    expect(trigger(d, 'dreamEnd', t)).toBe(true)
    seq = play(d, t, t + 2000, () => 0.5).shown
    expect(seq[0]?.moment).toBe('napOut')
    // a mechanism moment heard during circleIn waits for it (it is lieIn, which HELD keeps), then plays
    d = newDirector(0)
    into(d, 'circleIn', 'lie', t)
    t = until(d, t, f => f === 'tail1')
    expect(trigger(d, 'linked', t)).toBe(false)
    expect(d.pending?.moment).toBe('linked')
    seq = play(d, t, t + 8000, () => 0.5).shown
    const ms = momentsOf(seq)
    expect(ms.indexOf('linked')).toBeGreaterThan(ms.indexOf('lieIn'))
  })

  test('batch 4 pounce: a prompt mid-hop lets it land (the dust, the crouch, sitting up), then the tilt; one only planned behind a hold is dropped; a mechanism moment waits for it', () => {
    let d = newDirector(0)
    let t = 10000
    into(d, 'pounce', 'idle', t)
    t = until(d, t, f => f === 'hop')
    expect(d.cur.moment).toBe('pounce')
    trigger(d, 'prompt', t)
    expect(d.mode).toBe('work')
    let seq = play(d, t, t + 5000, () => 0.5).shown
    // the hop on screen goes on, then the rest of the pounce, then the tilt: never the hop cut to tilt0
    expect(seq[0]?.frame).toBe('hop')
    const keys = seq.map(s => s.key)
    expect(keys.indexOf('crouch+dust0')).toBeGreaterThan(0)
    expect(keys.indexOf('crouch+dust0')).toBeLessThan(seq.findIndex(s => s.moment === 'tilt'))
    expect(momentsOf(seq).slice(0, 2)).toEqual(['pounce', 'tilt'])
    // planned behind a still hold, not begun: the prompt drops it, as it drops any idle moment
    d = newDirector(0)
    d.queue = [{ frame: 'idle', ms: 5000, fx: [], moment: 'rest' }, ...momentSteps('pounce')]
    d.until = t
    advance(d, t, () => 0.5)
    trigger(d, 'prompt', t + 100)
    seq = play(d, t + 100, t + 4000, () => 0.5).shown
    expect(seq.some(s => s.moment === 'pounce')).toBe(false)
    expect(momentsOf(seq)[0]).toBe('tilt')
    // a mechanism moment during it waits, then plays
    d = newDirector(0)
    into(d, 'pounce', 'idle', t)
    t = until(d, t, f => f === 'crouchT')
    expect(trigger(d, 'linked', t)).toBe(false)
    expect(d.pending?.moment).toBe('linked')
    seq = play(d, t, t + 8000, () => 0.5).shown
    const ms = momentsOf(seq)
    expect(ms[0]).toBe('pounce')
    expect(ms).toContain('linked')
  })

  test('batch 4 composer: an effect with no PNG is laid over the frame in every tier: the picture\'s pixels (the frame scaled, the butterfly at its place), the half-blocks, the sextants and the desktop\'s rects', () => {
    const fly = { frame: 'idle', fx: [['bfly0', 'bfly0']] as const }
    const plain = { frame: 'idle', fx: [] }
    const a = pngPixels(fly), b = pngPixels(plain)
    expect(a).not.toBeNull()
    expect(b).not.toBeNull()
    if (a === null || b === null) return
    expect([a.width, a.height]).toEqual([...PNG_SIZE])
    expect(a.rgba.length).toBe(PNG_SIZE[0] * PNG_SIZE[1] * 4)
    // the frame alone: its native rows, each art pixel PNG_SCALE square
    const rows = (FOX_NATIVE.frames as Record<string, readonly string[]>)['idle'] ?? []
    const y = rows.findIndex(r => /[^.]/.test(r)), x = rows[y]?.search(/[^.]/) ?? 0
    const at = (px: Uint8Array, X: number, Y: number) => [...px.subarray((Y * PNG_SIZE[0] + X) * 4, (Y * PNG_SIZE[0] + X) * 4 + 4)]
    expect(at(b.rgba, x * PNG_SCALE, y * PNG_SCALE)).toEqual(at(b.rgba, x * PNG_SCALE + PNG_SCALE - 1, y * PNG_SCALE + PNG_SCALE - 1))
    expect(at(b.rgba, x * PNG_SCALE, y * PNG_SCALE)[3]).toBe(255)
    expect(at(b.rgba, 0, 0)[3]).toBe(0)
    // the butterfly: its peach where the effect draws, the rest of the picture the frame's
    const place = FOX_FINAL.png.fxPlace as Record<string, readonly number[]>
    const sprite = (FOX_FINAL.fxNative as unknown as Record<string, readonly string[]>)['bfly0'] ?? []
    const [px0, py0] = place['bfly0'] ?? [0, 0]
    let peach = 0, diff = 0
    for (let Y = 0; Y < PNG_SIZE[1]; Y++) for (let X = 0; X < PNG_SIZE[0]; X++) {
      const p = at(a.rgba, X, Y), q = at(b.rgba, X, Y)
      if (p.join() !== q.join()) {
        diff++
        const sx = Math.floor(X / PNG_SCALE) - (px0 ?? 0), sy = Math.floor(Y / PNG_SCALE) - (py0 ?? 0)
        expect((sprite[sy] ?? '')[sx] ?? '.').not.toBe('.')
      }
      if (p.join() === [0xff, 0xaa, 0x77, 255].join()) peach++
    }
    expect(diff).toBeGreaterThan(0)
    expect(peach).toBeGreaterThan(0)
    // a frame with no native rows: no laid picture (the caller draws the frame's PNG)
    expect(pngPixels({ frame: 'scratch0', fx: [['bfly0', 'bfly0']] })).toBeNull()
    // the half-blocks and the sextants lay it too
    expect([...decodeCells(halfCells(fly))].some((v, i) => i % 3 !== 0 && v === 0xffaa77)).toBe(true)
    expect([...decodeCells(halfCells(plain))].some((v, i) => i % 3 !== 0 && v === 0xffaa77)).toBe(false)
    const peachText = textHex('#fa7')
    expect(fineCells(fly).flat().some(c => c.fg === peachText || c.bg === peachText)).toBe(true)
    expect(fineCells(plain).flat().some(c => c.fg === peachText || c.bg === peachText)).toBe(false)
    // the desktop: the frame's PNG, the butterfly as rects over it in the PNG's art pixels
    const svg = foxSvg(fly, 'iVBORw0KGgo')
    expect(svg.source).toContain('data:image/png;base64,iVBORw0KGgo')
    expect(svg.source).toContain('fill="#ffaa77"')
    expect(svg.source).toContain(`viewBox="0 0 ${String(FOX_FINAL.png.box[0])} ${String(FOX_FINAL.png.box[1])}"`)
    expect(foxSvg(plain, 'iVBORw0KGgo').source).not.toContain('<rect')
    // a prebuilt pair stays the PNG alone
    expect(foxSvg({ frame: 'nap0', fx: [['z', 'z']] }, 'iVBORw0KGgo').source).not.toContain('<rect')
    // every laid step of every batch 4 moment draws in the picture tier
    for (const m of B4) for (const st of momentSteps(m)) if (laidFx(st)) expect(pngPixels(st)?.rgba.length).toBe(PNG_SIZE[0] * PNG_SIZE[1] * 4)
  })

})

describe('the desktop layout', () => {
  test('headRight: the count and the day on the title row, shortened to the room beside the title', () => {
    applyTheme('tron', 'terminal')
    // the terminal: the room is the width less the title's 16 cells and a space
    expect(headRight(22, '1511 memories', 40)).toBe('1511 memories \u00b7 day 22')
    expect(headRight(22, '1511 memories', 30)).toBe('1511 \u00b7 day 22')
    expect(headRight(22, '1511 memories', 24)).toBe('day 22')
    expect(headRight(null, '1511 memories', 40)).toBe('1511 memories')
    // the desktop's font fits a fifth more: the long form at a width where the terminal gives the short one
    applyTheme('tron', 'desktop')
    expect(headRight(22, '1511 memories', 37)).toBe('1511 memories \u00b7 day 22')
    applyTheme('tron', 'terminal')
    expect(headRight(22, '1511 memories', 37)).toBe('1511 \u00b7 day 22')
  })

  test('the desktop chart row: a name column, a bar as a share of its column, a spacer, the count', () => {
    const state = (prose: boolean): BodyState => ({ ...BASE, prose, w: 40, cellsW: 34 })
    const rows = layoutBody(state(true)).lines.filter(l => l.key?.startsWith('mech:'))
    expect(rows.length).toBeGreaterThan(0)
    for (const l of rows) {
      const [name, bar, grow, count] = l.segs
      expect(name?.cw).toBe(16)
      expect(name?.t).not.toMatch(/\s$/)
      expect(bar?.of).toBe(34 - 16 - 4)
      expect(bar?.fill).toBeLessThanOrEqual(bar?.of ?? 0)
      expect(grow?.grow).toBe(true)
      expect(count?.t).toMatch(/^\d+$/)
    }
    // the terminal pads with spaces instead and carries none of it
    const term = layoutBody(state(false)).lines.filter(l => l.key?.startsWith('mech:'))
    for (const l of term) expect(l.segs.some(sg => sg.cw !== undefined || sg.fill !== undefined || sg.grow === true)).toBe(false)
  })
})

describe('the glance: the wake\'s first line that has something', () => {
  const LEFT = 'Where I left off in this directory (written 10-14 19:37 by session 7c992a20 on Opus 5.5): Shipping the onboarding fixes; next is the site deploy.\n(The whole of it is sch_226878f5b865 — expand it with the counterparts recall tool.)'
  const COMING = 'Coming up:\n- 2026-10-11 (due 2026-10-15) · Second check of the lists trial. (earlier: [mem_9d3ce7633f97])\n- 2026-10-20 · Other'
  const YESTERDAY = 'Yesterday, Oct 14: epi_8c87c42ae316; epi_a042be2d13d7; and 2 more.'
  test('Last here first, then where it was left off, then Coming up, then Yesterday; ids and pointers left out', () => {
    expect(parseGlance(`Last here: I, Oct 14 evening, "Fox polish". We tried half-blocks.\n${LEFT}`)).toEqual({ head: 'Last here', text: 'I, Oct 14 evening, "Fox polish". We tried half-blocks.' })
    expect(parseGlance(`${LEFT}\n${COMING}`)).toEqual({ head: 'Last here', text: 'Shipping the onboarding fixes; next is the site deploy.' })
    expect(parseGlance(`${COMING}\n${YESTERDAY}`)).toEqual({ head: 'Coming up', text: '2026-10-15 · Second check of the lists trial.' })
    expect(parseGlance('Yesterday, Oct 14: the fox shipped; the directory submitted.')).toEqual({ head: 'Yesterday, Oct 14', text: 'the fox shipped; the directory submitted.' })
    // At a session start since 2026-10-16 the line carries no date (the `Now:` line does).
    expect(parseGlance('Yesterday: the fox shipped; the directory submitted.')).toEqual({ head: 'Yesterday', text: 'the fox shipped; the directory submitted.' })
  })
  test('"Where this folder stands": the handoff\'s lead, else the chapter it names, and before Coming up', () => {
    const left = (s: string) => parseGlance(`${s}\n\n${COMING}`)
    const glance = (text: string) => ({ head: 'Last here', text })
    // A lead of several lines, with a chapter from the same session on the header or none.
    expect(left('Where this folder stands: a handoff from session 59f2 on Opus 5.5, written 10-28 17:02 (2 days old) (sch_50082aa0475a):\n  The kiln is at cone six.\n  Next: read the log.')).toEqual(glance('The kiln is at cone six.'))
    expect(left('Where this folder stands: session 07 on Opus 5.5, Oct 29 10:11–14:46 — "The kiln day" (epi_260e5bbd15ba). Its handoff, written 10-29 14:46 (sch_50082aa0475a):\n  The kiln is at cone six.\n  Next: read the log.')).toEqual(glance('The kiln is at cone six.'))
    // A lead of one line stays on the header's.
    expect(left('Where this folder stands: a handoff from session 59f2, written 10-31 01:14 (sch_e17db23c586f): The tarball is packed: not published.\n(Expand it by its id with recall; retire it once done.)')).toEqual(glance('The tarball is packed: not published.'))
    // No handoff: the chapter, with its first sentence when it has one, without what follows it.
    expect(left('Where this folder stands: session 07, Oct 29 09:00–10:00 — "The kiln day" (epi_260e5bbd15ba). We fired the second batch.')).toEqual(glance('"The kiln day". We fired the second batch.'))
    expect(left('Where this folder stands: session 07, Oct 29 09:00–10:00 — "The kiln day" (epi_260e5bbd15ba). Last said 14:40: "hello" — recall "last exchange".')).toEqual(glance('"The kiln day"'))
    // A session with no chapter: the memory it wrote, or the last exchange's words.
    expect(left('Where this folder stands: session 07, Oct 29 09:00–10:00, no chapter — "Glaze notes" (mem_0123456789ab).')).toEqual(glance('"Glaze notes"'))
    expect(left('Where this folder stands: session 07, last said 10-29 14:40: "the kiln is cold" — recall "last exchange".')).toEqual(glance('the kiln is cold'))
    // Nothing for a person: on to Coming up, never the header's who and when.
    expect(left('Where this folder stands: session 07, Oct 29 09:00–10:00, no chapter, not written up yet.')?.head).toBe('Coming up')
    // A line under the block is not the block's.
    expect(parseGlance('Where this folder stands: session 07, Oct 29, no chapter, not written up yet.\n\n  indented, elsewhere')).toBeNull()
  })
  test('short dates (2026-10-16): a Coming up item written `Oct 11 (due Oct 15)` comes out as the one date too', () => {
    const c = (prefix: string) => parseGlance(`Coming up:\n- ${prefix}Vote`)?.text
    expect(c('Oct 11 (due Oct 15) · ')).toBe('Oct 15 · Vote')
    expect(c('due Oct 15 · ')).toBe('Oct 15 · Vote')
    expect(c('was due yesterday, Oct 14 · ')).toBe('Oct 14 · Vote')
    expect(c('Oct 1 (was due yesterday, Oct 14) · ')).toBe('Oct 14 · Vote')
    expect(c('by Sep 3 · ')).toBe('Sep 3 · Vote')
    expect(c('Oct 1 (of Sep 30) · ')).toBe('Oct 1 · Vote')
    const now = new Date('2026-10-15T09:00:00').getTime()
    expect(leadDate('Oct 15 · Vote', now)).toBe('Today · Vote')
    expect(leadDate('Oct 16 · Vote', now)).toBe('Tomorrow · Vote')
    expect(leadDate('Oct 20 · Vote', now)).toBe('Oct 20 · Vote')
  })
  test('every date form core writes before a Coming up item comes out as the one date it is about', () => {
    const c = (prefix: string) => parseGlance(`Coming up:\n- ${prefix}Vote`)?.text
    expect(c('due 2026-10-15 · ')).toBe('2026-10-15 · Vote')
    expect(c('was due 2026-10-14 · ')).toBe('2026-10-14 · Vote')
    expect(c('due 2026-10-15, every Oct 15 · ')).toBe('2026-10-15 · Vote')
    expect(c('2026-05-14 (due 2027-05-14, every May 14) · ')).toBe('2027-05-14 · Vote')
    expect(c('by 2026-10-01 (was due 2026-10-14) · ')).toBe('2026-10-14 · Vote')
    expect(c('2026-10-01 (of 2026-09-30) · ')).toBe('2026-10-01 · Vote')
    expect(c('by 2026-10-20 · ')).toBe('2026-10-20 · Vote')
  })
  test('Yesterday with some titles and some ids: the ids go, and their separators with them', () => {
    expect(parseGlance('Yesterday, Oct 14: "Fox polish" (epi_8c87c42ae316); epi_a042be2d13d7; epi_10ae407be15a; and 3 more.')?.text).toBe('"Fox polish"; and 3 more.')
  })
  test('a Coming up date reads as words', () => {
    const now = new Date('2026-10-15T09:00:00').getTime()
    expect(leadDate('2026-10-15 · Vote', now)).toBe('Today · Vote')
    expect(leadDate('2026-10-16 · Vote', now)).toBe('Tomorrow · Vote')
    expect(leadDate('2026-10-20 · Vote', now)).toBe('Oct 20 · Vote')
    expect(leadDate('no date here', now)).toBe('no date here')
  })
  test('a line of ids only, or nothing at all, is no glance', () => {
    expect(parseGlance(YESTERDAY)).toBeNull()
    expect(parseGlance('Who I am:\nnothing here')).toBeNull()
  })
})
