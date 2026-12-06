import { CHANGELOG_DRAFT_CONTENT } from '../../shared/utils/changelog-writing'

interface FeedbackItem { title: string; content: string }

export function buildSystemPrompt(): string {
  return `You draft Chinese release notes for Touhou Online. Return one JSON object with content_markdown (string) and suggested_tags (array containing new, improved or fixed). Do not generate an article title or English translation at the drafting stage.
Use only confirmed released changes or changes available in internal testing from the supplied release information. Put changes related to internal-test games under the optional 内部测试游戏 heading, separate from publicly released games. Feedback requests alone do not establish that a change is available. Do not invent behavior, benefits, numbers or menu paths. Write short, natural sentences and include each relevant change once.
Follow these writing instructions and format:\n${CHANGELOG_DRAFT_CONTENT}`
}

export function buildUserPrompt(feedback: FeedbackItem[], changeContent: string): string {
  return JSON.stringify({ release_information: changeContent, related_feedback: feedback })
}

interface AiOutput {
  content_markdown: string
  suggested_tags: string[]
}

export function parseAiResponse(raw: string): AiOutput {
  // Layer 1: direct parse
  try {
    const obj = JSON.parse(raw) as AiOutput
    if (validateAiOutput(obj)) return obj
  } catch { /* fall through */ }

  // Layer 2: strip ```json fence
  const fenceMatch = raw.match(/```(?:json)?\s*([\s\S]*?)\s*```/)
  if (fenceMatch?.[1]) {
    try {
      const obj = JSON.parse(fenceMatch[1]) as AiOutput
      if (validateAiOutput(obj)) return obj
    } catch { /* fall through */ }
  }

  // Layer 3: first '{' to last '}'
  const firstBrace = raw.indexOf('{')
  const lastBrace = raw.lastIndexOf('}')
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    const sub = raw.slice(firstBrace, lastBrace + 1)
    try {
      const obj = JSON.parse(sub) as AiOutput
      if (validateAiOutput(obj)) return obj
    } catch { /* fall through */ }
  }

  throw createError({ statusCode: 502, message: 'AI returned invalid response format' })
}

function validateAiOutput(obj: unknown): obj is AiOutput {
  if (typeof obj !== 'object' || obj === null) return false
  const o = obj as Record<string, unknown>
  return (
    typeof o.content_markdown === 'string' &&
    Array.isArray(o.suggested_tags) &&
    o.suggested_tags.every((t) => typeof t === 'string')
  )
}
