import { toast } from 'vue-sonner'

export function useTouhouAccount() {
  const site = useRuntimeConfig().public.touhouAccountSite
  const { signOut } = useAuth()
  const { t } = useI18n()

  function profileUrl(username?: string | null, hash = '') {
    if (!site) return undefined
    const path = username ? `/u/${encodeURIComponent(username)}` : '/profile.html'
    return new URL(path + hash, site).href
  }

  async function signOutEverywhere() {
    if (site) await $fetch('/api/v1/feedback/logout', { method: 'POST' })
    const { error } = await signOut()
    if (error) throw error
  }

  async function logout(localHome: string) {
    try {
      await signOutEverywhere()
      window.location.assign(site || localHome)
    }
    catch {
      toast.error(t('auth.errors.signOutFailed'))
    }
  }

  return { site, profileUrl, logout, signOutEverywhere }
}
