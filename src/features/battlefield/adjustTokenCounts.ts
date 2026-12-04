import type * as Y from 'yjs';
import type { KeywordToken } from '@/features/keyword-tokens/types';
import { useHotkeyStore } from '@/app/stores/hotkeyStore';
import { applyTokenDelta } from './nodes/tokenNodeLogic';
import { logAction } from '@/features/action-log/actionLog';

/** Apply one gesture to the selected group only when its target belongs to it. */
export function adjustTokenCounts(
  yTokens: Y.Map<KeywordToken>, targetId: string, playerId: string, delta: number,
): void {
  const target = yTokens.get(targetId);
  if (!target || target.ownerId !== playerId) return;
  const selected = useHotkeyStore.getState().selectedTokenIds;
  const ids = selected.has(targetId) ? [...selected] : [targetId];
  const update = () => {
    for (const id of ids) {
      const token = yTokens.get(id);
      if (!token || token.ownerId !== playerId) continue;
      const count = applyTokenDelta(token.count, delta);
      yTokens.set(id, { ...token, count });
      if (yTokens.doc) logAction(yTokens.doc, {
        actorId: playerId, type: 'token_count', text: `set a ${token.title} token to ${count}`,
      });
    }
  };
  if (yTokens.doc) yTokens.doc.transact(update);
  else update();
}
