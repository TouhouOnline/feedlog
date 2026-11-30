import { z } from 'zod/v4'
import { POST_STATUSES } from '../types/post'

export const createPostSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200, 'Title must be 200 characters or less'),
  content: z.string().trim().min(1, 'Content is required').max(10000, 'Content must be 10000 characters or less'),
  boardId: z.uuid().nullable().optional(),
})

export const updatePostSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200, 'Title must be 200 characters or less').optional(),
  content: z.string().trim().min(1, 'Content is required').max(10000, 'Content must be 10000 characters or less').optional(),
  status: z.enum(POST_STATUSES).optional(),
  boardId: z.uuid().nullable().optional(),
})

export const updateOwnPostSchema = updatePostSchema.pick({ title: true, content: true, boardId: true }).extend({
  status: z.literal('closed').optional(),
})
