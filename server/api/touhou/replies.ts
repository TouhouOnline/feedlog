import { createHmac } from 'node:crypto'
import { and, eq } from 'drizzle-orm'
import { jwtVerify } from 'jose'
import { z } from 'zod'
import { feedbackReplyRead, organizationSso, user } from '#layers/feedlog/server/db/schemas'
import { createComment, feedbackCommentSchema, listComments } from '#layers/feedlog/server/services/comments'
import { contentTransaction, type ContentReader } from '#layers/feedlog/server/services/content-context'
import { feedbackRecord } from '#layers/feedlog/server/services/feedback'
import { lockFeedback } from '#layers/feedlog/server/services/feedback-lock'
import { countFeedbackReplies, getFeedbackReply, listFeedbackReplies } from '#layers/feedlog/server/services/feedback-replies'
import { assertMemberNotSuspended } from '#layers/feedlog/server/utils/member-suspension'
import { touhouSsoOrg } from '#layers/feedlog/server/utils/sso'

const audience = 'touhou-main-feedback-v1'
const querySchema = z.object({
  post: z.uuid().optional(),
  reply: z.uuid().optional(),
  cursor: z.string().max(1024).optional(),
  summary: z.literal('1').optional(),
})
const actionSchema = z.union([
  z.strictObject({ read: z.uuid() }),
  z.strictObject({ content: feedbackCommentSchema.shape.content, requestId: z.uuid(), replyTo: z.uuid().optional() }),
])

async function ownedPost(context: ContentReader, postId: string, userId: string) {
  const record = await feedbackRecord(context, postId)
  if (record.authorId !== userId) throw createError({ statusCode: 404, message: 'Feedback not found' })
  return record
}

export default defineEventHandler(async (event) => {
  setResponseHeader(event, 'Cache-Control', 'no-store')
  const orgId = touhouSsoOrg()
  if (!orgId || orgId !== event.context.orgId) throw createError({ statusCode: 404 })
  const authorization = getHeader(event, 'authorization')
  const token = authorization?.startsWith('Bearer ') ? authorization.slice(7) : undefined
  if (!token || token.length > 2048) throw createError({ statusCode: 401 })
  const { pathname, search } = getRequestURL(event)
  const db = useDB()
  const secrets = await db.select({ secret: organizationSso.secret }).from(organizationSso)
    .where(and(eq(organizationSso.orgId, orgId), eq(organizationSso.enabled, true)))

  let email: string | undefined
  for (const { secret } of secrets) {
    try {
      const key = new TextEncoder().encode(createHmac('sha256', secret).update(audience).digest('hex'))
      const { payload } = await jwtVerify(token, key, { algorithms: ['HS256'], audience, maxTokenAge: 30, requiredClaims: ['exp', 'sub'] })
      if (payload.method === event.method && payload.path === pathname + search) email = payload.sub
      break
    }
    catch {
      // A workspace can have multiple active keys during rotation.
    }
  }
  if (!email) throw createError({ statusCode: 401 })

  const query = await getValidatedQuery(event, querySchema.parse)
  const [identity] = await db.select({ id: user.id, banned: user.banned }).from(user)
    .where(eq(user.email, email))
    .limit(1)
  if (!identity) {
    if (event.method === 'GET' && !query.post) return query.summary ? { unread: 0 } : { items: [], nextCursor: null, unread: 0 }
    throw createError({ statusCode: 404 })
  }
  if (identity.banned) throw createError({ statusCode: 403 })
  const userId = identity.id
  await assertMemberNotSuspended(event, userId, orgId)
  const context = { db, orgId }

  if (event.method === 'GET') {
    if (!query.post) {
      if (query.summary) return { unread: await countFeedbackReplies(context, userId) }
      return listFeedbackReplies(context, userId, query.cursor)
    }
    const selected = query.reply ? await getFeedbackReply(context, userId, query.post, query.reply) : null
    const target = selected ? await feedbackRecord(context, query.post) : await ownedPost(context, query.post, userId)
    const replies = await listComments(context, { feedbackId: target.id, sort: 'created_desc', limit: 30, cursor: query.cursor })
    return {
      post: { id: target.id, title: target.title, content: target.content, status: target.status, merged: !!target.mergedTo },
      selected: selected && { ...selected, outgoing: false },
      comments: replies.items.filter(reply => reply.type === 'comment').map(reply => ({
        id: reply.id,
        content: reply.content,
        author: reply.author?.name ?? null,
        outgoing: reply.authorId === userId,
        createdAt: reply.createdAt,
      })),
      nextCursor: replies.nextCursor,
    }
  }
  if (event.method !== 'POST' || !query.post || query.cursor || query.summary) throw createError({ statusCode: 405 })

  const postId = query.post
  const action = await readValidatedBody(event, actionSchema.parse)
  if ('read' in action) {
    await getFeedbackReply(context, userId, postId, action.read)
    await db.insert(feedbackReplyRead).values({ userId, commentId: action.read }).onConflictDoNothing()
  } else {
    await contentTransaction(event, orgId, userId, async (context) => {
      await lockFeedback(context)
      if (action.replyTo) await getFeedbackReply(context, userId, postId, action.replyTo)
      else await ownedPost(context, postId, userId)
      await createComment(context, postId, { content: action.content, parentId: action.replyTo, notifyVoters: false }, action.requestId)
    })
  }
  return { ok: true }
})
