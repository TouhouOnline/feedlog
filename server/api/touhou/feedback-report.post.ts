import { randomBytes } from 'node:crypto'
import { createError, defineEventHandler, getRequestHeader, readMultipartFormData, setResponseHeaders } from 'h3'
import { crashReportDraftKey, crashReportMaxBytes, readCrashReport } from '../../../shared/utils/crash-report'

export default defineEventHandler(async (event) => {
  const configured = [useRuntimeConfig(event).public.touhouAccountSite, ...(process.env.NUXT_TOUHOU_REPORT_ORIGINS ?? '').split(',')]
  const origin = getRequestHeader(event, 'origin')
  if (!origin || !configured.some(site => !!site && URL.canParse(site.trim()) && new URL(site.trim()).origin === origin)) {
    throw createError({ statusCode: 403, message: 'Error report origin is not allowed' })
  }

  const length = Number(getRequestHeader(event, 'content-length'))
  if (!Number.isSafeInteger(length) || length <= 0) throw createError({ statusCode: 411, message: 'Content length is required' })
  if (length > crashReportMaxBytes + 4096) throw createError({ statusCode: 413, message: 'Error report is too large' })
  const parts = await readMultipartFormData(event)
  const report = parts?.length === 1 && parts[0]?.name === 'report' ? readCrashReport(parts[0].data.toString('utf8')) : null
  if (!report) throw createError({ statusCode: 400, message: 'Invalid error report attachment' })

  const nonce = randomBytes(18).toString('base64')
  const payload = JSON.stringify(JSON.stringify({ crashReport: report.text })).replace(/</g, '\\u003c')
  setResponseHeaders(event, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy': `default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'`,
  })
  return `<!doctype html><meta charset="utf-8"><title>Feedback</title>
<a href="/?new=1">Open feedback</a><script nonce="${nonce}">
try { sessionStorage.setItem(${JSON.stringify(crashReportDraftKey)}, ${payload}); } catch {}
location.replace('/?new=1&crashReport=1');
</script>`
})
