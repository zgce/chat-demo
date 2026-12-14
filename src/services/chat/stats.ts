import type { AssistantMessage } from './types.js'

/** 时间窗短于 1 秒时速度波动过大，不展示 */
const MIN_SPEED_WINDOW_MS = 1000

/**
 * 一条回答的本轮指标。speed 为 null 表示算不出：没有计时、第一个 token 之前就结束、
 * 时间窗过短，或回答由多次请求续写而成（时间窗只覆盖最后一次请求，与累计输出量对不上）。
 */
export type TokenStats = {
  /** 每秒生成的 token 数，只计生成阶段 */
  speed: number | null
  /** 输入里命中缓存的占比，0 到 1 */
  cacheHitRate: number | null
  outputTokens: number
  promptTokens: number
  cacheReadTokens: number
  /** 速度的计量窗口（毫秒） */
  elapsedMs: number
}

/** 输入提示由未缓存、写入缓存与命中缓存三部分组成，命中率按三者之和计算 */
export const getTokenStats = (reply: AssistantMessage): TokenStats | null => {
  const usage = reply.usage
  const inputTokens = usage?.input_tokens ?? 0
  const cacheCreationTokens = usage?.cache_creation_input_tokens ?? 0
  const cacheReadTokens = usage?.cache_read_input_tokens ?? 0
  const outputTokens = usage?.output_tokens ?? 0
  const promptTokens = inputTokens + cacheCreationTokens + cacheReadTokens
  const cacheHitRate = promptTokens > 0 ? cacheReadTokens / promptTokens : null

  const timing = reply.timing
  const firstTokenAt = timing?.firstTokenAt
  let elapsedMs = 0
  let speed: number | null = null
  if (timing && firstTokenAt !== undefined) {
    elapsedMs = timing.finishedAt - firstTokenAt
    if (timing.requests <= 1 && elapsedMs >= MIN_SPEED_WINDOW_MS && outputTokens > 0) {
      speed = outputTokens / (elapsedMs / 1000)
    }
  }

  return speed === null && cacheHitRate === null
    ? null
    : { speed, cacheHitRate, outputTokens, promptTokens, cacheReadTokens, elapsedMs }
}
