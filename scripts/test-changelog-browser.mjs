import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'
import { strict as assert } from 'node:assert'
import { resolve } from 'node:path'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
const require = createRequire(import.meta.url)
const nuxtRequire = createRequire(require.resolve('nuxt/package.json'))
const builderRequire = createRequire(nuxtRequire.resolve('@nuxt/vite-builder'))
const { createServer } = await import(pathToFileURL(builderRequire.resolve('vite')).href)
const { default: vue } = await import(pathToFileURL(builderRequire.resolve('@vitejs/plugin-vue')).href)
const tailwindRequire = createRequire(import.meta.resolve('@nuxtjs/tailwindcss'))
const { default: tailwindcss } = await import(pathToFileURL(tailwindRequire.resolve('@tailwindcss/vite')).href)
const root = resolve(import.meta.dirname, '..')
const server = await createServer({ root, configFile: false, plugins: [vue(), tailwindcss()], optimizeDeps: { noDiscovery: true, include: ['cropperjs', 'vue', 'reka-ui', '@vueuse/core', 'class-variance-authority', 'clsx', 'tailwind-merge', 'diff', '@codemirror/state', '@codemirror/view', '@codemirror/commands', '@codemirror/lang-markdown', '@codemirror/language', 'markdown-it-sub', 'markdown-it-sup', 'markdown-it', 'sanitize-html', 'dompurify', 'lucide-vue-next', '@tiptap/vue-3', '@tiptap/core', '@tiptap/pm/state', '@tiptap/pm/view', '@tiptap/pm/history', '@tiptap/extensions', '@tiptap/markdown', '@tiptap/starter-kit', '@tiptap/extension-code', '@tiptap/extension-code-block', '@tiptap/extension-image', '@tiptap/extension-link', '@tiptap/extension-table', '@tiptap/extension-list'] }, resolve: { alias: { '@': `${root}/app`, '~': `${root}/app`, '~~': root, vue: nuxtRequire.resolve('vue/dist/vue.esm-bundler.js') }, dedupe: ['vue'] }, server: { host: '127.0.0.1', port: 0 } })
await server.listen()
const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROMIUM_PATH || undefined })
const page = await browser.newPage()
const failures = []
page.on('pageerror', error => failures.push(error.message))
const out = process.env.CHANGELOG_SCREENSHOTS
if (out) await mkdir(out, {recursive:true})
try {
  for (const [width,mode] of [[1280,'new'],[390,'new'],[1280,'edit'],[390,'edit']]) {
    await page.setViewportSize({width,height:900})
    await page.goto(`${server.resolvedUrls.local[0]}tests/fixtures/changelog/index.html?${mode}`, {waitUntil:'domcontentloaded',timeout:120000})
    await page.locator('.tiptap').waitFor({timeout:90000})
    assert.equal(await page.locator('input[maxlength="70"]').count(),0)
    if (mode === 'new') {
      assert.match(await page.locator('.tiptap').innerText(),/请先阅读以下写稿要求/)
      assert.match(await page.locator('.tiptap').innerText(),/作品名 \/ thxx/)
      await page.getByRole('button',{name:'保存',exact:true}).click()
      assert.equal(await page.evaluate(() => 'title' in window.fixture.requests.find(r=>r.method==='POST').body),false)
    } else {
      assert.equal(await page.locator('.tiptap').innerText().then(t=>t.includes('请先阅读以下写稿要求')),false)
      await page.getByRole('tab',{name:'英文',exact:true}).click()
      await page.locator('.tiptap').fill('English translation')
      await page.getByRole('button',{name:'保存',exact:true}).click()
      assert.equal(await page.evaluate(() => window.fixture.record.content),await page.evaluate(() => window.fixture.original))
      assert.equal(await page.evaluate(() => window.fixture.record.contentEn),'English translation')
      await page.getByRole('tab',{name:'中文',exact:true}).click()
      await page.locator('.tiptap').getByText('修复开球轨迹和传送后掉球的问题').waitFor()
    }
    if(out) for(const theme of ['light','dark']) {
      await page.evaluate(theme=>{window.fixture.theme.value=theme;document.documentElement.classList.toggle('dark',theme==='dark')},theme)
      await page.waitForTimeout(300)
      await page.screenshot({path:resolve(out,`${mode}-${width}-${theme}.png`),fullPage:true})
    }
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false)
  }
  assert.deepEqual(failures,[])
  console.log('PASS changelog editor: prefilled new drafts, no title, Chinese/English isolation, desktop and mobile')
} finally {await browser.close();await server.close()}
