import { createError, defineEventHandler, getRouterParam, setResponseHeaders } from 'h3'
import { getFeedbackCrashReport } from '../../../services/feedback-web-queries'

export default defineEventHandler(async (event) => {
  const { session, orgId } = await requireAuthInOrg(event)
  const role = await getOrgMemberRole(session, orgId)
  const slug = getRouterParam(event, 'postId')!
  const report = await getFeedbackCrashReport({ db: useDB(), orgId }, slug, session.user.id, role)
  if (!report) throw createError({ statusCode: 404, message: 'Error report not found' })

  setResponseHeaders(event, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Disposition': `attachment; filename="${report.filename}"`,
    'Cache-Control': 'private, no-store',
    'X-Content-Type-Options': 'nosniff',
  })
  return report.text
})
