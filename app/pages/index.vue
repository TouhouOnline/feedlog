<script setup lang="ts">
import { crashReportDraftKey, crashReportDraftSchema } from '~~/shared/utils/crash-report'

usePageOg({ kind: 'home' })
const portalOrg = usePortalOrg() // for the sr-only <h1> below
const branding = computed(() => portalOrg.value.branding)
const hasWelcome = computed(() => branding.value.welcomeTitle || branding.value.welcomeDescription)

// Auth & login modal
const { data: session } = useAuthSession()
const isSsoSession = computed(
  () => !!(session.value as { session?: { ssoOrgId?: string | null } } | null)?.session?.ssoOrgId,
)
const orgCtx = useOrgContext()
const canEditPortal = computed(() => !!session.value?.user && !!orgCtx.value.role && !isSsoSession.value)
const loginModal = useLoginModal()
const { mayAct, ensureIdentity } = useGuestSession()
const timeAgo = useTimeAgo()
const { authorName } = useAuthorDisplay()
const { site: accountSite, profileUrl } = useTouhouAccount()

// Board store
const boardStore = useBoardStore()
// Portal counts belong to this view; dialogs and other pages use unfiltered metadata.
const boards = ref<BoardItem[]>([])
const totalPostCount = ref(0)
const boardMap = computed(() => new Map(boards.value.map(board => [board.id, board.name])))
const boardIcons = new Map([
  ['功能建议', 'lucide:lightbulb'],
  ['问题反馈', 'lucide:bug'],
  ['其他', 'lucide:ellipsis'],
])

// Currently selected board and sort order
const route = useRoute()
const router = useRouter()

// `?b=` accepts a board id or its name, so pre-filled links can be hand-written
// without looking up a uuid in the dashboard. Names are matched only once the
// board store has loaded; until then this reads as "no filter".
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const activeBoardId = computed(() => {
  const raw = (route.query.b as string) || null
  if (!raw) return null
  if (UUID_RE.test(raw)) return raw
  const wanted = raw.trim().toLowerCase()
  // Board names carry no uniqueness constraint — first by position wins.
  return boards.value.find(b => b.name.toLowerCase() === wanted)?.id ?? null
})
const sortBy = ref<'top' | 'recent'>('recent')

// `?s=` mirrors `?b=`: the default view carries no param, so a bare board URL is
// the default and every other selection is a shareable link. Unrecognised values
// fall back to the default rather than emptying the board.
const STATUS_FILTERS = new Set<string>(['active', 'all', ...POST_STATUSES])
const statusFilter = computed<BoardStatusFilter>(() => {
  const raw = (route.query.s as string) || ''
  return STATUS_FILTERS.has(raw) ? raw as BoardStatusFilter : 'active'
})
// null = no status condition at all ("all").
const statusList = computed(() => statusFilterToStatuses(statusFilter.value))

function selectStatus(value: BoardStatusFilter) {
  const query = { ...route.query }
  if (value === 'active') delete query.s
  else query.s = value
  router.push({ query })
}

let countSequence = 0
async function refreshBoardCounts() {
  const current = ++countSequence
  const result = await useApiFetch<{ data: BoardItem[]; totalPostCount: number }>('/api/boards', {
    query: { status: statusList.value?.join(',') || undefined },
  })
  if (current !== countSequence) return
  boards.value = result.data
  totalPostCount.value = result.totalPostCount
}

await Promise.all([
  callOnce(() => boardStore.fetchBoards()),
  refreshBoardCounts(),
])

// Post list
const sort = computed(() => sortBy.value === 'top' ? 'votes' : 'createdAt')

const posts = ref<PostListItem[]>([])
const nextCursor = ref<string | null>(null)
const loadingMore = ref(false)
const fetchingPosts = ref(false)

// Loading indicator for board switching (top progress bar)
const { start: startLoading, finish: finishLoading } = useLoadingIndicator()

async function fetchPosts(cursor?: string) {
  const data = await useApiFetch<CursorPaginatedList<PostListItem>>('/api/posts', {
    query: {
      boardId: activeBoardId.value || undefined,
      status: statusList.value?.join(',') || undefined,
      sort: sort.value,
      pageSize: 10,
      cursor,
    },
  })
  return data
}

// Initial load
const initialData = await fetchPosts()
posts.value = initialData.data
nextCursor.value = initialData.pagination.nextCursor

const searchQuery = ref('')
const searching = ref(false)
const searchActive = computed(() => searchQuery.value.trim().length > 0)
const searchToolbar = ref<{ reset: () => void } | null>(null)
let boardSwitchClearing = false

let postSequence = 0
async function refreshPosts() {
  const current = ++postSequence
  const q = searchQuery.value.trim()
  searching.value = !!q
  fetchingPosts.value = !q
  startLoading()
  try {
    const result: { data: PostListItem[]; pagination?: { nextCursor: string | null } } = q
      ? await useApiFetch<{ data: PostListItem[] }>('/api/posts/search', {
          query: { q, status: statusList.value?.join(',') || undefined },
        })
      : await fetchPosts()
    if (current !== postSequence) return
    posts.value = result.data
    nextCursor.value = result.pagination?.nextCursor ?? null
  } finally {
    if (current === postSequence) {
      searching.value = false
      fetchingPosts.value = false
      finishLoading()
    }
  }
}

watch(activeBoardId, () => refreshPosts())
watch(statusFilter, async () => {
  await Promise.all([refreshBoardCounts(), refreshPosts()])
})
watch(sort, async () => {
  if (!searchActive.value) await refreshPosts()
})
watch(searchQuery, async () => {
  if (!searchActive.value && boardSwitchClearing) {
    boardSwitchClearing = false
    return
  }
  await refreshPosts()
})

onBeforeUnmount(() => {
  postSequence++
  countSequence++
  finishLoading()
})

async function loadMore() {
  if (!nextCursor.value || loadingMore.value || fetchingPosts.value || searchActive.value) return
  const current = postSequence
  loadingMore.value = true
  try {
    const data = await fetchPosts(nextCursor.value)
    if (current !== postSequence) return
    posts.value.push(...data.data)
    nextCursor.value = data.pagination.nextCursor
  } finally {
    loadingMore.value = false
  }
}

// Switch board
async function selectBoard(boardId: string | null) {
  const wasCommitted = searchActive.value
  const sameBoard = activeBoardId.value === boardId
  searchToolbar.value?.reset()
  if (wasCommitted) {
    boardSwitchClearing = true
    searchQuery.value = ''
  }
  const query = { ...route.query }
  if (boardId) query.b = boardId
  else delete query.b
  await router.push({ query })
  if (wasCommitted && sameBoard) await refreshPosts()
}

// Status configuration (centralized)



// Post detail store
const { showDetail, detailSlug, openPostDetail } = usePostDetailNavigation()

// Modal controls
const showSubmit = ref(false)

// The composer opens before any identity exists; a guest is only minted when the
// draft is actually submitted.
const canOpenSubmit = computed(() => mayAct('allowPost'))
function openSubmit() {
  if (!canOpenSubmit.value) return loginModal.open()
  showSubmit.value = true
}

// Pre-filled submit links: /?new=1&title=...&body=...&b=...
// This is the one entry point that opens the form to signed-out visitors — they
// arrive holding a draft, so making them sign in first would throw it away.
// Caps mirror the form's own limits; over-long values are truncated rather than
// rejected, since a broken link should still get the reporter to a usable form.
const submitPrefill = ref<{ title?: string; body?: string; boardId?: string; crashReport?: string; missingCrashReport?: boolean }>()
watch(showSubmit, (open) => { if (!open) submitPrefill.value = undefined })

onMounted(() => {
  const q = route.query
  // The normal sign-in flow may reload the portal while this tab still holds its draft.
  let draft: (typeof submitPrefill)['value']
  try {
    const saved = sessionStorage.getItem(crashReportDraftKey)
    if (saved) draft = crashReportDraftSchema.safeParse(JSON.parse(saved)).data
  } catch {}
  // `?new` with no value parses to null — bare presence counts as enabled.
  if (!draft && (q.new === undefined || q.new === '0' || q.new === 'false')) return

  submitPrefill.value = draft ?? {
    title: typeof q.title === 'string' ? q.title.slice(0, 200) : undefined,
    body: typeof q.body === 'string' ? q.body.slice(0, 10000) : undefined,
    missingCrashReport: q.crashReport === '1',
  }
  showSubmit.value = true

  // Strip the one-shot params: otherwise a refresh replays the draft, and
  // sharing the current URL hands your draft to someone else. `b` stays — it is
  // the list's filter state, not part of the prefill.
  const query = { ...q }
  delete query.new
  delete query.title
  delete query.body
  delete query.crashReport
  router.replace({ query })
})

// Local update handlers
function onPostUpdated(updated: { id: string; status?: string; boardId?: string | null; [key: string]: any }) {
  const idx = posts.value.findIndex(p => p.id === updated.id)
  if (idx === -1) return

  const previous = posts.value[idx]!
  if ((updated.boardId !== undefined && updated.boardId !== previous.boardId)
    || (updated.status !== undefined && updated.status !== previous.status)) {
    void Promise.all([refreshBoardCounts(), boardStore.fetchBoards()])
  }

  // If status or board changed and no longer matches current filter, remove
  if (updated.boardId !== undefined && activeBoardId.value && updated.boardId !== activeBoardId.value) {
    posts.value.splice(idx, 1)
    return
  }

  // Status moved out of the current filter → drop it, same as a board change does.
  if (updated.status !== undefined && statusList.value) {
    if (!statusList.value.includes(updated.status as PostStatus)) {
      posts.value.splice(idx, 1)
      return
    }
  }

  // Update fields in place
  Object.assign(posts.value[idx], updated)
}

function onPostDeleted(postId: string) {
  const idx = posts.value.findIndex(p => p.id === postId)
  if (idx !== -1) posts.value.splice(idx, 1)
  // Refresh both the filtered portal counts and unfiltered metadata consumers.
  void Promise.all([refreshBoardCounts(), boardStore.fetchBoards()])
}

async function onPostCreated() {
  await Promise.all([refreshPosts(), refreshBoardCounts()])
}

// Vote / unvote on list items
async function handleVote(post: PostListItem) {
  if (!await ensureIdentity('allowVote')) return
  const wasVoted = post.hasVoted
  post.hasVoted = !wasVoted
  post.voteCount += wasVoted ? -1 : 1
  try {
    await useApiFetch(`/api/posts/${post.id}/vote`, {
      method: wasVoted ? 'DELETE' : 'POST',
    })
  } catch {
    post.hasVoted = wasVoted
    post.voteCount += wasVoted ? 1 : -1
  }
}
</script>

<template>
  <!-- Sr-only H1: the board layout has no visible page title, but SEO needs one. -->
  <h1 class="sr-only">{{ portalOrg.name }} Feedback</h1>

  <!-- Sidebar: Boards -->
  <aside class="w-full md:w-[280px] shrink-0 md:space-y-8">
    <div class="space-y-4">
      <div class="font-heading text-lg font-bold mb-4 md:mb-4 hidden md:block">{{ $t('board.boards') }}</div>

      <!-- Mobile: horizontal scrollable pills with fade edges -->
      <div class="md:hidden relative">
        <div class="relative -mx-4">
          <nav :aria-label="$t('board.boards')" class="flex gap-1.5 overflow-x-auto px-4" style="-ms-overflow-style: none; scrollbar-width: none;">
        <button
          class="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-semibold transition-colors border"
          :class="!activeBoardId
            ? 'bg-primary text-primary-foreground border-primary'
            : 'bg-card text-muted-foreground border-border hover:border-primary hover:text-foreground'"
          @click="selectBoard(null)"
        >
          {{ $t('board.allFeedback') }}
          <span class="text-xs opacity-70">{{ totalPostCount }}</span>
        </button>
        <button
          v-for="b in boards"
          :key="b.id"
          class="shrink-0 flex items-center gap-1.5 px-3 py-1.5 rounded-full text-sm font-semibold transition-colors border"
          :class="activeBoardId === b.id
            ? 'bg-primary text-primary-foreground border-primary'
            : 'bg-card text-muted-foreground border-border hover:border-primary hover:text-foreground'"
          @click="selectBoard(b.id)"
        >
          <Icon :name="boardIcons.get(b.name) ?? 'lucide:folder'" size="14" aria-hidden="true" />
          {{ b.name }}
          <span class="text-xs opacity-70">{{ b.postCount ?? 0 }}</span>
        </button>
          </nav>
          <!-- Fade edges -->
          <div class="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-background to-transparent" />
        </div>
      </div>

      <!-- Desktop: vertical list -->
      <nav class="hidden md:flex flex-col gap-2">
        <!-- All Feedback -->
        <button
          class="flex items-center justify-between px-4 py-3 rounded-lg font-medium transition-colors w-full text-left"
          :class="!activeBoardId
            ? 'bg-secondary text-primary'
            : 'text-muted-foreground hover:bg-card hover:text-foreground'"
          @click="selectBoard(null)"
        >
          <div class="flex items-center gap-3">
            <Icon name="lucide:layout-grid" size="18" />
            <span>{{ $t('board.allFeedback') }}</span>
          </div>
          <span
            class="text-xs px-2 py-0.5 rounded-full font-bold"
            :class="!activeBoardId ? 'bg-card text-primary shadow-sm' : 'bg-background'"
          >
            {{ totalPostCount }}
          </span>
        </button>

        <!-- Individual boards -->
        <button
          v-for="b in boards"
          :key="b.id"
          class="flex items-center justify-between px-4 py-3 rounded-lg font-medium transition-colors w-full text-left"
          :class="activeBoardId === b.id
            ? 'bg-secondary text-primary'
            : 'text-muted-foreground hover:bg-card hover:text-foreground'"
          @click="selectBoard(b.id)"
        >
          <div class="flex items-center gap-3">
            <Icon :name="boardIcons.get(b.name) ?? 'lucide:folder'" size="18" aria-hidden="true" />
            <span>{{ b.name }}</span>
          </div>
          <span
            class="text-xs px-2 py-0.5 rounded-full font-bold"
            :class="activeBoardId === b.id ? 'bg-card text-primary shadow-sm' : 'bg-background'"
          >
            {{ b.postCount ?? 0 }}
          </span>
        </button>
      </nav>

      <!-- Keep "Powered by FeedLog" as one inline run so the flex gap only spaces
           the icon (a gap between the text node and the brand span would read as a
           stray space). Quiet prefix + emphasized brand give the badge hierarchy. -->
      <a
        href="https://feedlog.ai"
        target="_blank"
        rel="noreferrer"
        class="group hidden md:inline-flex items-center gap-1.5 px-4 pt-2 text-xs text-muted-foreground/70 hover:text-foreground transition-colors"
      >
        <Icon name="lucide:zap" size="12" class="opacity-60 transition-opacity group-hover:opacity-100" />
        <span>{{ $t('board.poweredBy') }}<span class="font-semibold text-foreground/75 transition-colors group-hover:text-foreground">FeedLog</span></span>
      </a>
    </div>
  </aside>

  <!-- Main content: Feedback area -->
  <section class="flex-1 min-w-0 flex flex-col gap-3 md:gap-6">
    <PortalWelcomeBlock
      v-if="hasWelcome"
      :title="branding.welcomeTitle"
      :description="branding.welcomeDescription"
      :editable="canEditPortal"
    />

    <!-- Header row -->
    <BoardSearchToolbar
      ref="searchToolbar"
      v-model="searchQuery"
      v-model:sort="sortBy"
      :status="statusFilter"
      @update:status="selectStatus"
      @new-request="openSubmit()"
    />

    <!-- Post list with loading state -->
    <div :class="{ 'opacity-50 pointer-events-none': fetchingPosts || searching }" class="transition-opacity duration-200">

    <!-- Empty state -->
    <div v-if="posts.length === 0" class="flex flex-col items-center justify-center py-16 text-muted-foreground">
      <!-- Search yielded nothing: nudge toward raising it (duplicate-prevention payoff) -->
      <template v-if="searchActive">
        <Icon name="lucide:search-x" size="48" class="mb-4 opacity-50" />
        <p class="text-lg font-medium">{{ $t('board.noMatches', { query: searchQuery.trim() }) }}</p>
        <p class="fl-empty__hint">{{ $t('board.noMatchesHint') }}</p>
        <Button
          class="h-10 px-4 rounded-lg text-[15px] font-heading font-semibold"
          data-fdl-action="feedback_composer_open"
          data-fdl-source="empty-state"
          @click="openSubmit()"
        >
          <Icon name="lucide:plus" size="18" />
          {{ $t('board.newRequest') }}
        </Button>
      </template>
      <template v-else-if="statusFilter !== 'all'">
        <Icon name="lucide:filter-x" size="48" class="mb-4 opacity-50" />
        <p class="text-lg font-medium">{{ $t('board.noFeedbackFiltered') }}</p>
        <button class="fl-empty__link" @click="selectStatus('all')">
          {{ $t('board.showAllStatuses') }}
        </button>
      </template>
      <template v-else>
        <Icon name="lucide:inbox" size="48" class="mb-4 opacity-50" />
        <p class="text-lg font-medium">{{ $t('board.noFeedback') }}</p>
      </template>
    </div>

    <!-- Feedback card list -->
    <div v-else class="flex flex-col gap-2 md:gap-4">
      <article
        v-for="p in posts"
        :key="p.id"
        class="feedback-card flex items-start md:items-stretch gap-3 md:gap-4 bg-card border border-border rounded-lg p-3 md:p-4 cursor-pointer transition-colors hover:border-muted-foreground/40"
        data-fdl-action="feedback_open"
        data-fdl-source="board-list"
        @click="openPostDetail(p)"
      >
        <div class="flex shrink-0 flex-col items-center gap-2">
          <!-- Upvote button -->
          <button
            class="w-11 h-12 md:w-[56px] md:h-[64px] shrink-0 rounded-md flex flex-col items-center justify-center gap-1 border transition-colors focus:outline-none"
            :class="p.hasVoted
              ? 'bg-primary text-primary-foreground border-primary shadow-sm'
              : 'bg-background text-foreground border-border hover:border-primary hover:text-primary'"
            data-fdl-action="feedback_vote"
            data-fdl-source="board-list"
            @click.stop="handleVote(p)"
          >
            <Icon name="lucide:chevron-up" size="24" />
            <span class="font-heading font-bold text-[15px] leading-none">{{ p.voteCount }}</span>
          </button>
          <span
            v-if="p.status && STATUS_CONFIG[p.status as keyof typeof STATUS_CONFIG]"
            class="inline-flex size-4 items-center justify-center"
            :style="{ color: `var(${STATUS_CONFIG[p.status as keyof typeof STATUS_CONFIG].cssVar})` }"
            :title="$t(statusLabelKey(p.status))"
          >
            <span class="size-2 rounded-full bg-current" aria-hidden="true" />
            <span class="sr-only">{{ $t(statusLabelKey(p.status)) }}</span>
          </span>
        </div>

        <!-- Card content -->
        <div class="flex-1 flex flex-col justify-center min-w-0 md:py-1">
          <div class="mb-1 md:mb-1.5">
            <h3 class="font-heading text-base md:text-lg font-bold leading-tight break-words">
              <FeedbackBoardPrefix :name="p.boardId ? boardMap.get(p.boardId) : null" />
              {{ p.title }}
            </h3>
          </div>

          <!-- Excerpt -->
          <p class="text-sm text-muted-foreground line-clamp-2 break-words">
            {{ p.excerpt }}
          </p>

          <!-- Bottom meta -->
          <div class="flex items-center gap-2 md:gap-4 mt-2 md:mt-3 text-xs text-muted-foreground font-medium">
            <div class="flex min-w-0 flex-1 items-center gap-1.5 md:flex-initial">
              <UserAvatar :author="p.author" :size="5" />
              <a
                v-if="accountSite && p.author.touhouUsername"
                :href="profileUrl(p.author.touhouUsername)"
                class="truncate hover:text-foreground hover:underline"
                @click.stop
              >@{{ p.author.touhouUsername }}</a>
              <span v-else class="truncate">{{ authorName(p.author) }}</span>
            </div>
            <time :datetime="p.createdAt" class="shrink-0 whitespace-nowrap">{{ timeAgo(p.createdAt) }}</time>
            <div v-if="p.commentCount" class="flex shrink-0 items-center gap-1 whitespace-nowrap" :aria-label="$t('board.comments', { n: p.commentCount })">
              <Icon name="lucide:message-square" size="14" />
              <span>{{ p.commentCount }}</span>
            </div>
          </div>
        </div>
      </article>
    </div>

    </div>

    <!-- Load More -->
    <div v-if="nextCursor" class="flex justify-center mt-6">
      <button
        class="px-6 py-2.5 rounded-full border border-border text-sm font-heading font-semibold hover:border-primary hover:text-primary transition-colors bg-card disabled:opacity-50"
        :disabled="loadingMore"
        @click="loadMore"
      >
        {{ loadingMore ? $t('board.loading') : $t('board.loadMore') }}
      </button>
    </div>
  </section>

  <!-- Post detail modal -->
  <PostDetailModal v-model:open="showDetail" :slug="detailSlug" @updated="onPostUpdated" @deleted="onPostDeleted" />

  <!-- Submit feedback modal -->
  <SubmitModal
    v-model:open="showSubmit"
    :default-board-id="activeBoardId ?? undefined"
    :prefill="submitPrefill"
    @created="onPostCreated"
  />
</template>

<style scoped>
nav::-webkit-scrollbar {
  display: none;
}

.fl-empty__link {
  font-size: 14px;
  margin-top: 8px;
  font-weight: 500;
  color: var(--primary);
  text-decoration: underline;
  text-underline-offset: 3px;
}

.fl-empty__hint {
  font-size: 14px;
  margin: 4px 0 20px;
  color: var(--muted-foreground);
}
</style>
