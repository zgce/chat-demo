import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { useIsMobile } from '../../app/viewport.js'
import {
  buildMessageVersions,
  getVisibleMessages,
  type MessageVersions,
} from '../../services/chat/branches.js'
import { selectMessageVersion } from '../../services/chat/store.js'
import { buildTurns, findActiveTurnId } from '../../services/chat/turns.js'
import type { Session } from '../../services/chat/types.js'
import { closeSearchPanel, useSearchPanel } from '../search/searchPanelState.js'
import { AssistantMessage } from './AssistantMessage.js'
import { ScrollToBottomContext } from './scrollContext.js'
import { TurnNav } from './TurnNav.js'
import { UserMessage } from './UserMessage.js'
import type { Message } from '../../services/chat/types.js'

/**
 * 会话共用可重试的附件上传失败入口，覆盖当前提问与历史消息中的附件。
 * 点击后按失败的回答重新补传附件并请求。
 */
const getUploadRetryId = (messages: Message[], streaming: boolean) => {
  const last = messages.at(-1)
  return !streaming &&
    last?.role === 'assistant' &&
    last.status === 'error' &&
    last.error?.kind === 'upload' &&
    last.error.retryable
    ? last.id
    : null
}
import styles from './MessageList.module.css'

/** 距底部小于该值时视为在底部，流式内容增长时跟随 */
const STICKY_THRESHOLD = 40
/** 跳转后锚点与滚动容器顶部之间的留白；顶部 header 在容器之外，不参与该偏移。 */
const TURN_SCROLL_OFFSET = 96
const EMPTY_VERSIONS: MessageVersions = { ids: [], index: -1 }

export const MessageList = ({
  session,
  streaming,
  footer,
}: {
  session: Session
  streaming: boolean
  footer: React.ReactNode
}) => {
  const isMobile = useIsMobile()
  // 右侧搜索结果面板与轮次导航占用同一条右侧边，面板打开时导航让位。
  const searchOpen = useSearchPanel((state) => state.entry !== null)
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const stickyRef = useRef(true)
  const scrollTopRef = useRef(0)
  const restoreScrollRef = useRef<{ messageId: string; top: number } | null>(null)
  const messages = getVisibleMessages(session)
  const turns = useMemo(() => buildTurns(messages), [messages])
  const turnsRef = useRef(turns)
  turnsRef.current = turns
  const [activeTurnId, setActiveTurnId] = useState<string | null>(null)
  const [previousVersions, setPreviousVersions] = useState(() =>
    buildMessageVersions(session, new Map())
  )
  const versions = useMemo(
    () => buildMessageVersions(session, previousVersions),
    [session, previousVersions]
  )
  if (versions !== previousVersions) {
    setPreviousVersions(versions)
  }
  const lastMessageId = messages.at(-1)?.id
  const scrollToBottom = useCallback(() => {
    const el = scrollRef.current
    if (el && stickyRef.current) {
      el.scrollTop = el.scrollHeight
      scrollTopRef.current = el.scrollTop
    }
  }, [])

  // 内容、键盘和输入框高度变化时，继续遵循当前跟随状态。
  useLayoutEffect(() => {
    const content = contentRef.current
    const scroll = scrollRef.current
    if (!content || !scroll) {
      return
    }
    const observer = new ResizeObserver(scrollToBottom)
    observer.observe(content)
    observer.observe(scroll)
    return () => observer.disconnect()
  }, [isMobile, scrollToBottom])

  // 切换版本后将选择器留在原位置，避免回答长短变化导致操作区跳出视口。
  useLayoutEffect(() => {
    const anchor = restoreScrollRef.current
    const scroll = scrollRef.current
    if (anchor && scroll) {
      const switcher = scroll.querySelector<HTMLElement>(
        `[data-message-version="${CSS.escape(anchor.messageId)}"]`
      )
      if (switcher) {
        scroll.scrollTop += switcher.getBoundingClientRect().top - anchor.top
      }
      restoreScrollRef.current = null
      return
    }
    stickyRef.current = true
    scrollToBottom()
  }, [session.id, lastMessageId, scrollToBottom])

  useEffect(closeSearchPanel, [session.id, lastMessageId])

  const selectVersion = useCallback(
    (messageId: string, anchorTop: number) => {
      if (streaming) {
        return
      }
      restoreScrollRef.current = { messageId, top: anchorTop }
      stickyRef.current = false
      closeSearchPanel()
      selectMessageVersion(session.id, messageId)
    },
    [session.id, streaming]
  )

  // 跨移动端断点时切换滚动层，并保持输入框及当前阅读位置。
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (!el) {
      return
    }
    if (stickyRef.current) {
      scrollToBottom()
    } else {
      el.scrollTop = scrollTopRef.current
    }
    const onScroll = () => {
      const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < STICKY_THRESHOLD
      // 仅在用户向上滚动时停止跟随底部，布局或内容增高时保持跟随状态。
      if (nearBottom) {
        stickyRef.current = true
      } else if (el.scrollTop < scrollTopRef.current) {
        stickyRef.current = false
      }
      // 锚点每次重新收集：回答长短变化会移动锚点，消息也可能新增。
      const anchors = contentRef.current?.querySelectorAll<HTMLElement>('[data-turn-anchor]')
      setActiveTurnId(findActiveTurnId(el, anchors ? [...anchors] : []))
      scrollTopRef.current = el.scrollTop
    }
    // 挂载与断点切换时先同步一次高亮；会话切换由渲染期兜底负责。首帧容器可能还没有尺寸，需等布局完成后再算。
    const initialAnchors = contentRef.current?.querySelectorAll<HTMLElement>('[data-turn-anchor]')
    setActiveTurnId(findActiveTurnId(el, initialAnchors ? [...initialAnchors] : []))
    el.addEventListener('scroll', onScroll, { passive: true })
    return () => el.removeEventListener('scroll', onScroll)
  }, [isMobile, scrollToBottom])

  // 平滑滚动到某一轮：滚动过程中由 scroll 事件继续更新 sticky 与高亮。
  const jumpToTurn = useCallback((turnId: string) => {
    const scroll = scrollRef.current
    const content = contentRef.current
    if (!scroll || !content) {
      return
    }
    const anchor = content.querySelector<HTMLElement>(`[data-turn-anchor="${CSS.escape(turnId)}"]`)
    if (!anchor) {
      return
    }
    // 跳到最后一轮时恢复「跟随底部」，跳历史轮次则停止跟随
    stickyRef.current = turnId === turnsRef.current.at(-1)?.id
    setActiveTurnId(turnId)
    const delta = anchor.getBoundingClientRect().top - scroll.getBoundingClientRect().top
    scroll.scrollTo({
      top: Math.max(0, scroll.scrollTop + delta - TURN_SCROLL_OFFSET),
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
    })
  }, [])

  // 跟随底部（sticky）时当前轮就是最后一轮：内容不足一屏、新消息到达都不会触发 scroll 事件，
  // 只能在此兜底；不跟随时沿用滚动算出的轮次，失效时退回最后一轮。
  const activeTurn = stickyRef.current
    ? (turns.at(-1)?.id ?? null)
    : turns.some((turn) => turn.id === activeTurnId)
      ? activeTurnId
      : (turns.at(-1)?.id ?? null)

  const lastIndex = messages.length - 1
  const uploadRetryId = getUploadRetryId(messages, streaming)
  return (
    <ScrollToBottomContext.Provider value={scrollToBottom}>
      <div ref={isMobile ? undefined : scrollRef} className={styles.container}>
        <div ref={isMobile ? scrollRef : undefined} className={styles.scroll}>
          <div ref={contentRef} className={styles.column}>
            {messages.map((message, index) =>
              message.role === 'user' ? (
                <UserMessage
                  key={message.id}
                  sessionId={session.id}
                  message={message}
                  retryUploadId={uploadRetryId}
                  isFirst={index === 0}
                  isLast={index === lastIndex || index === lastIndex - 1}
                  busy={streaming}
                  versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                  onSelectVersion={selectVersion}
                />
              ) : (
                <AssistantMessage
                  key={message.id}
                  sessionId={session.id}
                  message={message}
                  isLast={index === lastIndex}
                  streaming={streaming && index === lastIndex}
                  busy={streaming}
                  versions={versions.get(message.id) ?? EMPTY_VERSIONS}
                  onSelectVersion={selectVersion}
                />
              )
            )}
          </div>
        </div>
        {footer}
        {!isMobile && !searchOpen ? (
          <TurnNav turns={turns} activeId={activeTurn} onJump={jumpToTurn} />
        ) : null}
      </div>
    </ScrollToBottomContext.Provider>
  )
}
