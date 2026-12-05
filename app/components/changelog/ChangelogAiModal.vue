<script setup lang="ts">

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  apply: [result: ChangelogAiResult]
  close: []
}>()

const selectedFeedbackIds = ref<string[]>([])
const selectedFeedback = ref<{ id: string; title: string }[]>([])
const changeContent = ref('')
const generating = ref(false)
const error = ref('')
const attempted = ref(false)
const showPickerModal = ref(false)

const { t } = useI18n()

function removeFeedback(id: string) {
  selectedFeedbackIds.value = selectedFeedbackIds.value.filter(i => i !== id)
  selectedFeedback.value = selectedFeedback.value.filter(i => i.id !== id)
}

function handlePickerConfirm(items: { id: string; title: string }[]) {
  selectedFeedback.value = items
  selectedFeedbackIds.value = items.map(i => i.id)
  showPickerModal.value = false
}

async function handleGenerateAndApply() {
  attempted.value = true
  if (selectedFeedbackIds.value.length === 0 && !changeContent.value.trim()) {
    return
  }
  error.value = ''
  generating.value = true

  try {
    const result = await useApiFetch<ChangelogAiResult>('/api/admin/changelogs/ai/generate', {
      method: 'POST',
      body: {
        feedbackIds: selectedFeedbackIds.value,
        changeContent: changeContent.value.trim(),
      },
    })
    emit('apply', result)
  } catch (e: any) {
    error.value = e?.data?.message || t('changelog.ai.generateFailed')
  } finally {
    generating.value = false
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 bg-black/45 p-4 sm:p-6 flex items-center justify-center backdrop-blur-sm"
      @click.self="emit('close')"
    >
      <div class="w-full max-w-2xl rounded-lg border border-border bg-card shadow-xl">
        <div class="flex items-center justify-between border-b border-border p-5">
          <div>
            <h3 class="font-heading text-lg font-bold">{{ $t('changelog.ai.title') }}</h3>
            <p class="text-xs text-muted-foreground mt-0.5">{{ $t('changelog.ai.subtitle') }}</p>
          </div>
          <button
            type="button"
            class="w-8 h-8 flex items-center justify-center rounded-full hover:bg-secondary transition-colors text-muted-foreground hover:text-primary"
            @click="emit('close')"
          >
            <Icon name="lucide:x" size="20" />
          </button>
        </div>

        <div class="p-6 flex flex-col gap-6">

          <!-- 1. Select Feedback -->
          <section>
            <div class="mb-3 flex items-center justify-between">
              <h4 class="text-sm font-semibold text-foreground">
                {{ $t('changelog.ai.selectFeedback') }} <span class="text-xs font-normal text-muted-foreground">{{ $t('changelog.ai.optional') }}</span>
              </h4>
              <button
                type="button"
                class="inline-flex h-7 items-center gap-1.5 rounded-md border border-primary/20 bg-primary/5 px-2.5 text-xs font-medium text-primary hover:bg-primary/10 transition-colors"
                :title="$t('changelog.ai.pickTooltip')"
                @click="showPickerModal = true"
              >
                <Icon name="lucide:search" size="14" />
                {{ $t('changelog.ai.pickFeedback') }}
              </button>
            </div>

            <div class="flex flex-col gap-3">
              <!-- Selected Pills -->
              <div v-if="selectedFeedback.length > 0" class="flex flex-wrap items-center gap-2">
                <div
                  v-for="item in selectedFeedback"
                  :key="item.id"
                  class="inline-flex h-7 items-center gap-1.5 rounded-full border border-border bg-muted/30 pl-3 pr-1.5 text-xs font-medium text-foreground"
                >
                  <span class="max-w-[200px] truncate">{{ item.title }}</span>
                  <div class="flex items-center ml-0.5 gap-0.5">
                    <button
                      type="button"
                      class="flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
                      :title="$t('changelog.ai.remove')"
                      @click="removeFeedback(item.id)"
                    >
                      <Icon name="lucide:x" size="14" />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <!-- 3. Change Content -->
          <section>
            <div class="mb-3 flex items-center justify-between">
              <h4 class="text-sm font-semibold text-foreground">
                {{ $t('changelog.ai.describeUpdates') }} <span class="text-xs font-normal text-muted-foreground">{{ $t('changelog.ai.optional') }}</span>
              </h4>
            </div>
            <div class="relative">
              <textarea
                v-model="changeContent"
                maxlength="2000"
                :placeholder="$t('changelog.ai.describePlaceholder')"
                class="h-[120px] w-full resize-none rounded-lg border border-border bg-background p-3 pb-8 text-sm outline-none transition-colors focus:border-primary focus:ring-1 focus:ring-primary/30"
              />
              <div class="absolute bottom-2 right-3 text-[11px] text-muted-foreground/70 pointer-events-none">
                {{ changeContent.length }} / 2000
              </div>
            </div>
            <p v-if="attempted && selectedFeedbackIds.length === 0 && !changeContent.trim()" class="mt-2 text-xs font-medium text-amber-600 dark:text-amber-500 flex items-center gap-1.5">
              <Icon name="lucide:alert-circle" size="14" />
              {{ $t('changelog.ai.provideOne') }}
            </p>
          </section>

          <!-- Error -->
          <div v-if="error" class="px-4 py-3 rounded-lg bg-destructive/10 text-destructive text-sm border border-destructive/20">
            {{ error }}
          </div>
        </div>

        <div class="flex justify-end gap-2 border-t border-border p-5">
          <button
            type="button"
            class="rounded-md border border-border px-4 py-2 text-sm font-semibold text-muted-foreground hover:bg-muted/50 hover:text-foreground transition-colors"
            @click="emit('close')"
          >
            {{ $t('common.cancel') }}
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1.5 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            :disabled="generating || (selectedFeedbackIds.length === 0 && !changeContent.trim())"
            @click="handleGenerateAndApply"
          >
            <Icon v-if="generating" name="lucide:loader-2" size="14" class="animate-spin" />
            <Icon v-else name="lucide:wand-2" size="14" />
            {{ generating ? $t('changelog.ai.generating') : $t('changelog.ai.generate') }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>

  <ChangelogFeedbackPickerModal
    v-model:open="showPickerModal"
    :initial-selected-ids="selectedFeedbackIds"
    @confirm="handlePickerConfirm"
  />
</template>
