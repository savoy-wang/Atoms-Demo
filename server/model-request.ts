export const MODEL_RETRY_DELAYS = [500, 1000, 2000, 3000, 5000, 8000, 12000, 16000, 22000, 30000];
export class ModelRequestError extends Error {}
type Runtime = {
  fetcher?: (url: string, init: RequestInit) => Promise<Response>;
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => number;
};
/** Retry only upstream transport failures, within the caller's existing total timeout. */
export async function requestModel(
  env: { DEEPSEEK_API_KEY?: string; DEEPSEEK_MODEL?: string },
  payload: Record<string, unknown>,
  timeoutMs: number,
  runtime: Runtime = {}
): Promise<any> {
  if (!env.DEEPSEEK_API_KEY) {
    throw new ModelRequestError('尚未配置模型密钥，请检查服务端配置。');
  }
  const fetcher = runtime.fetcher ?? fetch;
  const sleep =
    runtime.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = runtime.now ?? Date.now;
  const deadline = now() + timeoutMs;
  const body = JSON.stringify({ model: env.DEEPSEEK_MODEL || 'deepseek-flash', ...payload });
  for (let attempt = 0; attempt <= MODEL_RETRY_DELAYS.length; attempt++) {
    const remaining = deadline - now();
    if (remaining <= 0) {
      break;
    }
    try {
      const response = await fetcher('https://api.deepseek.com/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${env.DEEPSEEK_API_KEY}`,
        },
        body,
        signal: AbortSignal.timeout(Math.max(1, Math.floor(remaining))),
      });
      if (response.ok) {
        return await response.json();
      }
      await response.body?.cancel();
      if (![408, 425, 429].includes(response.status) && response.status < 500) {
        const message =
          response.status === 401 || response.status === 403
            ? '模型服务认证失败，请检查服务端密钥。'
            : response.status === 402
              ? '模型账户余额不足，请检查服务端账户。'
              : '模型服务不支持当前请求，请检查模型配置。';
        throw new ModelRequestError(message);
      }
    } catch (error) {
      if (error instanceof ModelRequestError) {
        throw error;
      }
      // Network, timeout and incomplete JSON responses are transient; never expose raw provider errors.
    }
    const delay = MODEL_RETRY_DELAYS[attempt];
    if (delay === undefined || deadline - now() <= delay) {
      break;
    }
    await sleep(delay);
  }
  throw new ModelRequestError(
    '模型服务暂时不可用，后台重试后仍未完成当前步骤。已保留现有项目，请稍后重试。'
  );
}
