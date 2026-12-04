type Message = { id: string; role: string; content: string };
/** Tie each live clarification card to its own conversation turn, including older saved data. */
export function requirementsAnchor(
  messages: Message[],
  state: { prompt: string; anchorMessageId?: string }
) {
  if (state.anchorMessageId) {
    const index = messages.findIndex((m) => m.id === state.anchorMessageId);
    if (index >= 0) {
      return index;
    }
  }
  let index = -1,
    lastUser = -1;
  for (let i = messages.length - 1; i >= 0; i--) {
    if (messages[i].role !== 'user') {
      continue;
    }
    if (lastUser < 0) {
      lastUser = i;
    }
    if (messages[i].content.trim() === state.prompt.trim()) {
      index = i;
      break;
    }
  }
  if (index < 0) {
    return lastUser;
  }
  for (let i = index + 1; i < messages.length; i++) {
    const m = messages[i];
    if (m.role === 'assistant' && m.content === '已收到补充信息，正在更新方案。') {
      index = i;
    }
  }
  return index;
}
