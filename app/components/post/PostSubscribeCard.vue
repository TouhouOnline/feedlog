<script setup lang="ts">
// Subscription state comes from the post detail response (props); this button
// only writes. Subscribe = POST, unsubscribe = DELETE.
const props = defineProps<{ postId: string; subscribed: boolean }>()
const emit = defineEmits<{ 'update:subscribed': [boolean] }>()

const isSubscribed = ref(props.subscribed)
const pending = ref(false)
watchEffect(() => { isSubscribed.value = props.subscribed })

async function toggle() {
  if (pending.value) return
  pending.value = true
  const next = !isSubscribed.value
  try {
    await useApiFetch(`/api/posts/${props.postId}/subscription`, { method: next ? 'POST' : 'DELETE' })
    isSubscribed.value = next
    emit('update:subscribed', next)
  }
  finally {
    pending.value = false
  }
}
</script>

<template>
  <Button
    variant="outline"
    class="w-full text-primary"
    :disabled="pending"
    @click="toggle"
  >
    <Icon :name="isSubscribed ? 'lucide:bell-off' : 'lucide:bell'" size="18" />
    {{ isSubscribed ? $t('post.subscribe.unsubscribe') : $t('post.subscribe.subscribe') }}
  </Button>
</template>
