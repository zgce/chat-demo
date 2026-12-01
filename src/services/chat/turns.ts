import type { Message } from './types.js'

/**
 * 一轮对话：从一条用户消息开始，到下一个用户消息之前。
 * 右侧轮次导航显示它的预览，滚动时用它的 ID 判断当前停在哪一轮。
 */
export type ConversationTurn = {
  /** 该轮起始用户消息的 ID，同时作为 DOM 锚点 data-turn-anchor 的取值。 */
  id: string
  /** 用户消息正文压缩空白后的单行预览。 */
  text: string
  /** 本轮用户消息携带的附件数量。 */
  fileCount: number
}

/**
 * 顶部标记线：锚点顶端到滚动容器顶部的距离不超过它，即认为进入了当前轮次。
 * 原点是滚动容器顶部（容器本身已在页面 header 下方），与顶部导航栏高度无关。
 * 取 104 而不是跳转落点 96：scrollTo 会把 scrollTop 取整，分数布局下实际落点可能是 96.x，
 * 标记线略大于落点才能稳定选中刚跳转的轮次。
 */
const TOP_MARKER = 104

/** 距底部不超过 1px 视为已经滚到底，避开亚像素误差导致的判断抖动。 */
const BOTTOM_THRESHOLD = 1

/** 从消息列表派生轮次；只有用户消息开启新轮次，回答不单独成轮。 */
export const buildTurns = (messages: readonly Message[]): ConversationTurn[] => {
  const turns: ConversationTurn[] = []
  for (const message of messages) {
    // 开头还没有用户消息的回答、以及所有回答消息都直接跳过，不产生轮次。
    if (message.role !== 'user') {
      continue
    }
    turns.push({
      id: message.id,
      text: message.content.replace(/\s+/g, ' ').trim(),
      fileCount: message.files.length,
    })
  }
  return turns
}

/** 可用的轮次锚点：已经读到 turnAnchor 的元素及其轮次 ID。 */
type TurnAnchor = { element: HTMLElement; id: string }

/** 只保留带 turnAnchor 的锚点，读不到 ID 的元素（尚未渲染或已卸载）按不存在处理。 */
const readAnchors = (anchors: readonly HTMLElement[]): TurnAnchor[] => {
  const entries: TurnAnchor[] = []
  for (const element of anchors) {
    const id = element.dataset.turnAnchor
    if (!id) {
      continue
    }
    entries.push({ element, id })
  }
  return entries
}

/**
 * 定位当前轮次：已滚到底时以最后一个锚点为准；否则取最后一个越过顶部标记线的锚点，
 * 都没越过时退回第一个锚点。anchors 按 DOM 顺序传入，没有可用锚点时返回 null。
 */
export const findActiveTurnId = (
  scroll: HTMLElement,
  anchors: readonly HTMLElement[],
  marker = TOP_MARKER
): string | null => {
  const entries = readAnchors(anchors)
  const last = entries.at(-1)
  if (!last) {
    return null
  }
  // 已经滚到底时不看位置：内容不足一屏也归入这里，最后一条即为当前轮次。
  if (scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight <= BOTTOM_THRESHOLD) {
    return last.id
  }
  // 锚点距滚动容器顶部的距离用两者视口矩形之差计算，容器自身偏移与页面滚动都不影响结果。
  const origin = scroll.getBoundingClientRect().top
  let active: string | null = null
  for (const entry of entries) {
    if (entry.element.getBoundingClientRect().top - origin <= marker) {
      // 取最后一个命中的锚点，越靠下越接近当前阅读位置。
      active = entry.id
    }
  }
  // 一个锚点都没越过标记线（如首轮被顶栏遮住）时，仍以第一轮作为当前轮次。
  return active ?? entries[0].id
}
