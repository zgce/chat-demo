# 会话轮次导航（Turn Nav）实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 在会话页右侧加入「会话轮次」导航：收起态是一条位于视口右侧、垂直居中的极简刻度轨道；悬停或键盘聚焦时展开为卡片，逐行列出本会话每轮的用户提问；当前轮次高亮，点击任意行平滑滚动到该轮提问。

**Architecture:** 纯展示层改造，不碰 store 结构、IndexedDB schema、请求协议。轮次从 `getVisibleMessages(session)` 的可见消息派生（每条用户消息 = 一轮，其后的回答消息归入该轮）；给 `UserMessage` 根节点加 `data-turn-anchor={message.id}` 作为滚动锚点；`MessageList` 复用既有滚动容器监听来计算「当前轮次」并处理跳转；新增 `TurnNav` 组件只负责渲染与展开交互。

**Tech Stack:** React 18.3 + TypeScript(strict) + rspack + lightningcss + CSS Modules + zustand + 现有 i18n 工具。

**Spec:** 用户需求（m00003 + 截图）：改造当前目录下的会话界面，增加截图红框中的「会话轮次」显示能力。截图形态：窗口右侧垂直居中的圆角卡片，行高约 30px、13px 文字，行尾一条短横线，当前轮文字为品牌蓝。

---

## Global Constraints

- 不新增运行时依赖，不引入测试框架（仓库本来就没有）。
- 新增文案必须同时写入 `src/i18n/zh.ts` 与 `src/i18n/en.ts`；`en.ts` 用 `satisfies Record<keyof typeof zh, string>` 约束，漏 key 会让 `npm run type` 失败。
- 只用现有 CSS 变量（`--dsw-alias-*`、`--dsw-font-*`、`--ds-*`），不写死颜色；浅色/深色（`[data-ds-dark-theme]`）都必须正确。
- 代码注释用中文，风格与现有文件一致（职责级 JSDoc）。
- 移动端（`useIsMobile`，< 768px）不渲染；`@media (hover: none)` 的设备也不显示。
- 不修改消息存储结构、不写 IndexedDB 迁移、不改分支/版本逻辑。
- oxlint 规则注意：`import/no-default-export` 为 error（组件用具名导出）、`curly: all`（分支必须带花括号）、`no-console`、`react/exhaustive-deps` 为 error（ref、setState、模块函数不计入依赖，照抄本计划的写法即可，不要加 eslint-disable）。
- 验收门槛：`npm run type`、`npm run lint`、`npm run build` 全绿，且浏览器验收脚本断言全过（见 Task 5）。

## Review Focus（评审重点）

1. **0 / 1 轮会话**：导航必须完全不渲染，不能留下空白块或报错。
2. **只有附件的提问**：行内显示「N 个附件」，不能是空白行；文字可能为空串。
3. **编辑提问 / 切换回答版本**：轮次列表必须按可见路径重建（`getVisibleMessages` 的结果），`data-turn-anchor` 与高亮不得指向已不在可见路径的消息。
4. **流式生成 + 追加新提问**：滚到底时高亮始终是最后一轮，自动跟随底部不被打断；点开历史轮次后继续生成，视口不得被拉回底部（依赖 `stickyRef`）。
5. **遮挡与断点**：搜索面板（右侧 390px flex 面板）打开时导航让位；30+ 轮的会话列表在卡片内部滚动，不撑破屏幕；不与输入框、滚动条重叠。

## 文件结构

| 路径 | 动作 | 职责 |
| --- | --- | --- |
| `src/services/chat/turns.ts` | 新增 | 轮次派生 `buildTurns`、当前轮次定位 `findActiveTurnId` |
| `src/components/messages/TurnNav.tsx` | 新增 | 渲染刻度轨道 / 展开卡片，行点击回调 |
| `src/components/messages/TurnNav.module.css` | 新增 | 收起与展开形态、高亮、深浅色 |
| `src/components/messages/UserMessage.tsx` | 修改 | 根节点加 `data-turn-anchor` |
| `src/components/messages/MessageList.tsx` | 修改 | 轮次 memo、当前轮次跟踪、跳转、按条件渲染 |
| `src/i18n/zh.ts`、`src/i18n/en.ts` | 修改 | 3 个文案 key |
| `docs/superpowers/plans/2026-12-01-conversation-turn-nav.md` | 新增 | 本计划 |

不新增测试文件：仓库没有测试运行器，验证靠类型检查、lint、构建与浏览器脚本。

---

### Task 1: 轮次派生与当前轮次定位（纯函数）

**Files:**
- Create: `src/services/chat/turns.ts`

**Interfaces:**
- Produces:
  - `type ConversationTurn = { id: string; text: string; fileCount: number }`
  - `buildTurns(messages: readonly Message[]): ConversationTurn[]`
  - `findActiveTurnId(scroll: HTMLElement, anchors: readonly HTMLElement[], marker?: number): string | null`

- [ ] **Step 1: 写服务**

  `buildTurns`：遍历消息，`role === 'user'` 时开新轮次；`text` = `content.replace(/\s+/g, ' ').trim()`；`fileCount` = `files.length`；开头没有对应用户消息的回答直接忽略（不产生轮次）。回答消息不生成轮次。

  `findActiveTurnId`：`anchors` 按 DOM 顺序；若 `scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight <= 1`（到底）返回最后一个锚点的 `dataset.turnAnchor`；否则以锚点相对滚动容器顶部的距离 `<= marker`（默认 `96`；实现后按最终评审判定为不安全并调整为 `104`，见文末「实施偏差」）取最后一个命中的锚点，一个都没命中时返回第一个锚点，`anchors` 为空返回 `null`。

- [ ] **Step 2: 类型检查**

  Run: `npm run type`
  Expected: 无错误。若报 `Message` 类型未使用等，删除多余 import。

- [ ] **Step 3: lint**

  Run: `npm run lint`
  Expected: 无 warning / error。

- [ ] **Step 4: 提交**

  ```bash
  git add src/services/chat/turns.ts
  git commit -m "feat(turn-nav): derive conversation turns and active turn"
  ```

### Task 2: 给用户消息加滚动锚点

**Files:**
- Modify: `src/components/messages/UserMessage.tsx`（根节点 `<div className={clsx(styles.container, isFirst && styles.isFirst)}>` 处）

**Interfaces:**
- Consumes: `message.id`（既有）
- Produces: DOM 属性 `data-turn-anchor="<message.id>"`，供 `TurnNav` 跳转与 `findActiveTurnId` 读取

- [ ] **Step 1: 加属性**

  第 65 行根节点 `<div className={clsx(styles.container, isFirst && styles.isFirst)}>` 增加 `data-turn-anchor={message.id}`。该组件是 `memo` 的，静态属性不影响渲染逻辑；不要为此新增 prop。

- [ ] **Step 2: 确认没有重复 id**

  `id` 由 `createId` 生成、全局唯一；`content.querySelectorAll('[data-turn-anchor]')` 只会命中可见路径上的用户消息（不可见分支不渲染）。

- [ ] **Step 3: 类型检查与 lint**

  Run: `npm run type && npm run lint`
  Expected: 均通过。

- [ ] **Step 4: 提交**

  ```bash
  git add src/components/messages/UserMessage.tsx
  git commit -m "feat(turn-nav): anchor user messages for turn navigation"
  ```

### Task 3: TurnNav 组件、样式与文案

**Files:**
- Create: `src/components/messages/TurnNav.tsx`
- Create: `src/components/messages/TurnNav.module.css`
- Modify: `src/i18n/zh.ts`（追加 3 个 key）
- Modify: `src/i18n/en.ts`（同 3 个 key）

**Interfaces:**
- Consumes: `ConversationTurn`、`useTranslate`
- Produces: `TurnNav({ turns, activeId, onJump }: { turns: readonly ConversationTurn[]; activeId: string | null; onJump: (turnId: string) => void })`

- [ ] **Step 1: 文案**

  `zh.ts`：
  - `turnNavLabel: '会话轮次'`
  - `turnNavAttachments: '{count} 个附件'`
  - `turnNavEmpty: '（无文字内容）'`

  `en.ts`：
  - `turnNavLabel: 'Conversation turns'`
  - `turnNavAttachments: '{count} attachments'`
  - `turnNavEmpty: '(no text)'`

  `translate` 已支持 `{name}` 占位（`src/i18n/index.ts` 的 `createTranslate`），`{count}` 直接可用。

- [ ] **Step 2: 组件**

  `turns.length < 2` 时返回 `null`（0 轮与 1 轮不渲染）。外层 `<nav aria-label={t('turnNavLabel')}>`，内部 `<ol>`，每个 `<li>` 一个 `<button type="button">`：
  - 文案 `label = turn.text || (turn.fileCount > 0 ? t('turnNavAttachments', { count: turn.fileCount }) : t('turnNavEmpty'))`
  - `title={label}`，文字用 CSS 单行省略
  - `aria-current={turn.id === activeId ? 'true' : undefined}`
  - `className={clsx(styles.entry, turn.id === activeId && styles.active)}`
  - `onClick` 里先 `onJump(turn.id)` 再 `event.currentTarget.blur()`（点完后焦点移走，卡片自动收起；鼠标仍悬停时保持展开）

- [ ] **Step 3: 样式（关键声明）**

  ```css
  .nav {
    position: fixed; top: 50%; right: 16px; z-index: 500;
    box-sizing: border-box; display: flex; flex-direction: column;
    width: 24px; max-height: min(60vh, 480px); padding: 6px;
    border-radius: 12px; transform: translateY(-50%); overflow: hidden;
    transition: width var(--ds-transition-duration) var(--ds-ease-in-out);
  }
  .nav:hover, .nav:focus-within {
    width: 260px; overflow-y: auto;
    background: var(--dsw-alias-bg-layer-2);
    border: 1px solid var(--dsw-alias-border-l2);
    box-shadow: var(--dsw-shadow-lv3);
  }
  .list { display: flex; flex-direction: column; gap: 2px; margin: 0; padding: 0; list-style: none; }
  .entry {
    display: flex; align-items: center; gap: 8px; width: 100%; min-width: 0;
    padding: 4px 6px; border: 0; border-radius: 6px; background: transparent;
    cursor: pointer; text-align: left; font: inherit;
  }
  /* 收起态：宽度 24px - 左右 padding 12px = 12px，刚好只放得下刻度 */
  .nav:not(:hover):not(:focus-within) .entry { justify-content: center; padding: 4px 0; }
  .nav:not(:hover):not(:focus-within) .text { display: none; }
  .entry:hover { background: var(--dsw-alias-interactive-bg-hover); }
  .text {
    flex: 1; min-width: 0; overflow: hidden; white-space: nowrap; text-overflow: ellipsis;
    font-size: 13px; line-height: 20px; color: var(--dsw-alias-label-secondary);
  }
  .tick { flex: 0 0 12px; height: 2px; border-radius: 1px; background: var(--dsw-alias-border-l3); }
  .active .text { color: var(--dsw-alias-brand-text); }
  .active .tick { background: var(--dsw-alias-brand-text); }
  @media (hover: none) { .nav { display: none; } }
  ```

  收起态整条轨道宽 24px、内容区只剩 12px，每个按钮就是「一小段横线」，与截图里行尾的短线形态一致；展开后变成「文字 + 短线」的卡片行。

- [ ] **Step 4: 类型检查与 lint**

  Run: `npm run type && npm run lint`
  Expected: 均通过。`en.ts` 若报缺 key，按 `zh.ts` 原样补齐。

- [ ] **Step 5: 提交**

  ```bash
  git add src/components/messages/TurnNav.tsx src/components/messages/TurnNav.module.css src/i18n
  git commit -m "feat(turn-nav): add conversation turn navigation component"
  ```

### Task 4: 接入 MessageList（高亮、跳转、渲染条件）

**Files:**
- Modify: `src/components/messages/MessageList.tsx`

**Interfaces:**
- Consumes: `buildTurns`、`findActiveTurnId`、`TurnNav`、`useSearchPanel`、既有 `scrollRef` / `contentRef` / `stickyRef`
- Produces: 会话页上的轮次导航交互

- [ ] **Step 1: 派生轮次与状态**

  `messages` 之后：

  ```ts
  const turns = useMemo(() => buildTurns(messages), [messages])
  const turnsRef = useRef(turns)
  turnsRef.current = turns
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null)
  ```

  组件顶部订阅搜索面板是否打开：`const searchOpen = useSearchPanel((state) => state.entry !== null)`。

- [ ] **Step 2: 当前轮次跟踪**

  在既有滚动监听里做：约 124–141 行的 `useLayoutEffect` 内部定义 `onScroll` 并挂到 `el`（即 `scrollRef.current`，桌面是 `.container`、移动端是 `.scroll`），依赖为 `[isMobile, scrollToBottom]`。紧跟 sticky 判定之后执行：

  ```ts
  const anchors = contentRef.current?.querySelectorAll<HTMLElement>('[data-turn-anchor]')
  setActiveTurnId(findActiveTurnId(el, anchors ? [...anchors] : []))
  ```

  同一个 effect 末尾（`addEventListener` 之前）再同步一次（挂载、切换会话、`isMobile` 变化时立即给出高亮）。只在值变化时 setState 交给 React 的等价比较即可，无需手动比较。

  依赖不要改：`contentRef` 是 ref、`setActiveTurnId` 是 setState、`findActiveTurnId` 是模块函数，都不需要进依赖数组，否则会被 `react/exhaustive-deps` 逼着加 `turns` 并导致频繁解绑。

- [ ] **Step 3: 跳转**

  ```ts
  const TURN_SCROLL_OFFSET = 96

  const jumpToTurn = useCallback((turnId: string) => {
    const scroll = scrollRef.current
    const content = contentRef.current
    if (!scroll || !content) return
    const anchor = content.querySelector<HTMLElement>(`[data-turn-anchor="${CSS.escape(turnId)}"]`)
    if (!anchor) return
    // 跳到最后一轮时恢复「跟随底部」，跳历史轮次则停止跟随
    stickyRef.current = turnId === turnsRef.current.at(-1)?.id
    setActiveTurnId(turnId)
    const delta = anchor.getBoundingClientRect().top - scroll.getBoundingClientRect().top
    scroll.scrollTo({
      top: Math.max(0, scroll.scrollTop + delta - TURN_SCROLL_OFFSET),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }, [])
  ```

  不要手工改 `scrollTopRef`：平滑滚动的 scroll 事件会自然更新它，向上跳时既有逻辑会关闭 sticky。

- [ ] **Step 4: 渲染**

  在 `{footer}` 之后、`.container` 内部：

  ```tsx
  {!isMobile && !searchOpen ? (
    <TurnNav turns={turns} activeId={activeTurnId} onJump={jumpToTurn} />
  ) : null}
  ```

  `position: fixed` 的导航不受 `.frame { overflow: hidden }` 裁剪（祖先无 transform/filter）。

- [ ] **Step 5: 手动冒烟**

  Run: `npm run dev`，浏览器打开 `http://localhost:8090`，发 2–3 轮：导航出现、悬停展开、点击跳转、滚到底高亮最后一轮、600px 宽度隐藏、搜索面板打开隐藏。

- [ ] **Step 6: 类型检查与 lint**

  Run: `npm run type && npm run lint`
  Expected: 均通过。

- [ ] **Step 7: 提交**

  ```bash
  git add src/components/messages/MessageList.tsx
  git commit -m "feat(turn-nav): wire turn navigation into message list"
  ```

### Task 5: 端到端验收与交付

**Files:**
- 临时脚本（不提交）：`/tmp/turn-nav-verify/verify.mjs`、截图

- [ ] **Step 1: 构建**

  Run: `npm run build`
  Expected: 成功，无新增 warning。

- [ ] **Step 2: 装临时验收环境（仓库外）**

  ```bash
  mkdir -p /tmp/turn-nav-verify && cd /tmp/turn-nav-verify
  PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD=1 npm i playwright
  ```

  `playwright` 用 `executablePath: '/usr/bin/google-chrome'` 启动，不下载浏览器。

- [ ] **Step 3: 起 dev server**

  Run（后台任务）：`npm run dev`，等 `http://localhost:8090` 返回 200。

- [ ] **Step 4: 验收脚本**

  脚本流程：
  1. 打开页面，`localStorage.setItem('chat-demo:api-key', 'sk-test')` 避免 API Key 弹窗；先等应用初始化好 DB。
  2. `page.evaluate` 往 IndexedDB `chat-demo` 的 `sessions` + `sessionSummaries` 写入一个含 5 轮问答的会话（`rootMessageId` 缺省，线性），刷新。
  3. 切到该会话，断言：`.nav` 存在、宽度 ≤ 24、行数 = 5。
  4. 悬停 `.nav`：宽度 ≥ 200；截图 `/tmp/turn-nav-verify/expanded.png`。
  5. 点第 2 行：断言第 2 行有 `aria-current="true"` 且列表滚动位置发生变化；截图 `jumped.png`。
  6. `scrollTo(bottom)`：断言最后一行高亮。
  7. 视口改 700×900：断言 `.nav` 不存在。
  8. 用 `read_image` 检查截图：深浅色、文字省略、高亮色、无遮挡。

- [ ] **Step 5: 手测清单**

  - [ ] 1 轮会话不显示导航；空会话（欢迎页）不显示。
  - [ ] 只有附件的提问显示「N 个附件」。
  - [ ] 编辑一条历史提问后，导航行数/文字随之更新，旧锚点不再高亮。
  - [ ] 切换回答版本列表头不漂移。
  - [ ] 深色模式下卡片底色、边框、蓝字对比度正常。
  - [ ] 长会话（30+ 轮）卡片内部滚动，不撑出屏幕；hover 时聊天区滚动条不被遮挡。

- [ ] **Step 6: 收尾**

  `git status` 确认只改了源码与计划文档，`/tmp` 下的脚本和截图未进入仓库。把截图链接与验收结果回报给用户。

---

## 待评审确认的取舍

1. **展开方式**：默认「收起态刻度线 + 悬停/聚焦展开卡片」（贴近截图与 DeepSeek 行为）；备选是常驻展开卡片（更易发现，但会一直压住正文右缘）。
2. **移动端**：默认隐藏；如需要，可改成底部浮动的极简指示器（工作量另计）。
3. **是否显示轮次序号 / 回到最新按钮**：默认都不加，只保留截图里的「提问摘要 + 短线」形态。
4. **提交粒度**：默认每个 Task 一个 commit；如需最后一次性提交请告知。

## 实施偏差（最终评审修复，2026-12-02）

- `TOP_MARKER = 96` 在实现后被最终评审判定为不安全：`scrollTo` 会把 `scrollTop` 取整到整数 CSS px，分数布局（图片、公式、非整数行高）下跳转落点可能是 96.x，`<= 96` 判定不成立，点击后高亮会回退到上一轮。实现在提交 `66c5be6` 中把 `TOP_MARKER` 调整为 **104**，跳转落点 `TURN_SCROLL_OFFSET` 仍为 96；`src/services/chat/turns.ts` 的 JSDoc 已同步说明原因。其余任务、接口与验收标准不变。
- 浏览器验收最终 16 项全过，新增「第 2 轮锚点落地 96.4px 时仍高亮第 2 轮」的分数布局回归项。
