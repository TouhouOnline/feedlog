<!--
  Brand mark (logo + wordmark) rendered in the default layout header.
-->
<template>
  <NuxtLink
    :to="localePath('/')"
    :aria-label="wordmarkBase ? '東方 Online' : undefined"
    class="flex items-center gap-1.5 md:gap-3 min-w-0"
  >
    <template v-if="wordmarkBase">
      <img
        :src="`${wordmarkBase}launcher-wordmark-light.png`"
        alt=""
        width="98"
        height="29"
        class="h-auto w-[98px] shrink-0 dark:hidden"
      >
      <img
        :src="`${wordmarkBase}launcher-wordmark-dark.png`"
        alt=""
        width="98"
        height="29"
        class="hidden h-auto w-[98px] shrink-0 dark:block"
      >
    </template>
    <template v-else>
      <img
        v-if="portal.logo"
        :src="portal.logo"
        :alt="portal.name"
        width="40"
        height="40"
        class="size-8 md:size-10 rounded-lg object-cover shrink-0"
      >
      <AppLogo v-else :size="32" class="md:size-10" />
      <span class="font-heading text-sm sm:text-xl md:text-2xl font-bold tracking-tight truncate">{{ portal.name }}</span>
    </template>
  </NuxtLink>
</template>

<script setup lang="ts">
const portal = usePortalOrg()
const localePath = useLocalePath()
const { site: accountSite } = useTouhouAccount()
const wordmarkBase = accountSite ? new URL('/assets/', accountSite).href : undefined
</script>
