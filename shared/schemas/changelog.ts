import { z } from 'zod/v4'
import { CHANGELOG_DRAFT_CONTENT } from '../utils/changelog-writing'

const content = z.string().refine(value => value.trim().length > 0, 'Content is required')

export const createChangelogSchema = z.object({
  content: content.default(CHANGELOG_DRAFT_CONTENT),
  contentEn: z.string().nullable().optional(),
  categories: z.array(z.enum(['new', 'improved', 'fixed'])).default([]),
  cover: z.string().nullable().optional(),
})

export const updateChangelogSchema = z.object({
  content: content.optional(),
  contentEn: z.string().nullable().optional(),
  categories: z.array(z.enum(['new', 'improved', 'fixed'])).optional(),
  cover: z.string().nullable().optional(),
})

export const reactionSchema = z.object({
  emoji: z.enum(['👍', '❤️', '🎉', '✨', '👀', '🤔']),
})

export const aiGenerateSchema = z.object({
  feedbackIds: z.array(z.string()).max(10).default([]),
  changeContent: z.string().max(2000).default(''),
}).refine(
  data => data.feedbackIds.length > 0 || data.changeContent.trim().length > 0,
  { message: 'Either feedbackIds or changeContent must be provided' },
)
