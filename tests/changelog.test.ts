import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { mock, test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { pg_trgm } from '@electric-sql/pglite/contrib/pg_trgm'
import { vector } from '@electric-sql/pglite/vector'
import { drizzle } from 'drizzle-orm/pglite'
import { user } from '../server/db/schemas'
import type { ContentContext } from '../server/services/content-context'
import { createChangelogSchema, updateChangelogSchema } from '../shared/schemas/changelog'
import { CHANGELOG_DRAFT_CONTENT, changelogContent } from '../shared/utils/changelog-writing'

mock.module('../server/db/index.ts', { namedExports: { db: {} } })
mock.module('../server/utils/slug.ts', { namedExports: { generateChangelogSlug: async () => randomUUID() } })
const { createChangelog, updateChangelog, publishChangelog, changelogRecord } = await import('../server/services/changelogs')
const { getPublicChangelog, listPublicChangelogs } = await import('../server/services/changelog-queries')

test('untitled drafts start with removable writing instructions and preserve reviewed source', () => {
  assert.equal(createChangelogSchema.parse({}).content, CHANGELOG_DRAFT_CONTENT)
  const original = '  ## 游戏\n\n1. 东方梦时空 / th03\n    1. 减弱白闪\n\n## 界面\n\n1. 调整入口\n'
  assert.equal(createChangelogSchema.parse({ content: original }).content, original)
  assert.equal(updateChangelogSchema.parse({ content: original }).content, original)
  assert.deepEqual(updateChangelogSchema.parse({ contentEn: 'English' }), { contentEn: 'English' })
  assert.equal(createChangelogSchema.safeParse({ content: ' \n ' }).success, false)
  assert.equal(changelogContent({ content: original, contentEn: 'English' }, 'zh-CN'), original)
  assert.equal(changelogContent({ content: original, contentEn: 'English' }, 'ja'), 'English')
  assert.equal(changelogContent({ content: original, contentEn: null }, 'en'), original)
})

test('Web and MCP services publish bilingual snapshots with real authors and an unchanged Chinese body', async t => {
  const pg = new PGlite({ extensions: { vector, pg_trgm } })
  t.after(() => pg.close())
  const migrations = new URL('../server/db/migrations/', import.meta.url)
  for (const name of (await readdir(migrations)).filter(name => name.endsWith('.sql')).sort()) {
    await pg.exec(await readFile(new URL(name, migrations), 'utf8'))
  }
  const db = drizzle(pg)
  await db.insert(user).values({ id: 'writer', name: 'Author', email: 'writer@example.test', touhouUsername: 'writer', image: 'https://example.test/avatar.png' })
  const context = { db: db as unknown as ContentContext['db'], orgId: 'default-org', userId: 'writer', role: 'manager', origin: 'http://localhost', event: {} as ContentContext['event'], afterCommit: [] }
  const original = '  ## 游戏\n\n1. 东方灵异传 / th01\n    1. 恢复过场\n\n## 界面\n\n1. 调整入口\n'
  const draft = await createChangelog(context, createChangelogSchema.parse({ content: original }))
  await assert.rejects(publishChangelog(context, draft.id), /English content is required/)
  assert.equal((await changelogRecord(context, draft.id)).publishedAt, null)
  for (const english of ['', ' \n ']) {
    await updateChangelog(context, draft.id, { contentEn: english })
    await assert.rejects(publishChangelog(context, draft.id), /English content is required/)
  }
  await updateChangelog(context, draft.id, { contentEn: '## Games\n\n1. Restored cutscenes\n\n## Interface\n\n1. Updated navigation' })
  assert.equal((await changelogRecord(context, draft.id)).content, original)
  await publishChangelog(context, draft.id)
  const published = await getPublicChangelog(context, draft.slug)
  assert.equal(published.content, original)
  assert.equal(published.contentEn?.startsWith('## Games'), true)
  assert.deepEqual(published.author, { id: 'writer', name: 'Author', username: 'writer', image: 'https://example.test/avatar.png' })
  assert.equal((await listPublicChangelogs(context, { pageSize: 10 })).data[0]?.author.username, 'writer')
  await updateChangelog(context, draft.id, { contentEn: 'Pending translation' })
  assert.equal((await getPublicChangelog(context, draft.slug)).contentEn, published.contentEn)
  await updateChangelog(context, draft.id, { contentEn: '' })
  await assert.rejects(publishChangelog(context, draft.id), /English content is required/)
  assert.equal((await getPublicChangelog(context, draft.slug)).contentEn, published.contentEn)
})
