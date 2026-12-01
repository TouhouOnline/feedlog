<script setup lang="ts">
defineProps<{ name?: string | null }>()
</script>

<template>
  <span v-if="name" class="whitespace-nowrap text-xs md:text-sm font-medium text-primary">[{{ name }}]{{ ' ' }}</span>
</template>
