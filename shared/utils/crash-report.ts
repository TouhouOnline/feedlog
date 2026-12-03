import { z } from 'zod/v4'

export const crashReportMaxBytes = 256 * 1024
export const crashReportDraftKey = 'feedlog.feedback-crash-report.v1'

export const crashReportDraftSchema = z.object({
  crashReport: z.string().max(crashReportMaxBytes),
  title: z.string().max(200).optional(),
  body: z.string().max(10000).optional(),
  boardId: z.uuid().optional(),
})

const envelope = z.object({
  schema: z.literal('eagler-touhou/crash-report/1'),
  id: z.string().regex(/^[a-zA-Z0-9-]{1,80}$/),
  game: z.string().regex(/^[a-z0-9-]{0,24}$/),
  createdAt: z.iso.datetime(),
  userComment: z.string().max(4000).optional(),
  errors: z.array(z.object({
    source: z.string().min(1),
    error: z.object({ message: z.string() }),
  })).min(1).max(12),
})

export function readCrashReport(text: string) {
  if (text.length > crashReportMaxBytes || new TextEncoder().encode(text).length > crashReportMaxBytes) return null
  try {
    const result = envelope.safeParse(JSON.parse(text))
    if (!result.success) return null
    const { game, id, userComment } = result.data
    return { text, game, userComment, filename: `eagler-${game || 'game'}-crash-${id}.json` }
  } catch {
    return null
  }
}
