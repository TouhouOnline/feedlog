<script setup lang="ts">
defineProps<{ name?: string | null }>()
</script>

<template>
  <span v-if="name" class="font-medium text-primary">[{{ name }}]{{ ' ' }}</span>
</template>
