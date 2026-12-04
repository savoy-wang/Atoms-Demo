export function isConnectionError(error: unknown) {
  return (
    error instanceof Error &&
    (error.name === 'AbortError' ||
      /network\s*error|networkerror|failed to fetch|fetch failed|load failed|连接中断/i.test(
        error.message
      ))
  );
}
export type Recovery = { baseVersion: string | null; started: number; deadline: number };
export function recoveryState(
  recovery: Recovery,
  project: { current_version: string | null; lock_until: number },
  now: number
) {
  if (project.current_version !== recovery.baseVersion && project.current_version) {
    return 'done';
  }
  if (project.lock_until > now) {
    return 'waiting';
  }
  if (now >= recovery.deadline || now - recovery.started >= 8000) {
    return 'failed';
  }
  return 'waiting';
}
export function displayError(message: string) {
  return isConnectionError(new Error(message)) ? '连接暂时不可用，请稍后重试。' : message;
}
