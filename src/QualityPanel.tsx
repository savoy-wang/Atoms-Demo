import { Eye, Loader2, Sparkles, ExternalLink, Image, Type, X } from 'lucide-react';
import type { Asset } from '../server/assets';
import type { VisualReview } from '../server/visual-review';
export function AssetPanel({ assets }: { assets: Asset[] }) {
  return (
    <div className="asset-panel">
      <h2>素材与授权</h2>
      <p>只使用白名单中无需付费的图片和字体；来源与许可随完整工程导出。</p>
      {!assets.length ? (
        <div className="quality-empty">
          此版本尚未安装图片或字体。新生成的项目可由智能体选择免费授权素材。
        </div>
      ) : (
        assets.map((a) => (
          <article className="asset-row" key={a.id}>
            <span className="asset-kind">
              {a.kind === 'image' ? <Image size={20} /> : <Type size={20} />}
            </span>
            <div>
              <strong>{a.title}</strong>
              <div className="asset-meta">
                <span>免费 · ¥0</span>
                <span>{a.license}</span>
              </div>
              <p>{a.author}</p>
              <div className="asset-links">
                <a href={a.sourceUrl} target="_blank" rel="noreferrer">
                  来源页面 <ExternalLink size={11} />
                </a>
                <a href={a.licenseUrl} target="_blank" rel="noreferrer">
                  许可条款 <ExternalLink size={11} />
                </a>
              </div>
              <code>{a.path}</code>
              {a.subsetText && <small>字体请求字集：{a.subsetText}</small>}
            </div>
          </article>
        ))
      )}
      <div className="asset-footnote">
        字体原始许可文本在 licenses/ 中；图片来源与使用限制记录在
        ASSET-LICENSES.md。免费素材不代表可以作为独立图库转售。
      </div>
    </div>
  );
}
export function QualityBar({
  review,
  busy,
  error,
  onReview,
  onFix,
  onClose,
  disabled,
}: {
  review: VisualReview | null;
  busy: boolean;
  error: string;
  onReview: () => void;
  onFix: () => void;
  onClose: () => void;
  disabled: boolean;
}) {
  return (
    <div className={'quality-bar ' + (review?.verdict === 'revise' ? 'needs-revision' : '')}>
      <div className="quality-bar-heading">
        <span>
          {busy ? <Loader2 size={14} className="spin" /> : <Eye size={14} />}
          <strong>
            {busy
              ? 'AI 正在检查当前视口截图…'
              : review
                ? review.verdict === 'pass'
                  ? 'AI 截图建议 · 暂无明显问题'
                  : 'AI 截图建议 · 可改进'
                : 'AI 截图检查'}
          </strong>
          {review && (
            <small>
              {review.viewport.width} × {review.viewport.height}
            </small>
          )}
        </span>
        <div>
          {review?.verdict === 'revise' && (
            <button onClick={onFix} disabled={disabled}>
              <Sparkles size={13} />
              按报告改进
            </button>
          )}
          <button onClick={onReview} disabled={busy || disabled}>
            {busy ? '检查中' : '检查当前页面'}
          </button>
          <button
            className="quality-close"
            aria-label="关闭视觉报告"
            title="关闭报告，可从预览工具栏重新查看"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>
      </div>
      {error && (
        <p className="quality-error" role="alert">
          {error}
        </p>
      )}
      {review && (
        <>
          <p className="quality-provenance">
            上次截图 ·{' '}
            <time dateTime={review.reviewedAt}>
              {new Date(review.reviewedAt).toLocaleString('zh-CN', {
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
              })}
            </time>{' '}
            · 仅当前视口，不会随滚动自动更新；AI 可能误判。
          </p>
          <details>
            <summary>{review.summary}</summary>
            <ul>
              {review.issues.map((issue, i) => (
                <li key={i}>
                  <strong>{issue.problem}</strong>
                  <p>{issue.fix}</p>
                </li>
              ))}
            </ul>
            <p className="quality-scope">
              这是模型依据截图给出的建议，不代表人工验收或全页面检查。屏外区域、全部交互及业务流程需要另行验证。
            </p>
          </details>
        </>
      )}
    </div>
  );
}
