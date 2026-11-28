import { z } from 'zod/v4'
import { createPostSchema } from '#layers/feedlog/shared/schemas/post'
import { isGuestSession } from '../../utils/guest'
import { touhouSsoOrg } from '../../utils/sso'

const schema = z.object({
  title: createPostSchema.shape.title,
  content: z.string().trim().pipe(createPostSchema.shape.content.or(z.literal(''))).optional(),
  limit: z.number().int().min(1).max(20).optional(),
})

// POST /api/posts/similar — Search similar posts by input text (for submit modal + merge dialog)
//
// The public search results are available without a session. Touhou Online
// requires an account to submit, so only its signed-in users trigger embeddings.
export default defineEventHandler(async (event) => {
  const session = await getUserSession(event)
  const orgId = event.context.orgId!
  const body = await readValidatedBody(event, schema.parse)

  const text = body.content
    ? body.title + '\n' + body.content
    : body.title

  const touhouPortal = orgId === touhouSsoOrg()
  const options = { orgId, limit: body.limit ?? 3, userId: session?.user.id }
  const data = touhouPortal && (!session || isGuestSession(session))
    ? await searchSimilarByTrgm(stripMarkdown(text), options)
    : await searchSimilarByText(text, { ...options, embeddingTimeoutMs: touhouPortal ? 5000 : undefined })
  return { data }
})
