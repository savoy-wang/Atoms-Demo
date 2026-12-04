import type { RequirementState } from '../server/requirements';
import type { AnalysisRequest } from './project-tasks';
type Conversation = {
  requirements: RequirementState | null;
  lock_until: number;
  messages: { id: string; role: string; content: string }[];
};
/** A successful analysis response is saved independently of a later project refresh. */
export function applyAnalyzedRequirements<T extends Conversation>(
  project: T,
  requirements: RequirementState,
  request: AnalysisRequest
): T {
  const anchor = requirements.anchorMessageId;
  const messages =
    anchor && !project.messages.some((message) => message.id === anchor)
      ? [
          ...project.messages,
          {
            id: anchor,
            role: request.answers ? 'assistant' : 'user',
            content: request.answers
              ? '补充信息已保存，请查看下方更新的问题或方案。'
              : requirements.prompt,
          },
        ]
      : project.messages;
  return { ...project, requirements, messages, lock_until: 0 };
}
