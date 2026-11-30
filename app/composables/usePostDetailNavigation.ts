import { useMediaQuery } from '@vueuse/core'

export function usePostDetailNavigation() {
  const isMobile = useMediaQuery('(max-width: 767.98px)')
  const localePath = useLocalePath()
  const store = usePostDetailStore()
  const showDetail = ref(false)
  const detailSlug = ref<string | null>(null)

  function openPostDetail(item: PostListItem) {
    if (isMobile.value) return navigateTo(localePath(`/p/${item.slug}`))

    store.prefill(item.slug, item)
    detailSlug.value = item.slug
    showDetail.value = true
  }

  return { showDetail, detailSlug, openPostDetail }
}
