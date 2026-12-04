import type { AgentEvent } from '../server/project-agent';
export type TaskKind = 'generation' | 'analysis' | 'review';
export type AnalysisRequest = {
  prompt?: string;
  requirementId?: string;
  answers?: Record<string, string>;
};
export type ProjectTask = {
  busy: boolean;
  analysisBusy: boolean;
  analysisRetry: AnalysisRequest | null;
  reviewBusy: boolean;
  stage: string;
  plan: string;
  error: string;
  reviewError: string;
  toolEvents: AgentEvent[];
  revision: number;
};
const EMPTY: ProjectTask = {
  busy: false,
  analysisBusy: false,
  analysisRetry: null,
  reviewBusy: false,
  stage: '',
  plan: '',
  error: '',
  reviewError: '',
  toolEvents: [],
  revision: 0,
};
const field = { generation: 'busy', analysis: 'analysisBusy', review: 'reviewBusy' } as const;
/** Local subscriptions and stream state are isolated by project, never by selected tab. */
export class ProjectTasks {
  private states: Record<string, ProjectTask> = {};
  private listeners = new Set<() => void>();
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  getSnapshot = () => this.states;
  get = (id: string) => this.states[id] || EMPTY;
  isWorking = (id: string) => {
    const t = this.get(id);
    return t.busy || t.analysisBusy || t.reviewBusy;
  };
  patch = (id: string, patch: Partial<Omit<ProjectTask, 'revision'>>) => {
    this.states = {
      ...this.states,
      [id]: { ...this.get(id), ...patch, revision: this.get(id).revision + 1 },
    };
    this.listeners.forEach((f) => f());
  };
  begin = (id: string, kind: TaskKind) => {
    if (this.isWorking(id)) {
      return false;
    }
    this.patch(id, { [field[kind]]: true });
    return true;
  };
  finish = (id: string, kind: TaskKind) => {
    this.patch(id, { [field[kind]]: false });
  };
  move = (from: string, to: string) => {
    this.states = { ...this.states, [to]: this.get(from) };
    delete this.states[from];
    this.listeners.forEach((f) => f());
  };
}
