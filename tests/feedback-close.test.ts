import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { mock, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { vector } from '@electric-sql/pglite/vector'
import { drizzle } from 'drizzle-orm/pglite'
import { board, comment, post, postCrashReport, vote } from '../server/db/schemas'
import type { ContentContext } from '../server/services/content-context'
import { createPostSchema, updateOwnPostSchema } from '../shared/schemas/post'
import { statusFilterToStatuses } from '../shared/types/post'
import { crashReportMaxBytes } from '../shared/utils/crash-report'

// The service gets its database from the transaction context in this test.
mock.module('../server/db/index.ts', { namedExports: { db: {} } })
const { feedbackRecord, updateFeedback } = await import('../server/services/feedback')
const { getFeedbackCrashReport, getFeedbackDetail, getRoadmap, listPublicFeedback } = await import('../server/services/feedback-web-queries')

const crashReport = JSON.stringify({
  schema: 'eagler-touhou/crash-report/1', id: 'sample-1', game: 'th075', createdAt: '2026-01-01T00:00:00.000Z',
  errors: [{ source: 'runtime-fatal', error: { message: 'Example crash' } }],
})

test('feedback creation accepts an optional bounded game error report', () => {
  const post = { title: 'TH075', content: 'Steps to reproduce' }
  assert.equal(createPostSchema.safeParse(post).success, true)
  assert.equal(createPostSchema.parse({ ...post, crashReport }).crashReport, crashReport)
  assert.equal(createPostSchema.safeParse({ ...post, crashReport: '{}' }).success, false)
  const oversized = JSON.stringify({ ...JSON.parse(crashReport), logs: ['字'.repeat(crashReportMaxBytes / 2)] })
  assert.equal(createPostSchema.safeParse({ ...post, crashReport: oversized }).success, false)
})

test('public edits accept changing boards and closing but not other status changes', () => {
  const boardId = randomUUID()
  assert.deepEqual(updateOwnPostSchema.parse({ boardId }), { boardId })
  assert.deepEqual(updateOwnPostSchema.parse({ status: 'closed', boardId: null }), { status: 'closed', boardId: null })
  assert.equal(updateOwnPostSchema.safeParse({ boardId: 'invalid' }).success, false)
  for (const status of ['open', 'planned', 'in_progress', 'done', 'works_as_intended']) {
    assert.equal(updateOwnPostSchema.safeParse({ status }).success, false)
  }
})

test('moving and closing feedback are scoped to its author or a moderator and preserve the thread', async (t) => {
  const pg = new PGlite({ extensions: { vector, pg_trgm } })
  t.after(() => pg.close())
  const migrations = new URL('../server/db/migrations/', import.meta.url)
  for (const name of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
    await pg.exec(await readFile(new URL(name, migrations), 'utf8'))
  }

  const db = drizzle(pg)
  const orgId = 'default-org'
  const [oldBoard, newBoard, foreignBoard] = await db.insert(board).values([
    { orgId, name: 'Questions' },
    { orgId, name: 'Bug Reports' },
    { orgId: 'other-org', name: 'Other organization' },
  ]).returning()
  assert.ok(oldBoard && newBoard && foreignBoard)
  const [report, completed, merged] = await db.insert(post).values([
    { orgId, authorId: 'author', slug: 'close-test', title: 'Close test', content: 'Original report', status: 'planned', boardId: oldBoard.id, voteCount: 1, commentCount: 1 },
    { orgId, authorId: 'author', slug: 'completed-test', title: 'Completed test', content: 'Completed report', status: 'done' },
    { orgId, authorId: 'author', slug: 'merged-test', title: 'Merged test', content: 'Merged report' },
  ]).returning()
  assert.ok(report && completed && merged)
  await pg.query('UPDATE post SET merged_to = $1 WHERE id = $2', [report.id, merged.id])
  await db.insert(comment).values({ postId: report.id, authorId: 'reader', content: 'Still here' })
  await db.insert(vote).values({ postId: report.id, userId: 'reader' })

  // The production postgres-js driver returns rows directly from execute().
  const readerDb = new Proxy(db, {
    get(target, key) {
      if (key === 'execute') return async (sql: Parameters<typeof db.execute>[0]) => (await target.execute(sql)).rows
      return Reflect.get(target, key, target)
    },
  })
  const reader = { db: readerDb as unknown as ContentContext['db'], orgId }
  await db.insert(postCrashReport).values({ postId: report.id, content: crashReport })
  assert.equal((await getFeedbackDetail(reader, report.slug, 'author', null)).hasCrashReport, true)
  assert.equal((await getFeedbackDetail(reader, report.slug, 'manager', 'manager')).hasCrashReport, true)
  assert.equal((await getFeedbackDetail(reader, report.slug, 'visitor', null)).hasCrashReport, undefined)
  assert.equal((await getFeedbackCrashReport(reader, report.slug, 'author', null))?.text, crashReport)
  assert.equal((await getFeedbackCrashReport(reader, report.slug, 'manager', 'manager'))?.text, crashReport)
  assert.equal(await getFeedbackCrashReport(reader, report.slug, 'visitor', 'contributor'), null)
  assert.equal(await getFeedbackCrashReport({ ...reader, orgId: 'other-org' }, report.slug, 'manager', 'manager'), null)
  function patch(id: string, input: Parameters<typeof updateFeedback>[2], userId = 'author', role: string | null = null, activeOrg = orgId) {
    return db.transaction(tx => updateFeedback({
      ...reader, db: tx as unknown as ContentContext['db'], orgId: activeOrg, userId, role,
      origin: 'http://localhost', event: {} as ContentContext['event'], afterCommit: [],
    }, id, input))
  }

  await assert.rejects(patch(report.id, { status: 'closed' }, 'reader', 'contributor'), { statusCode: 403 })
  await assert.rejects(patch(report.id, { status: 'closed' }, 'moderator', 'manager', 'other-org'), { statusCode: 404 })
  await assert.rejects(patch(report.id, { status: 'done' }), { statusCode: 403 })
  await assert.rejects(patch(report.id, { boardId: newBoard.id, status: 'done' }), { statusCode: 403 })
  await assert.rejects(patch(report.id, { boardId: newBoard.id }, 'reader', 'contributor'), { statusCode: 403 })
  await assert.rejects(patch(report.id, { boardId: foreignBoard.id }), { statusCode: 404 })
  await assert.rejects(patch(report.id, { boardId: randomUUID() }), { statusCode: 404 })
  await assert.rejects(patch(merged.id, { boardId: newBoard.id }), { statusCode: 403 })
  await assert.rejects(patch(completed.id, { status: 'closed' }), { statusCode: 403 })
  await assert.rejects(patch(merged.id, { status: 'closed' }), { statusCode: 400 })
  assert.equal((await feedbackRecord(reader, report.id)).boardId, oldBoard.id)
  const moved = await patch(report.id, updateOwnPostSchema.parse({ boardId: newBoard.id }))
  assert.equal(moved.boardId, newBoard.id)
  assert.equal(moved.status, 'planned')
  assert.equal((await getFeedbackDetail(reader, report.slug, undefined, null)).boardId, newBoard.id)
  const byBoard = { sort: 'createdAt', order: 'desc', pageSize: 20 }
  assert.ok((await listPublicFeedback(reader, { ...byBoard, boardId: oldBoard.id })).data.every(item => item.id !== report.id))
  assert.deepEqual((await listPublicFeedback(reader, { ...byBoard, boardId: newBoard.id })).data.map(item => item.id), [report.id])
  assert.equal((await patch(report.id, { boardId: null })).boardId, null)
  assert.equal((await getFeedbackDetail(reader, report.slug, undefined, null)).hasOtherMergedAuthors, false)
  const beforeClose = await getRoadmap(reader)
  assert.equal(beforeClose.closed.total, 0)
  assert.deepEqual(beforeClose.planned.data.map(item => item.id), [report.id])

  const closed = await patch(report.id, updateOwnPostSchema.parse({ status: 'closed' }))
  assert.equal(closed.status, 'closed')
  assert.equal(closed.slug, report.slug)
  assert.equal(closed.content, report.content)
  assert.equal(closed.voteCount, 1)
  assert.equal(closed.commentCount, 1)
  assert.equal((await getFeedbackDetail(reader, report.slug, undefined, null)).status, 'closed')
  assert.equal((await db.select().from(comment)).find(c => c.postId === report.id)?.content, 'Still here')
  assert.equal((await db.select().from(vote)).find(v => v.postId === report.id)?.userId, 'reader')

  const listing = { sort: 'recent', order: 'desc', pageSize: 20 }
  const active = await listPublicFeedback(reader, { ...listing, status: statusFilterToStatuses('active')! })
  assert.ok(active.data.every(item => item.id !== report.id && item.id !== completed.id))
  const closedOnly = await listPublicFeedback(reader, { ...listing, status: statusFilterToStatuses('closed')! })
  assert.deepEqual(closedOnly.data.map(item => item.id), [report.id])

  const roadmap = await getRoadmap(reader)
  assert.deepEqual(roadmap.closed.data.map(item => item.id), [report.id])
  assert.equal(roadmap.closed.total, 1)
  assert.equal(roadmap.planned.total, 0)
  assert.deepEqual(roadmap.done.data.map(item => item.id), [completed.id])

  await assert.rejects(patch(report.id, { status: 'open' }), { statusCode: 403 })
  assert.equal((await patch(report.id, { status: 'open' }, 'moderator', 'manager')).status, 'open')
  assert.equal((await getRoadmap(reader)).closed.total, 0)

  // The immediate child belongs to the same author; another author is deeper in the merge tree.
  await db.insert(post).values({
    orgId, authorId: 'reader', slug: 'nested-merged-test', title: 'Nested feedback', content: 'Another author', mergedTo: merged.id,
  })
  assert.equal((await getFeedbackDetail(reader, report.slug, undefined, null)).hasOtherMergedAuthors, true)
  await assert.rejects(patch(report.id, { status: 'closed' }), { statusCode: 403 })
  await assert.rejects(patch(report.id, { boardId: newBoard.id }), { statusCode: 403 })
  assert.equal((await feedbackRecord(reader, report.id)).status, 'open')
  assert.equal((await patch(report.id, { boardId: newBoard.id }, 'moderator', 'manager')).boardId, newBoard.id)
  assert.equal((await patch(report.id, { status: 'closed' }, 'moderator', 'manager')).status, 'closed')

  await assert.rejects(patch(report.id, { status: 'works_as_intended' }), { statusCode: 403 })
  await assert.rejects(patch(merged.id, { status: 'works_as_intended' }, 'moderator', 'manager'), { statusCode: 400 })
  await patch(report.id, { status: 'works_as_intended' }, 'moderator', 'manager')
  assert.equal((await getFeedbackDetail(reader, report.slug, undefined, null)).status, 'works_as_intended')
  await assert.rejects(patch(report.id, { status: 'closed' }), { statusCode: 403 })
  await assert.rejects(patch(completed.id, { boardId: newBoard.id, status: 'works_as_intended' }), { statusCode: 403 })
  const movedCompleted = await patch(completed.id, { boardId: newBoard.id })
  assert.equal(movedCompleted.boardId, newBoard.id)
  assert.equal(movedCompleted.status, 'done')
  const intended = await listPublicFeedback(reader, { ...listing, status: statusFilterToStatuses('works_as_intended')! })
  assert.deepEqual(intended.data.map(item => item.id), [report.id])
  assert.equal((await getRoadmap(reader)).closed.total, 0)
})
