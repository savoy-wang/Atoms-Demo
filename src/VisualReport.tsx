import type { VisualReview } from '../server/visual-review';

/** Historical plans include the machine-readable report at the end. */
export function splitVisualReport(content: string) {
  const match = [...content.matchAll(/(?:^|\n)## 当前截图报告[ \t]*\r?\n/g)].at(-1);
  if (!match) {
    return null;
  }
  try {
    const raw = JSON.parse(
      content
        .slice(match.index + match[0].length)
        .trim()
        .replace(/^```(?:json)?\s*/, '')
        .replace(/\s*```$/, '')
    );
    if (
      !raw ||
      !['pass', 'revise'].includes(raw.verdict) ||
      typeof raw.summary !== 'string' ||
      !Array.isArray(raw.issues) ||
      !raw.issues.every(
        (issue: VisualReview['issues'][number]) =>
          issue &&
          ['high', 'medium', 'low'].includes(issue.severity) &&
          typeof issue.problem === 'string' &&
          typeof issue.fix === 'string'
      ) ||
      typeof raw.reviewedAt !== 'string' ||
      !Number.isFinite(Date.parse(raw.reviewedAt)) ||
      !Number.isFinite(raw.viewport?.width) ||
      !Number.isFinite(raw.viewport?.height)
    ) {
      return null;
    }
    return { before: content.slice(0, match.index), review: raw as VisualReview };
  } catch {
    return null;
  }
}

export default function VisualReport({ review }: { review: VisualReview }) {
  const severity = { high: '优先处理', medium: '建议改进', low: '细节优化' };
  return (
    <section className="visual-report" aria-label="截图检查建议">
      <h3>截图检查建议</h3>
      <p className="visual-report-verdict">
        {review.verdict === 'pass'
          ? '当前截图暂无明显问题'
          : `发现 ${review.issues.length} 项可改进之处`}
      </p>
      <p>{review.summary}</p>
      {review.issues.length > 0 && (
        <ol className="visual-report-issues">
          {review.issues.map((issue, index) => (
            <li key={index}>
              <span className={`visual-report-severity severity-${issue.severity}`}>
                {severity[issue.severity]}
              </span>
              <h4>{issue.problem}</h4>
              <p>
                <strong>修改建议：</strong>
                {issue.fix}
              </p>
            </li>
          ))}
        </ol>
      )}
      <p className="visual-report-scope">
        AI 仅检查这张截图，建议可能有误；不代表完整页面或业务功能已通过验收。
      </p>
      <details>
        <summary>截图信息</summary>
        <dl>
          <dt>截图尺寸</dt>
          <dd>
            {review.viewport.width} × {review.viewport.height}
          </dd>
          <dt>检查时间</dt>
          <dd>
            <time dateTime={review.reviewedAt}>
              {new Date(review.reviewedAt).toLocaleString('zh-CN')}
            </time>
          </dd>
        </dl>
      </details>
    </section>
  );
}
