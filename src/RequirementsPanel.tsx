import { useEffect, useRef, useState } from 'react';
import { CheckCircle2, HelpCircle, Layers, Loader2, Pencil, Play, Server } from 'lucide-react';
import type { RequirementState } from '../server/requirements';
export default function RequirementsPanel({
  state,
  busy,
  error = '',
  onRetry,
  onAnswer,
  onConfirm,
  onRevise,
}: {
  state: RequirementState;
  busy: boolean;
  error?: string;
  onRetry?: () => void;
  onAnswer: (answers: Record<string, string>) => void;
  onConfirm: () => void;
  onRevise: () => void;
}) {
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [nextTarget, setNextTarget] = useState<string | null>(null);
  const fields = useRef(new Map<string, HTMLFieldSetElement>());
  const submitButton = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setAnswers({});
    setNextTarget(null);
  }, [state.id]);
  useEffect(() => {
    if (nextTarget === null || busy) {
      return;
    }
    const target =
      nextTarget === '__submit__' ? submitButton.current : fields.current.get(nextTarget);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth',
      block: 'start',
    });
    setNextTarget(null);
  }, [nextTarget, busy]);
  function completeQuestion(id: string, value: string) {
    if (busy || !value.trim()) {
      return;
    }
    const updated = { ...answers, [id]: value };
    setAnswers(updated);
    const index = state.questions.findIndex((q) => q.id === id);
    const ordered = [...state.questions.slice(index + 1), ...state.questions.slice(0, index)];
    setNextTarget(ordered.find((q) => !updated[q.id]?.trim())?.id ?? '__submit__');
  }
  const unanswered = state.questions.filter((q) => !answers[q.id]?.trim()).length;
  if (state.phase === 'completed' || state.phase === 'generating') {
    return (
      <details className="requirements-complete">
        <summary>
          <CheckCircle2 size={14} />
          {state.phase === 'completed' ? '已按确认方案生成' : '正在按确认方案生成'} ·{' '}
          {state.proposal?.stack === 'worker-d1' ? 'Worker + D1 全栈' : 'React 前端'}
        </summary>
        <p>{state.proposal?.scope.join('、')}</p>
      </details>
    );
  }
  return (
    <section className="requirements-panel" aria-label="需求与技术方案确认">
      <div className="requirements-title">
        {state.phase === 'clarifying' ? <HelpCircle size={18} /> : <Layers size={18} />}
        <h2>{state.phase === 'clarifying' ? '先确认几个关键问题' : '确认后再开始构建'}</h2>
      </div>
      <p className="requirements-summary">{state.summary}</p>
      {state.phase === 'clarifying' && (
        <p className="requirements-feedback" role="status" aria-live="polite">
          {busy
            ? '正在更新方案，请稍候；完成后会显示补充问题或待确认方案。'
            : `${Object.keys(state.answers).length ? '上一轮回答已保存；' : ''}还需回答 ${state.questions.length} 个问题，回答后才能形成方案。`}
        </p>
      )}
      {error && (
        <div className="error-box" role="alert">
          <span>{error}</span>
          {onRetry && (
            <button
              type="button"
              className="retry-analysis-button"
              disabled={busy}
              onClick={onRetry}
            >
              重试分析
            </button>
          )}
        </div>
      )}
      {state.phase === 'clarifying' ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!busy && !unanswered) {
              onAnswer(answers);
            }
          }}
        >
          {state.questions.map((q) => (
            <fieldset
              key={q.id}
              tabIndex={-1}
              ref={(element) => {
                if (element) {
                  fields.current.set(q.id, element);
                } else {
                  fields.current.delete(q.id);
                }
              }}
            >
              <legend>{q.question}</legend>
              {q.reason && <p>{q.reason}</p>}
              <div className="answer-options">
                {q.options.map((option) => (
                  <button
                    key={option}
                    type="button"
                    aria-pressed={answers[q.id] === option}
                    className={answers[q.id] === option ? 'selected' : ''}
                    disabled={busy}
                    onClick={() => completeQuestion(q.id, option)}
                  >
                    {option}
                  </button>
                ))}
              </div>
              <textarea
                aria-label={q.question}
                placeholder="选择建议，或补充你的要求…"
                value={answers[q.id] || ''}
                maxLength={3000}
                disabled={busy}
                onChange={(e) => setAnswers((old) => ({ ...old, [q.id]: e.target.value }))}
              />
              <button
                type="button"
                className="text-button"
                disabled={busy || !answers[q.id]?.trim()}
                onClick={() => completeQuestion(q.id, answers[q.id])}
              >
                完成此题，继续
              </button>
            </fieldset>
          ))}
          <button
            ref={submitButton}
            className="requirements-primary"
            disabled={busy || unanswered > 0}
            aria-describedby={`requirements-${state.id}-progress`}
          >
            {busy ? <Loader2 size={15} className="spin" /> : <CheckCircle2 size={15} />}
            {busy ? '正在更新方案…' : '提交回答，更新方案'}
          </button>
          <p
            id={`requirements-${state.id}-progress`}
            className="requirements-feedback"
            role="status"
          >
            {busy
              ? '回答正在提交，请勿重复操作。'
              : unanswered
                ? `还有 ${unanswered} 题未回答，请为每一题选择建议或填写要求。`
                : '全部问题已回答，可以提交更新方案。'}
          </p>
        </form>
      ) : (
        <>
          <h3>{state.proposal?.title}</h3>
          <div className="stack-summary">
            <Server size={16} />
            <div>
              <strong>
                {state.proposal?.stack === 'worker-d1'
                  ? 'React + Cloudflare Worker + D1'
                  : 'React + TypeScript + Vite'}
              </strong>
              <p>
                {state.proposal?.stack === 'worker-d1'
                  ? '真实邮箱密码认证、HttpOnly 会话、服务端商品计价与订单持久化'
                  : '浏览器端交互与项目持久保存'}
              </p>
            </div>
          </div>
          <h4>本次实现</h4>
          <ul>
            {state.proposal?.scope.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {!!state.proposal?.assumptions.length && (
            <>
              <h4>需要你认可的假设</h4>
              <ul>
                {state.proposal.assumptions.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </>
          )}
          <details className="proposal-design">
            <summary>视觉方向</summary>
            <p>{state.proposal?.design}</p>
          </details>
          <h4>验收方式</h4>
          <ul>
            {state.proposal?.acceptance.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
          {!!state.proposal?.limitations.length && (
            <>
              <h4>当前范围之外</h4>
              <ul>
                {state.proposal.limitations.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </>
          )}
          {state.proposal?.stack === 'worker-d1' && (
            <p className="requirements-boundary">
              订单创建成功不代表已付款。本版不接入在线支付、邮箱验证、找回密码或管理员后台；自定义服务端逻辑需后续扩展运行能力。
            </p>
          )}
          <div className="requirements-actions">
            <button className="requirements-primary" disabled={busy} onClick={onConfirm}>
              {busy ? <Loader2 className="spin" size={15} /> : <Play size={15} />}{' '}
              {state.phase === 'approved' ? '按已确认方案重试' : '确认方案并开始生成'}
            </button>
            <button className="text-button" disabled={busy} onClick={onRevise}>
              <Pencil size={13} />
              修改需求
            </button>
          </div>
        </>
      )}
      <p className="requirements-footnote">确认前不会创建工程文件；此方案与当前项目版本绑定。</p>
    </section>
  );
}
