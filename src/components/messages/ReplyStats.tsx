import { memo } from 'react'
import { useTranslate } from '../../i18n/index.js'
import { getTokenStats } from '../../services/chat/stats.js'
import type { AssistantMessage } from '../../services/chat/types.js'
import { Tooltip } from '../base/Tooltip.js'
import styles from './ReplyStats.module.css'

/**
 * 回答底部的本轮指标：生成速度与缓存命中率。
 * 用量与计时随会话保存在 IndexedDB 里，刷新后仍在；导入的历史记录没有这些字段时整段不显示。
 */
export const ReplyStats = memo(function ReplyStats({ message }: { message: AssistantMessage }) {
  const t = useTranslate()
  const stats = getTokenStats(message)
  if (!stats) {
    return null
  }
  const labels = [
    stats.speed === null ? null : t('messageTokenSpeed', { speed: stats.speed.toFixed(1) }),
    stats.cacheHitRate === null
      ? null
      : t('messageCacheHitRate', { percent: Math.round(stats.cacheHitRate * 100) }),
  ].filter((label): label is string => label !== null)
  return (
    <Tooltip
      placement="bottom"
      content={
        <>
          {stats.speed === null ? null : (
            <div>
              {t('messageStatsOutput', {
                output: stats.outputTokens,
                seconds: (stats.elapsedMs / 1000).toFixed(1),
              })}
            </div>
          )}
          {stats.cacheHitRate === null ? null : (
            <div>
              {t('messageStatsPrompt', {
                prompt: stats.promptTokens,
                cache: stats.cacheReadTokens,
              })}
            </div>
          )}
        </>
      }
    >
      <span className={styles.stats}>{labels.join(' · ')}</span>
    </Tooltip>
  )
})
