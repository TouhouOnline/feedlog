import assert from 'node:assert/strict'
import { createHmac, randomBytes } from 'node:crypto'
import { test } from 'node:test'
import { SignJWT } from 'jose'
import { Pool } from 'pg'
import { uuidv7 } from 'uuidv7'

test('Main-site replies are scoped, individually read, and can be answered in-place', {
  skip: process.env.MCP_TEST_TOUHOU_REPLIES !== '1',
}, async () => {
  const origin = new URL(process.env.MCP_TEST_URL!).origin
  const database = new URL(process.env.MCP_TEST_DATABASE_URL!)
  assert.ok(['localhost', '127.0.0.1'].includes(new URL(origin).hostname))
  assert.ok(['localhost', '127.0.0.1'].includes(database.hostname))
  assert.match(database.pathname, /mcp/)
  const pool = new Pool({ connectionString: database.href })
  const org = 'default-org'
  const audience = 'touhou-main-feedback-v1'
  const secret = randomBytes(32).toString('hex')
  const key = new TextEncoder().encode(createHmac('sha256', secret).update(audience).digest('hex'))
  const [owner, responder, stranger, firstPost, secondPost, first, second, ownComment, targeted, requestId, secretId] =
    Array.from({ length: 11 }, () => uuidv7()) as [string, string, string, string, string, string, string, string, string, string, string]
  const email = (id: string) => id + '@example.invalid'
  const route = '/api/touhou/replies'
  async function call(id: string, query = '', body?: unknown, options?: { signedPath?: string; signedWithSsoKey?: boolean }) {
    const method = body === undefined ? 'GET' : 'POST'
    const token = await new SignJWT({ method, path: options?.signedPath ?? route + query })
      .setAudience(audience).setSubject(email(id)).setIssuedAt().setExpirationTime('30s')
      .setProtectedHeader({ alg: 'HS256' }).sign(options?.signedWithSsoKey ? new TextEncoder().encode(secret) : key)
    return fetch(origin + route + query, { method, signal: AbortSignal.timeout(6000),
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      ...(body !== undefined && { body: JSON.stringify(body) }) })
  }
  async function ok(response: Response) {
    const body = await response.json()
    assert.equal(response.status, 200, JSON.stringify(body))
    return body
  }
  try {
    await pool.query('INSERT INTO organization(id, name, slug) VALUES($1,$1,$1) ON CONFLICT DO NOTHING', [org])
    await pool.query('INSERT INTO organization_sso(id,org_id,secret) VALUES($1,$2,$3)', [secretId, org, secret])
    for (const id of [owner, responder, stranger]) {
      await pool.query('INSERT INTO "user"(id,name,email,email_verified) VALUES($1,$1,$2,true)', [id, email(id)])
    }
    for (const [id, author] of [[firstPost, owner], [secondPost, responder]]) {
      await pool.query('INSERT INTO post(id,org_id,author_id,slug,title,content) VALUES($1::uuid,$2,$3,$1::uuid::text,$1::uuid::text,$1::uuid::text)', [id, org, author])
    }
    for (const [id, post, author, parent] of [
      [first, firstPost, responder, null], [second, firstPost, responder, null],
      [ownComment, secondPost, owner, null], [targeted, secondPost, responder, ownComment],
    ]) {
      await pool.query('INSERT INTO comment(id,post_id,author_id,parent_id,content) VALUES($1::uuid,$2,$3,$4,$1::uuid::text)', [id, post, author, parent])
    }
    const list = await ok(await call(owner))
    assert.deepEqual(list.items.map((item: { id: string }) => item.id).sort(), [first, second, targeted].sort())
    assert.equal(list.items.find((item: { id: string }) => item.id === targeted).parentContent, ownComment)
    const summary = async () => (await ok(await call(owner, '?summary=1'))).unread
    assert.equal(await summary(), 3)
    assert.equal((await call(owner, '?summary=1', undefined, { signedWithSsoKey: true })).status, 401)
    assert.equal((await call(owner, '?summary=1', undefined, { signedPath: route })).status, 401)
    assert.equal((await call(stranger, '?post=' + firstPost, { read: first })).status, 404)
    assert.equal((await call(owner, '?post=' + secondPost)).status, 404)
    const thread = await ok(await call(owner, '?post=' + secondPost + '&reply=' + targeted))
    assert.equal(thread.selected.id, targeted)
    await ok(await call(owner, '?post=' + firstPost, { read: first }))
    assert.equal(await summary(), 2)
    await ok(await call(owner, '?post=' + firstPost, { read: first }))
    assert.equal(await summary(), 2)
    const body = { content: 'This reply was sent from the main site.', requestId, replyTo: targeted }
    assert.equal((await call(stranger, '?post=' + secondPost, body)).status, 404)
    await ok(await call(owner, '?post=' + secondPost, body))
    await ok(await call(owner, '?post=' + secondPost, body))
    const written = await pool.query('SELECT author_id, parent_id, reply_to_id FROM comment WHERE id=$1', [requestId])
    assert.deepEqual(written.rows, [{ author_id: owner, parent_id: ownComment, reply_to_id: targeted }])
    assert.equal((await ok(await call(responder))).items.some((item: { id: string }) => item.id === requestId), true)
  } finally {
    await pool.query('DELETE FROM comment WHERE post_id=ANY($1::uuid[])', [[firstPost, secondPost]])
    await pool.query('DELETE FROM post WHERE id=ANY($1::uuid[])', [[firstPost, secondPost]])
    await pool.query('DELETE FROM organization_sso WHERE id=$1', [secretId])
    await pool.query('DELETE FROM "user" WHERE id=ANY($1::text[])', [[owner, responder, stranger]])
    await pool.end()
  }
})
