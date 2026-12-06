export const CHANGELOG_DRAFT_CONTENT = `请先阅读以下写稿要求，并在协作开始前删除本草稿的全部预填内容。

1. 正文通常分为「游戏」「界面」。有内部测试内容时，可在文末增加「内部测试游戏」分栏，均使用二级标题，不另写文章标题。
2. 使用有序列表。游戏按「作品名 / thxx」分项。只有一项改动时，在作品名下空一行，缩进四个空格写正文，不加二级编号。多项改动使用缩进四个空格的二级有序列表。跨作品改动单独列项，通用页面、设置和安装提示放在「界面」。
3. 写明实际变化，句子简短、自然。保留必要信息，避免宣传用语和重复解释。
4. 先保存中文草稿，交给维护者修改。维护者明确要求发布后，重新读取最新版中文，逐字保留中文正文，再按其语气和表达翻译英文，并发布中英文。中文界面显示中文，其他语言显示英文。缺少英文正文不能发布。

格式示例（没有内部测试内容时，删去「内部测试游戏」分栏）：

## 游戏

1. 单项改动的作品名 / thxx

    一项改动

2. 多项改动的作品名 / thxx
    1. 第一项改动
    2. 第二项改动
3. 适用于多个作品的改动

## 界面

1. 第一项改动
2. 第二项改动

## 内部测试游戏

1. 内部测试作品名 / thxx
    1. 第一项改动
    2. 第二项改动
`

/** Old public entries may predate translations. New publications require English. */
export function changelogContent(entry: { content: string; contentEn?: string | null }, locale: string) {
  return locale.startsWith('zh') ? entry.content : entry.contentEn?.trim() ? entry.contentEn : entry.content
}
