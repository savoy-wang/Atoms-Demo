import { parse } from 'acorn';
export function extractHtml(text: string): string {
  const fence = text.match(/```(?:html)?\s*([\s\S]*?)```/i);
  const source = (fence?.[1] || text).trim();
  const start = source.search(/<!doctype html|<html[\s>]/i);
  const end = source.toLowerCase().lastIndexOf('</html>');
  return start >= 0 && end >= 0 ? source.slice(start, end + 7) : source;
}
export function validateHtml(html: string): string[] {
  const errors: string[] = [];
  if (html.length > 180000) {
    errors.push('应用代码超出 180KB 限制');
  }
  if (!/<html[\s>]/i.test(html) || !/<\/html>/i.test(html) || !/<body[\s>]/i.test(html)) {
    errors.push('需要完整 HTML 文档');
  }
  if (!/<script[\s>]/i.test(html)) {
    errors.push('缺少可交互的 JavaScript');
  }
  if (/<script[^>]+src\s*=/i.test(html)) {
    errors.push('请内联所有脚本，不依赖外部库');
  }
  for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/type\s*=\s*["'](?:application\/ld\+json|application\/json)["']/i.test(match[1])) {
      continue;
    }
    if (/type\s*=\s*["']module["']/i.test(match[1])) {
      errors.push('请使用普通内联脚本，不使用模块');
      continue;
    }
    try {
      parse(match[2], { ecmaVersion: 'latest', sourceType: 'script' });
    } catch (e) {
      errors.push(`脚本语法错误：${(e as Error).message}`);
    }
  }
  return errors;
}
export type ModelEnv = { DEEPSEEK_API_KEY?: string; DEEPSEEK_MODEL?: string };
export async function model(
  env: ModelEnv,
  messages: { role: string; content: string }[],
  maxTokens: number
) {
  if (!env.DEEPSEEK_API_KEY) {
    throw new Error('尚未配置 DeepSeek API Key。请在服务端设置 DEEPSEEK_API_KEY。');
  }
  const res = await fetch('https://api.deepseek.com/chat/completions', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
    },
    body: JSON.stringify({
      model: env.DEEPSEEK_MODEL || 'deepseek-flash',
      messages,
      max_tokens: maxTokens,
      stream: false,
      thinking: { type: 'disabled' },
    }),
    signal: AbortSignal.timeout(150000),
  });
  if (!res.ok) {
    const messages: Record<number, string> = {
      401: 'DeepSeek 密钥无效，请检查服务端配置。',
      402: 'DeepSeek 余额不足，请充值后重试。',
      429: 'DeepSeek 请求过于频繁，请稍后重试。',
    };
    throw new Error(messages[res.status] || `DeepSeek 服务请求失败（${res.status}），请稍后重试。`);
  }
  const data = (await res.json()) as {
    choices?: { message: { content: string }; finish_reason: string }[];
  };
  if (data.choices?.[0]?.finish_reason === 'length') {
    throw new Error('生成代码超过模型输出限制，请缩小需求后重试。');
  }
  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error('DeepSeek 未返回内容，请重试。');
  }
  return content;
}
export const BUILD_SYSTEM = `You build complete, beautiful interactive browser applications. Return ONLY one complete HTML document, with inline CSS and classic JavaScript. No external scripts, imports, stylesheets, images or network requests. Use CSS and inline SVG icons. The app runs in a sandbox with network disabled. All labels/content in user's language. Implement real functional controls and sensible example data clearly labeled when illustrative. Use responsive layouts. For persistent JSON data use window.storage.get(key, fallback) and window.storage.set(key, value); both are synchronous and preinstalled. NEVER use localStorage directly in sandbox. Include a fallback for standalone export: if(!window.storage) window.storage={get:(k,d)=>{try{return JSON.parse(localStorage.getItem(k)||'null')??d}catch{return d}},set:(k,v)=>localStorage.setItem(k,JSON.stringify(v))};. Use native form elements and avoid alert/confirm/prompt. No signup or backend dependencies. Never render hidden placeholders as completed features. Make primary functionality usable on first load. Do not use eval or Function.`;
