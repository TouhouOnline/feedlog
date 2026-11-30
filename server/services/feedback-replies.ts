import { alias } from 'drizzle-orm/pg-core'
import { and, count, eq, isNull, ne, or, sql } from 'drizzle-orm'
import { comment, feedbackReplyRead, post, user } from '../db/schemas'
import { cursorPage } from './query-pagination'
import type { ContentReader } from './content-context'

const target = alias(comment, 'reply_target')
const matchingRecipient = (userId: string) => and(
  eq(comment.type, 'comment'),
  ne(comment.authorId, userId),
  or(and(isNull(comment.parentId), eq(post.authorId, userId)), eq(target.authorId, userId)),
)
const parentComment = and(eq(target.id, sql`coalesce(${comment.replyToId}, ${comment.parentId})`), eq(target.postId, post.id))
const readReceipt = (userId: string) => and(eq(feedbackReplyRead.commentId, comment.id), eq(feedbackReplyRead.userId, userId))

export async function countFeedbackReplies({ db, orgId }: ContentReader, userId: string) {
  const [result] = await db.select({ unread: count() }).from(comment)
    .innerJoin(post, eq(comment.postId, post.id))
    .leftJoin(target, parentComment)
    .leftJoin(feedbackReplyRead, readReceipt(userId))
    .where(and(eq(post.orgId, orgId), matchingRecipient(userId), isNull(feedbackReplyRead.commentId)))
  return result?.unread ?? 0
}

const replyFields = {
  id: comment.id, postId: post.id, title: post.title, content: comment.content, createdAt: comment.createdAt,
  parentContent: sql<string | null>`left(${target.content}, 240)`, author: user.name, username: user.touhouUsername,
  merged: sql<boolean>`${post.mergedTo} is not null`,
}

export async function listFeedbackReplies({ db, orgId }: ContentReader, userId: string, cursor?: string) {
  const limit = 20
  const page = await cursorPage({ cursor, limit }, { kind: 'feedback-replies', orgId, userId }, comment.createdAt, comment.id)
  const rows = await db.select({
    ...replyFields, unread: sql<boolean>`${feedbackReplyRead.commentId} is null`, cursorKey: page.cursorKey,
  }).from(comment)
    .innerJoin(post, eq(comment.postId, post.id))
    .leftJoin(target, parentComment)
    .leftJoin(user, eq(user.id, comment.authorId))
    .leftJoin(feedbackReplyRead, readReceipt(userId))
    .where(and(eq(post.orgId, orgId), matchingRecipient(userId), page.after))
    .orderBy(...page.orderBy).limit(limit + 1)
  return page.finish(rows)
}

export async function getFeedbackReply({ db, orgId }: ContentReader, userId: string, postId: string, replyId: string) {
  const [row] = await db.select(replyFields).from(comment)
    .innerJoin(post, eq(comment.postId, post.id))
    .leftJoin(target, parentComment)
    .leftJoin(user, eq(user.id, comment.authorId))
    .where(and(eq(post.orgId, orgId), eq(post.id, postId), eq(comment.id, replyId), matchingRecipient(userId)))
  if (!row) throw createError({ statusCode: 404, message: 'Feedback reply not found' })
  return row
}
