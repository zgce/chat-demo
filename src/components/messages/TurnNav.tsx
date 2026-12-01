import { clsx } from 'clsx'
import { useTranslate } from '../../i18n/index.js'
import type { ConversationTurn } from '../../services/chat/turns.js'
import styles from './TurnNav.module.css'

/**
 * 右侧会话轮次导航：收起时只是一列刻度，悬停或键盘聚焦后展开为预览卡片。
 * 每一轮对应用户消息的单行预览，点击后交给上层跳转到对应的 DOM 锚点。
 */
export const TurnNav = ({
  turns,
  activeId,
  onJump,
}: {
  turns: readonly ConversationTurn[]
  activeId: string | null
  onJump: (turnId: string) => void
}) => {
  const t = useTranslate()
  // 零轮或一轮时导航没有意义，不渲染。
  if (turns.length < 2) {
    return null
  }
  return (
    <nav className={styles.nav} aria-label={t('turnNavLabel')}>
      <ol className={styles.list}>
        {turns.map((turn) => {
          const label =
            turn.text ||
            (turn.fileCount > 0
              ? t('turnNavAttachments', { count: turn.fileCount })
              : t('turnNavEmpty'))
          const active = turn.id === activeId
          return (
            <li key={turn.id}>
              <button
                type="button"
                className={clsx(styles.entry, active && styles.active)}
                title={label}
                aria-current={active ? 'true' : undefined}
                onClick={(event) => {
                  // 先取到按钮再跳转，避免事件对象在回调返回后被复用。
                  const button = event.currentTarget
                  onJump(turn.id)
                  // 点击后移走焦点，导航回到收起态；鼠标仍悬停时保持展开。
                  button.blur()
                }}
              >
                <span className={styles.text}>{label}</span>
                <span className={styles.tick} />
              </button>
            </li>
          )
        })}
      </ol>
    </nav>
  )
}
