<script setup lang="ts">
import { generateExcerpt } from '#layers/feedlog/shared/utils/markdown'

defineOptions({ name: 'CommentItem' })

const props = defineProps<{
  comment: CommentItem
  depth?: number
  replyingTo?: string // commentId that is being replied to
  editingId?: string // commentId that is being edited
  submitting?: boolean
  replyAuthorMap?: Map<string, string> // commentId → author name, for @username display
}>()

const emit = defineEmits<{
  reply: [commentId: string]
  like: [commentId: string]
  replySubmit: [content: string]
  replyCancel: []
  edit: [commentId: string]
  editSubmit: [commentId: string, content: string]
  editCancel: []
  delete: [commentId: string]
  loadMoreChildren: [parentId: string]
  unmerge: [postId: string]
}>()

const { authorName } = useAuthorDisplay()

const repliesExpanded = ref(false)
const replyTotal = computed(() => Math.max(props.comment.replyCount ?? 0, props.comment.children?.length ?? 0))
const replyPreview = computed(() => props.comment.children?.slice(0, 2) ?? [])

const isMergedPost = computed(() => props.comment.type === 'mergedPost')

const hasMoreChildren = computed(() => {
  const c = props.comment
  return !props.depth && (c.replyCount ?? 0) > (c.children?.length ?? 0)
})

const authorId = computed(() => props.comment.author?.id)
const { canEdit, canDelete, showMenu } = usePermission(authorId, 'comment')

const isEditing = computed(() => props.editingId === props.comment.id)

// Build author map for children (only at top-level)
const childReplyAuthorMap = computed(() => {
  if (props.depth) return undefined
  const map = new Map<string, string>()
  if (props.comment.author) map.set(props.comment.id, authorName(props.comment.author))
  for (const child of props.comment.children ?? []) {
    if (child.author) {
      map.set(child.id, authorName(child.author))
    }
  }
  return map
})

// Resolve @username for flattened replies
const replyToName = computed(() => {
  const { replyToId, parentId } = props.comment
  const target = replyToId || parentId
  return target ? props.replyAuthorMap?.get(target) ?? null : null
})

// Delete confirmation
const { confirm } = useConfirmDialog()
const { t } = useI18n()
const timeAgo = useTimeAgo()

async function handleDelete() {
  const ok = await confirm({
    title: t('post.comment.deleteTitle'),
    description: t('post.comment.deleteDescription'),
    cancelText: t('common.cancel'),
    confirmText: t('common.delete'),
    variant: 'destructive',
  })
  if (!ok) return
  emit('delete', props.comment.id)
}


</script>

<template>
  <!-- Merged post type: render MergedPostCard instead -->
  <MergedPostCard
    v-if="isMergedPost"
    :comment="comment"
    :is-admin="usePermission(computed(() => ''), 'post').isOrgManager.value"
    @unmerge="$emit('unmerge', $event)"
  />

  <!-- Regular comment -->
  <div
    v-else
    class="flex min-w-0 flex-col gap-2"
    :class="depth ? 'py-3' : 'rounded-lg border border-border bg-card p-3 md:p-4'"
  >
    <div class="flex items-start" :class="depth ? 'gap-2' : 'gap-3'">
      <UserAvatar :author="comment.author" :size="depth ? 6 : 8" />

      <div class="min-w-0 flex-1">
        <div class="flex min-w-0 items-center gap-1.5 mb-2">
          <div class="flex min-w-0 flex-1 items-center gap-1.5">
            <span class="font-heading font-bold truncate min-w-0" :class="depth ? 'text-xs' : 'text-sm'" :title="authorName(comment.author)">
              {{ authorName(comment.author) }}
            </span>
            <span v-if="depth && replyToName" class="inline-flex min-w-0 items-center gap-1 text-xs text-muted-foreground" :title="$t('post.comment.replyTarget', { name: replyToName })">
              <Icon name="lucide:corner-down-right" size="12" class="shrink-0" aria-hidden="true" />
              <span class="sr-only">{{ $t('post.comment.replyTarget', { name: replyToName }) }}</span><span class="truncate" aria-hidden="true">@{{ replyToName }}</span>
            </span>
          </div>
          <span
            v-if="comment.author?.isAdmin"
            class="inline-flex items-center shrink-0 rounded-full bg-primary text-primary-foreground font-medium px-1.5 py-0.5 text-[10px]"
          >
            {{ $t('post.comment.adminBadge') }}
          </span>
          <span :class="depth ? 'text-[10px]' : 'text-xs'" class="shrink-0 whitespace-nowrap text-muted-foreground">
            {{ timeAgo(comment.createdAt) }}
          </span>
          <span v-if="comment.editedAt" class="hidden shrink-0 text-[10px] text-muted-foreground italic sm:inline">
            {{ $t('post.comment.edited') }}
          </span>

          <!-- Three-dot menu -->
          <DropdownMenu v-if="showMenu">
            <DropdownMenuTrigger as-child>
              <button class="shrink-0 p-1 rounded-md text-muted-foreground hover:text-foreground hover:bg-secondary/50 transition-colors">
                <Icon name="lucide:more-horizontal" :size="depth ? '14' : '16'" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" class="min-w-[120px]">
              <DropdownMenuItem v-if="canEdit" class="text-xs font-bold gap-2" @click="$emit('edit', comment.id)">
                <Icon name="lucide:pencil" size="14" />
                {{ $t('common.edit') }}
              </DropdownMenuItem>
              <DropdownMenuItem v-if="canDelete" class="text-xs font-bold gap-2 text-destructive" @click="handleDelete">
                <Icon name="lucide:trash-2" size="14" />
                {{ $t('common.delete') }}
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <!-- Edit mode -->
        <template v-if="isEditing">
          <CommentEditor
            :initial-content="comment.content"
            :placeholder="$t('post.comment.editPlaceholder')"
            :loading="submitting"
            @submit="$emit('editSubmit', comment.id, $event)"
            @cancel="$emit('editCancel')"
          />
        </template>

        <!-- Read mode -->
        <template v-else>
          <CommentContent :content="comment.content" />
          <div class="mt-2 flex items-center gap-3">
            <Button
              variant="subtle"
              size="xs"
              class="font-bold text-primary"
              :class="depth ? 'text-[11px]' : ''"
              @click="$emit('reply', comment.id)"
            >
              <Icon name="lucide:reply" :size="depth ? '12' : '14'" /> {{ $t('post.comment.reply') }}
            </Button>
            <Button
              variant="subtle"
              size="xs"
              class="font-bold"
              :class="[
                depth ? 'text-[11px]' : '',
                comment.hasLiked ? 'text-primary' : '',
              ]"
              @click="$emit('like', comment.id)"
            >
              <Icon name="lucide:thumbs-up" class="translate-y-[-1px]" :size="depth ? '12' : '14'" /> {{ comment.likeCount }}
            </Button>
          </div>
        </template>
      </div>
    </div>

    <!-- Reply editor for this top-level comment -->
    <div v-if="!depth && replyingTo === comment.id" class="ml-11">
      <CommentEditor
        :parent-id="comment.id"
        :reply-to-id="comment.id"
        :placeholder="$t('post.comment.replyPlaceholder')"
        :loading="submitting"
        @submit="$emit('replySubmit', $event)"
        @cancel="$emit('replyCancel')"
      />
    </div>

    <div v-if="replyTotal" class="min-w-0 rounded-md bg-secondary/40 px-2 py-2 md:ml-11 md:px-3">
      <div v-if="!repliesExpanded" class="space-y-1.5">
        <p v-for="reply in replyPreview" :key="reply.id" class="line-clamp-2 break-words text-sm">
          <span class="font-semibold text-primary">{{ authorName(reply.author) }}</span><span aria-hidden="true"> · </span>{{ generateExcerpt(reply.content) }}
        </p>
      </div>
      <button
        type="button"
        class="inline-flex min-h-9 items-center gap-1 text-sm font-semibold text-primary hover:underline"
        :aria-expanded="repliesExpanded"
        @click="repliesExpanded = !repliesExpanded"
      >
        {{ repliesExpanded ? $t('post.comment.collapseReplies') : $t('post.comment.openReplies', { count: replyTotal }) }}
        <Icon :name="repliesExpanded ? 'lucide:chevron-up' : 'lucide:chevron-right'" size="14" aria-hidden="true" />
      </button>
      <div v-if="repliesExpanded" class="divide-y divide-border border-t border-border">
        <template v-for="reply in comment.children" :key="reply.id">
          <CommentItem
            :comment="reply"
            :depth="(depth || 0) + 1"
            :reply-author-map="childReplyAuthorMap"
            :replying-to="replyingTo"
            :editing-id="editingId"
            :submitting="submitting"
            @reply="$emit('reply', $event)"
            @like="$emit('like', $event)"
            @reply-submit="$emit('replySubmit', $event)"
            @reply-cancel="$emit('replyCancel')"
            @edit="$emit('edit', $event)"
            @edit-submit="(id: string, content: string) => $emit('editSubmit', id, content)"
            @edit-cancel="$emit('editCancel')"
            @delete="$emit('delete', $event)"
            @load-more-children="$emit('loadMoreChildren', $event)"
          />

          <!-- Reply editor for this child comment -->
          <div v-if="replyingTo === reply.id" class="pl-2">
            <CommentEditor
              :parent-id="comment.id"
              :reply-to-id="reply.id"
              :placeholder="$t('post.comment.replyPlaceholder')"
              :loading="submitting"
              @submit="$emit('replySubmit', $event)"
              @cancel="$emit('replyCancel')"
            />
          </div>
        </template>

        <!-- Load more children -->
        <div v-if="hasMoreChildren" class="pt-1">
          <button
            class="text-xs font-bold text-muted-foreground hover:text-primary transition-colors"
            @click="$emit('loadMoreChildren', comment.id)"
          >
            {{ $t('post.comment.viewMoreReplies', { count: (comment.replyCount ?? 0) - (comment.children?.length ?? 0) }) }}
          </button>
        </div>
      </div>
    </div>

  </div>
</template>
