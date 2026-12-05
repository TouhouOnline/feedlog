import '../../../app/assets/css/tailwind.css'
import * as Vue from 'vue'
import Editor from '../../../app/components/changelog/ChangelogEditor.vue'
import ThemedMdEditor from '../../../app/components/ThemedMdEditor.vue'
import ThemedMdPreview from '../../../app/components/ThemedMdPreview.vue'
import * as tabs from '../../../app/components/ui/tabs'
import messages from '../../../i18n/locales/zh.json'
import englishMessages from '../../../i18n/locales/en.json'
const theme = Vue.ref('light')
const t = (key: string, _params?: unknown, options?: { locale?: string }) => key.split('.').reduce((value: any, segment) => value?.[segment], options?.locale === 'en' ? englishMessages : messages) ?? key
const original = '## 游戏\n\n1. 东方灵异传 / th01\n    1. 恢复原版过场\n    2. 修复开球轨迹和传送后掉球的问题\n\n## 界面\n\n1. 调整手机设置入口\n'
const record = { id: 'fixture', status: 'draft', slug: 'fixture', content: original, contentEn: null, categories: [], cover: null, publishedAt: null }
const requests: any[] = []
Object.assign(globalThis, { ...Vue, useEditorTheme: () => theme, useI18n: () => ({ t }), useLocalePath: () => (path: string) => path,
  useUploadImg: () => ({ onUploadImg: () => {} }), useConfirmDialog: () => ({ confirm: async () => true }),
  useRouter: () => ({ beforeEach: () => () => {} }), navigateTo: () => {},
  useApiFetch: async (path: string, options?: any) => { requests.push({ path, ...options }); if(options?.body) Object.assign(record, options.body); return { ...record } },
})
const app = Vue.createApp({ render: () => Vue.h(Vue.Suspense, {}, { default: () => Vue.h(Editor, { changelogId: location.search.includes('edit') ? 'fixture' : undefined }) }) })
app.config.globalProperties.$t = t
app.component('ClientOnly', { template: '<slot />' })
app.component('NuxtLink', { props: ['to'], template: '<a :href="to"><slot /></a>' })
app.component('Icon', { props: ['name'], template: '<span :data-icon="name" style="display:inline-block;width:18px;height:18px"></span>' })
app.component('ChangelogAiModal', { template: '<span />' })
app.component('ThemedMdEditor', ThemedMdEditor)
app.component('ThemedMdPreview', ThemedMdPreview)
for(const [name, component] of Object.entries(tabs)) app.component(name, component)
app.mount('#app')
Object.assign(window, { fixture: { record, requests, original, theme } })
