import { Fragment, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import {
  Plus,
  Send,
  Monitor,
  Smartphone,
  Code2,
  Eye,
  History,
  Download,
  RotateCcw,
  RefreshCw,
  ChevronRight,
  Check,
  Loader2,
  AlertCircle,
  Trash2,
  PanelLeftClose,
  PanelLeftOpen,
  Sparkles,
  Layers,
  LayoutTemplate,
  CheckSquare,
  BarChart3,
  X,
} from 'lucide-react';
import RequirementsPanel from './RequirementsPanel';
import ProjectList from './ProjectList';
import { ProjectTasks, type AnalysisRequest } from './project-tasks';
import { requirementsAnchor } from './requirements-order';
import { applyAnalyzedRequirements } from './requirements-result';
import { readWorkspaceLocation, workspaceUrl, type WorkspaceLocation } from './workspace-location';
import MarkdownMessage from './MarkdownMessage';
import ResizableWorkspace from './ResizableWorkspace';
import type { RequirementState } from '../server/requirements';
import { AssetPanel, QualityBar } from './QualityPanel';
import type { VisualReview } from '../server/visual-review';
import type { Asset } from '../server/assets';
import CodeWorkspace from './CodeWorkspace';
import { zipSync, strToU8 } from 'fflate';
import type { Files } from '../server/project-engine';
import type { AgentEvent } from '../server/project-agent';
import { previewDocument } from '../server/preview';
import { StorageJournal } from './storage-journal';
import {
  isConnectionError,
  displayError,
  recoveryState,
  type Recovery,
} from './generation-recovery';
type ProjectList = {
  id: string;
  title: string;
  updated_at: number;
  current_version: string | null;
  lock_until: number;
  pinned_at?: number;
};
type Version = { id: string; prompt: string; plan: string; created_at: number };
type Project = ProjectList & {
  requirements: RequirementState | null;
  review: VisualReview | null;
  files: Files | null;
  events: AgentEvent[];
  html: string;
  messages: { id: string; role: string; content: string }[];
  versions: Version[];
  storage: Record<string, unknown>;
  storageRevisions?: Record<string, number>;
};
const suggestions = [
  {
    icon: CheckSquare,
    title: '把日常安排得井井有条',
    label: '待办清单',
    prompt:
      '创建一个简洁的待办事项应用，支持新增、完成、删除、按完成状态筛选，显示完成进度，并保存数据。使用中文和清新的绿色风格。',
  },
  {
    icon: BarChart3,
    title: '让每一笔开销都有记录',
    label: '记账工具',
    prompt:
      '做一个个人记账应用，支持添加金额、分类、日期和备注，按类别筛选，统计收入和支出，删除记录，并持久保存。中文，蓝色清爽风格。',
  },
  {
    icon: LayoutTemplate,
    title: '给专注留一点空间',
    label: '番茄时钟',
    prompt:
      '创建中文番茄钟应用，支持专注25分钟、休息5分钟、自定义时长、开始暂停重置、记录完成的专注次数并持久保存。简约温暖，使用大号时间数字。',
  },
];
async function api(path: string, options: RequestInit = {}) {
  let r: Response;
  try {
    r = await fetch('/api' + path, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...options.headers },
    });
  } catch (error) {
    throw Error(displayError((error as Error).message), { cause: error });
  }
  let d: any;
  try {
    d = await r.json();
  } catch (error) {
    throw Error(displayError((error as Error).message), { cause: error });
  }
  if (!r.ok) {
    throw Object.assign(Error(displayError(d.error || '请求失败，请重试')), { status: r.status });
  }
  return d;
}
const stamp = (n: number) =>
  new Date(n).toLocaleString('zh-CN', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
function Brand() {
  return (
    <span className="brand-symbol" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </span>
  );
}
export default function App() {
  const initialLocation = useRef(readWorkspaceLocation(window.location.search));
  const [restoring, setRestoring] = useState(!!initialLocation.current.projectId);
  const [projects, setProjects] = useState<ProjectList[]>([]),
    [project, setProject] = useState<Project | null>(null),
    [loading, setLoading] = useState(true),
    [configured, setConfigured] = useState(false),
    [model, setModel] = useState('DeepSeek');
  const [prompt, setPrompt] = useState(''),
    [toast, setToast] = useState(''),
    [editorDirty, setEditorDirty] = useState(false);
  const [draft, setDraft] = useState(0),
    navigation = useRef(0),
    bootstrapSequence = useRef(0),
    activeProject = useRef<string | null>(null),
    completed = useRef(new Map<string, Project>());
  const taskStore = useRef(new ProjectTasks()).current,
    tasks = useSyncExternalStore(taskStore.subscribe, taskStore.getSnapshot);
  const [storageJournal] = useState(
    () =>
      new StorageJournal({
        getItem: (key) => window.localStorage.getItem(key),
        setItem: (key, value) => window.localStorage.setItem(key, value),
        removeItem: (key) => window.localStorage.removeItem(key),
      })
  );
  useSyncExternalStore(storageJournal.subscribe, storageJournal.getSnapshot);
  const taskKey = project?.id || `draft:${draft}`;
  const {
    busy,
    analysisBusy,
    analysisRetry,
    reviewBusy,
    stage,
    plan,
    error,
    reviewError,
    toolEvents,
  } = tasks[taskKey] || taskStore.get(taskKey);
  const setStage = (stage: string) => taskStore.patch(taskKey, { stage });
  const setPlan = (plan: string) => taskStore.patch(taskKey, { plan });
  const setError = (error: string) =>
    taskStore.patch(taskKey, { error: displayError(error), analysisRetry: null });
  const setReviewError = (reviewError: string) => taskStore.patch(taskKey, { reviewError });
  const setToolEvents = (value: AgentEvent[] | ((events: AgentEvent[]) => AgentEvent[])) =>
    taskStore.patch(taskKey, {
      toolEvents: typeof value === 'function' ? value(taskStore.get(taskKey).toolEvents) : value,
    });
  const [hiddenReports, setHiddenReports] = useState<string[]>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('studio:hidden-visual-reports') || '[]');
      return Array.isArray(saved) ? saved.filter((v) => typeof v === 'string').slice(-200) : [];
    } catch {
      return [];
    }
  });
  const reportKey = project ? `${project.id}:${project.current_version || 'draft'}` : '';
  const reportHidden = hiddenReports.includes(reportKey);
  function setReportHidden(hidden: boolean) {
    setHiddenReports((previous) => {
      const next = previous.filter((key) => key !== reportKey);
      if (hidden) {
        next.push(reportKey);
      }
      const bounded = next.slice(-200);
      try {
        localStorage.setItem('studio:hidden-visual-reports', JSON.stringify(bounded));
      } catch {}
      return bounded;
    });
  }

  const [pendingFix, setPendingFix] = useState<{
    projectId: string;
    versionId: string | null;
    text: string;
  } | null>(null);
  const reviewTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    identity = useRef({ projectId: project?.id, versionId: project?.current_version });
  identity.current = {
    projectId: activeProject.current || undefined,
    versionId: activeProject.current === project?.id ? project?.current_version : undefined,
  };
  const autoReview = useRef(new Map<string, string>()),
    autoFix = useRef(new Set<string>()),
    capturePending = useRef<{
      id: string;
      resolve: (data: any) => void;
      reject: (error: Error) => void;
      timer: ReturnType<typeof setTimeout>;
    } | null>(null);
  const [panel, setPanel] = useState<WorkspaceLocation['panel']>(initialLocation.current.panel),
    [device, setDevice] = useState<WorkspaceLocation['device']>(initialLocation.current.device),
    [sidebar, setSidebar] = useState(() => {
      try {
        return window.localStorage.getItem('studio:sidebar-open') === 'true';
      } catch {
        return false;
      }
    }),
    [mobileTab, setMobileTab] = useState<WorkspaceLocation['mobileTab']>(
      initialLocation.current.mobileTab
    ),
    [nonce, setNonce] = useState(0),
    [confirmDelete, setConfirmDelete] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null),
    end = useRef<HTMLDivElement>(null),
    requirementTurn = useRef<HTMLDivElement>(null),
    composer = useRef<HTMLTextAreaElement>(null),
    storageQueue = useRef(Promise.resolve()),
    storageData = useRef<Record<string, unknown>>({});
  const dirtyRef = useRef(false);
  const recoveries = useRef(new Map<string, Recovery>());
  const markDirty = (value: boolean) => {
    dirtyRef.current = value;
    setEditorDirty(value);
  };
  function showResult(id: string, p: Project) {
    p = { ...p, storage: storageJournal.merge(id, p.storage, p.storageRevisions) };
    completed.current.set(id, p);
    if (activeProject.current === id) {
      setProject((current) => (current?.id === id ? p : current));
      storageData.current = p.storage;
    }
  }
  function flushStorage(id: string) {
    const saving = storageJournal.flush(id, (key, value, revision) => {
      const body = JSON.stringify({ key, value, revision });
      return api(`/projects/${id}/storage`, {
        method: 'PUT',
        keepalive: new TextEncoder().encode(body).byteLength <= 60000,
        body,
      });
    });
    storageQueue.current = saving.catch(() => {});
    return saving;
  }
  useEffect(() => {
    if (!project?.id) {
      return;
    }
    const id = project.id;
    const recover = () => {
      flushStorage(id).catch(() => {});
    };
    recover();
    window.addEventListener('online', recover);
    return () => window.removeEventListener('online', recover);
  }, [project?.id]);
  function cancelCapture() {
    const pending = capturePending.current;
    if (pending) {
      capturePending.current = null;
      clearTimeout(pending.timer);
      pending.reject(Error('已切换项目，截图请求已停止'));
    }
  }
  const source = useMemo(
    () => (project?.html ? previewDocument(project.html, project.storage) : ''),
    [project?.html, project?.id, nonce]
  );
  async function bootstrap() {
    const sequence = ++bootstrapSequence.current,
      data = await api('/bootstrap');
    if (sequence === bootstrapSequence.current) {
      setProjects(data.projects);
      setConfigured(data.configured);
      setModel(data.model);
    }
    return data;
  }
  useEffect(() => {
    const ticket = navigation.current;
    bootstrap()
      .then(async (data) => {
        if (ticket !== navigation.current) {
          return;
        }
        const location = initialLocation.current;
        if (location.projectId) {
          if (data.projects.some((p: ProjectList) => p.id === location.projectId)) {
            await openProject(location.projectId, { history: 'replace', view: location });
          } else {
            goHome('replace');
            setToast('原项目已删除或不属于当前浏览器，已返回首页。');
          }
        } else {
          setRestoring(false);
          recordLocation('replace', location);
        }
      })
      .catch((e) => {
        setError(e.message);
        setRestoring(false);
      })
      .finally(() => setLoading(false));
  }, []);
  useEffect(() => {
    if (project && activeProject.current === project.id) {
      recordLocation('replace', { projectId: project.id, panel, device, mobileTab });
    }
  }, [project?.id, panel, device, mobileTab]);
  useEffect(() => {
    const pop = () => {
      if (dirtyRef.current) {
        recordLocation('replace', { projectId: project?.id || null, panel, device, mobileTab });
        setToast('请先保存或放弃源码修改');
        return;
      }
      const location = readWorkspaceLocation(window.location.search);
      if (location.projectId) {
        openProject(location.projectId, { history: 'none', view: location });
      } else {
        goHome('none');
      }
    };
    window.addEventListener('popstate', pop);
    return () => window.removeEventListener('popstate', pop);
  }, [project?.id, panel, device, mobileTab]);
  useEffect(() => {
    if (
      project?.requirements &&
      ['clarifying', 'proposed', 'approved'].includes(project.requirements.phase)
    ) {
      return;
    }
    end.current?.scrollIntoView({ behavior: 'smooth' });
  }, [project?.messages.length, stage, project?.requirements?.id, project?.requirements?.phase]);
  useEffect(() => {
    if (
      !analysisBusy &&
      project?.requirements &&
      ['clarifying', 'proposed', 'approved'].includes(project.requirements.phase)
    ) {
      const container = document.querySelector('.messages'),
        card = requirementTurn.current;
      if (container && card) {
        const anchor = card.previousElementSibling?.classList.contains('message')
          ? card.previousElementSibling
          : card;
        container.scrollTo({
          top:
            container.scrollTop +
            anchor.getBoundingClientRect().top -
            container.getBoundingClientRect().top -
            12,
          behavior: 'auto',
        });
      }
    }
  }, [project?.requirements?.id, project?.requirements?.phase, analysisBusy]);
  useEffect(() => {
    if (!toast) {
      return;
    }
    const t = setTimeout(() => setToast(''), 4500);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    const receive = (event: MessageEvent) => {
      if (event.source !== frame.current?.contentWindow || !project) {
        return;
      }
      const d = event.data;
      if (!d || typeof d !== 'object') {
        return;
      }
      if (d.type === 'studio:api') {
        if (
          typeof d.id !== 'string' ||
          d.id.length > 100 ||
          typeof d.path !== 'string' ||
          !/^\/(?:auth\/(?:me|register|login|logout)|products|orders)$/.test(d.path) ||
          !['GET', 'POST'].includes(d.method)
        ) {
          return;
        }
        const target = event.source as Window,
          currentId = project.id;
        (async () => {
          try {
            const body = d.method === 'GET' ? undefined : JSON.stringify(d.body ?? {});
            if (body && body.length > 30000) {
              throw Error('业务请求过大');
            }
            const result = await api(`/apps/${currentId}${d.path}`, { method: d.method, body });
            target.postMessage({ type: 'studio:api-result', id: d.id, data: result }, '*');
          } catch (e) {
            target.postMessage(
              { type: 'studio:api-result', id: d.id, error: (e as Error).message },
              '*'
            );
          }
        })();
        return;
      }
      if (
        d.type === 'studio:capture-result' &&
        capturePending.current &&
        capturePending.current.id === d.requestId
      ) {
        const pending = capturePending.current;
        capturePending.current = null;
        clearTimeout(pending.timer);
        if (d.error) {
          pending.reject(Error(d.error));
        } else {
          pending.resolve(d);
        }
        return;
      }
      if (d.type === 'studio:error' && typeof d.message === 'string') {
        setToast('预览运行错误：' + d.message.slice(0, 200));
      }
      if (d.type === 'studio:store' && typeof d.key === 'string' && d.key.length <= 100) {
        const encoded = JSON.stringify(d.value);
        if (!encoded || encoded.length > 50000) {
          setToast('应用数据超过存储限制');
          return;
        }
        const id = project.id;
        try {
          storageJournal.stage(id, d.key, d.value);
          storageData.current[d.key] = d.value;
          (event.source as Window).postMessage({ type: 'studio:store-staged', id: d.id }, '*');
          flushStorage(id).catch((e) =>
            setToast('应用数据已在本机暂存，服务器保存失败：' + e.message)
          );
        } catch (error) {
          const message = (error as Error).message;
          storageJournal.fail(id, message);
          setToast('应用数据暂存失败，请勿刷新：' + message);
        }
      }
    };
    window.addEventListener('message', receive);
    return () => window.removeEventListener('message', receive);
  }, [project?.id]);
  useEffect(() => {
    if (!project || busy || (project.lock_until <= Date.now() && stage !== 'recovering')) {
      return;
    }
    const t = setInterval(
      () =>
        api('/projects/' + project.id)
          .then((p) => {
            const recovery = recoveries.current.get(p.id);
            if (recovery && activeProject.current === p.id && !taskStore.isWorking(p.id)) {
              const state = recoveryState(recovery, p, Date.now());
              showResult(p.id, p);
              if (state !== 'waiting') {
                recoveries.current.delete(p.id);
                taskStore.patch(p.id, {
                  stage: state === 'done' ? 'done' : 'failed',
                  error: state === 'done' ? '' : '本次生成未完成，现有项目已保留，请稍后重试。',
                });
              }
              return;
            }
            if (
              p.lock_until <= Date.now() &&
              activeProject.current === p.id &&
              !taskStore.isWorking(p.id)
            ) {
              showResult(p.id, p);
              bootstrap().catch(() => {});
            }
          })
          .catch(() => {
            const recovery = recoveries.current.get(project.id);
            if (recovery && Date.now() >= recovery.deadline) {
              recoveries.current.delete(project.id);
              taskStore.patch(project.id, {
                stage: 'failed',
                error: '暂时无法确认生成结果，请稍后重新打开项目查看。',
              });
            }
          }),
      4000
    );
    return () => clearInterval(t);
  }, [project?.id, project?.lock_until, busy, stage]);
  function recordLocation(mode: 'push' | 'replace' | 'none', location: WorkspaceLocation) {
    if (mode === 'none') {
      return;
    }
    const url = workspaceUrl(window.location.href, location);
    if (url !== window.location.href) {
      window.history[mode === 'push' ? 'pushState' : 'replaceState'](null, '', url);
    }
  }
  async function openProject(
    id: string,
    options: { history?: 'push' | 'replace' | 'none'; view?: WorkspaceLocation } = {}
  ) {
    if (dirtyRef.current) {
      setToast('请先保存或放弃源码修改');
      return;
    }
    const ticket = ++navigation.current,
      revision = taskStore.get(id).revision;
    activeProject.current = id;
    cancelCapture();
    identity.current = { projectId: id, versionId: undefined };
    if (!project) {
      setRestoring(true);
    }
    function keepDirtyProject() {
      if (!dirtyRef.current) {
        return false;
      }
      activeProject.current = project?.id || null;
      identity.current = { projectId: project?.id, versionId: project?.current_version };
      setRestoring(false);
      recordLocation('replace', { projectId: project?.id || null, panel, device, mobileTab });
      setToast('请先保存或放弃源码修改');
      return true;
    }
    try {
      await storageQueue.current;
      let p = await api('/projects/' + id);
      if (ticket !== navigation.current) {
        return;
      }
      if (keepDirtyProject()) {
        return;
      }
      if (taskStore.get(id).revision !== revision && completed.current.has(id)) {
        p = completed.current.get(id)!;
      }
      p = { ...p, storage: storageJournal.merge(id, p.storage, p.storageRevisions) };
      const next = options.view || {
        projectId: id,
        panel: 'preview' as const,
        device,
        mobileTab: 'chat' as const,
      };
      setProject(p);
      storageData.current = p.storage;
      setPrompt('');
      setPanel(next.panel);
      setDevice(next.device);
      setMobileTab(next.mobileTab);
      setConfirmDelete(false);
      setRestoring(false);
      recordLocation(options.history || 'push', { ...next, projectId: id });
    } catch (e) {
      if (ticket !== navigation.current) {
        return;
      }
      if (keepDirtyProject()) {
        return;
      }
      setRestoring(false);
      if ((e as any).status === 404) {
        goHome('replace');
      } else {
        activeProject.current = project?.id || null;
        identity.current = { projectId: project?.id, versionId: project?.current_version };
      }
      setToast((e as Error).message);
    }
  }
  function goHome(mode: 'push' | 'replace' | 'none' = 'push') {
    if (dirtyRef.current) {
      setToast('请先保存或放弃源码修改');
      return;
    }
    navigation.current++;
    activeProject.current = null;
    identity.current = { projectId: undefined, versionId: undefined };
    cancelCapture();
    setRestoring(false);
    setDraft((n) => n + 1);
    setProject(null);
    setPrompt('');
    setPanel('preview');
    setMobileTab('chat');
    setConfirmDelete(false);
    recordLocation(mode, {
      projectId: null,
      panel: 'preview',
      device: 'desktop',
      mobileTab: 'chat',
    });
    composer.current?.focus();
  }
  function newProject() {
    goHome();
  }
  async function submitRequirements(answers?: Record<string, string>, replay?: AnalysisRequest) {
    if (dirtyRef.current || !taskStore.begin(taskKey, 'analysis')) {
      return;
    }
    const ticket = navigation.current,
      text = replay?.prompt ?? prompt;
    const request =
      replay ??
      (answers
        ? { requirementId: project?.requirements?.id, answers: { ...answers } }
        : { prompt: text });
    let current = project,
      key = taskKey;
    taskStore.patch(key, { error: '', analysisRetry: request });
    completed.current.delete(key);
    try {
      if (!configured) {
        throw Error('请先配置DeepSeek密钥');
      }
      if (!current) {
        current = await api('/projects', {
          method: 'POST',
          body: JSON.stringify({ title: text.trim().slice(0, 26) }),
        });
        taskStore.move(key, current!.id);
        key = current!.id;
        if (ticket === navigation.current) {
          activeProject.current = key;
          setProject(current);
        }
        bootstrap().catch(() => {});
      }
      const requirement = await api(`/projects/${current!.id}/requirements`, {
        method: 'POST',
        body: JSON.stringify(request),
      });
      // The POST has committed. Keep its result even if refreshing other project fields fails.
      const analyzed = applyAnalyzedRequirements(current!, requirement, request);
      if (activeProject.current === current!.id) {
        analyzed.storage = { ...storageData.current };
      }
      showResult(current!.id, analyzed);
      taskStore.patch(key, { stage: '', toolEvents: [], analysisRetry: null });
      let refreshFailed = false;
      try {
        const updated = await api('/projects/' + current!.id);
        showResult(current!.id, { ...updated, requirements: requirement });
      } catch {
        refreshFailed = true;
      }
      if (activeProject.current === current!.id) {
        setPrompt('');
        setMobileTab('chat');
        if (request.answers) {
          setToast(
            requirement.phase === 'clarifying'
              ? `回答已保存，还需回答 ${requirement.questions.length} 个补充问题。`
              : '方案已更新，请确认方案后开始生成。'
          );
        }
      }
      if (refreshFailed) {
        setToast('需求分析已保存；项目信息刷新失败，可稍后重新打开项目。');
      }
      bootstrap().catch(() => {});
    } catch (e) {
      taskStore.patch(key, { error: (e as Error).message });
      if (ticket !== navigation.current && activeProject.current !== current?.id) {
        setToast('后台项目需求分析失败，切回项目查看。');
      }
    } finally {
      taskStore.finish(key, 'analysis');
    }
  }
  async function confirmRequirements() {
    if (!project?.requirements || !taskStore.begin(project.id, 'analysis')) {
      return;
    }
    setError('');
    try {
      let state = project.requirements;
      if (state.phase !== 'approved') {
        state = await api(`/projects/${project.id}/approve`, {
          method: 'POST',
          body: JSON.stringify({ requirementId: state.id }),
        });
      }
      setProject((p) =>
        p?.id === project.id && activeProject.current === project.id
          ? { ...p, requirements: state }
          : p
      );
      taskStore.finish(project.id, 'analysis');
      await generate('', false, state.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      taskStore.finish(project.id, 'analysis');
    }
  }
  async function generate(_text = prompt, visualRepair = false, requirementId?: string) {
    if (
      !project ||
      (!visualRepair && !requirementId) ||
      (activeProject.current === project.id && dirtyRef.current) ||
      !taskStore.begin(project.id, 'generation')
    ) {
      return;
    }
    completed.current.delete(project.id);
    if (!visualRepair) {
      autoFix.current.add(project.id);
    }
    setError('');
    setPlan('');
    setToolEvents([]);
    setStage('starting');
    setConfirmDelete(false);
    const current = project;
    let serverFailed = false;
    try {
      if (!configured) {
        throw Error('尚未配置 DeepSeek。请在服务端设置 DEEPSEEK_API_KEY，然后点击“检查连接”。');
      }
      if (activeProject.current === current!.id) {
        setPrompt('');
        setPanel('preview');
      }
      const r = await fetch(`/api/projects/${current!.id}/generate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: visualRepair ? 'visual-repair' : 'approved',
          requirementId,
          versionId: current!.current_version,
        }),
      });
      if (!r.ok) {
        const d: any = await r.json();
        throw Error(d.error || '生成失败');
      }
      setProject((p) =>
        p?.id === current!.id && activeProject.current === current!.id
          ? {
              ...p,
              requirements:
                p.requirements && !visualRepair
                  ? { ...p.requirements, phase: 'generating' }
                  : p.requirements,
              messages: [
                ...p.messages,
                {
                  id: 'pending',
                  role: 'user',
                  content: visualRepair ? '按当前视觉报告改进' : '按已确认方案开始生成',
                },
              ],
            }
          : p
      );
      const reader = r.body!.getReader(),
        decoder = new TextDecoder();
      let buffer = '',
        done = false;
      while (true) {
        const chunk = await reader.read();
        buffer += decoder.decode(chunk.value, { stream: !chunk.done });
        let split;
        while ((split = buffer.indexOf('\n\n')) >= 0) {
          const block = buffer.slice(0, split);
          buffer = buffer.slice(split + 2);
          const type = block.match(/^event: (.+)$/m)?.[1],
            line = block.match(/^data: (.+)$/m)?.[1];
          if (!line) {
            continue;
          }
          const data = JSON.parse(line);
          if (type === 'tool') {
            setToolEvents((events) => [...events, data]);
          }
          if (type === 'stage') {
            setStage(data.stage);
            if (data.plan) {
              setPlan(data.plan);
            }
          }
          if (type === 'done') {
            autoReview.current.set(current!.id, data.current_version);
            showResult(current!.id, data);
            setStage('done');
            if (activeProject.current === current!.id) {
              setMobileTab('preview');
            } else {
              setToast(`“${current!.title}”已生成完成`);
            }
            done = true;
          }
          if (type === 'failed') {
            serverFailed = true;
            if (data.events) {
              setToolEvents(data.events);
            }
            throw Error(data.message);
          }
        }
        if (chunk.done) {
          break;
        }
      }
      if (!done) {
        throw Error('连接中断。若任务仍在服务端执行，结果会自动恢复，请勿重复提交。');
      }
    } catch (e) {
      if (!serverFailed && isConnectionError(e)) {
        recoveries.current.set(current.id, {
          baseVersion: current.current_version,
          started: Date.now(),
          deadline: Date.now() + 600000,
        });
        taskStore.patch(current.id, { error: '', stage: 'recovering' });
      } else {
        setError((e as Error).message);
        setStage('failed');
      }
      if (current) {
        try {
          showResult(current.id, await api('/projects/' + current.id));
        } catch {}
      }
    } finally {
      if (current) {
        taskStore.finish(current.id, 'generation');
      }
      bootstrap().catch(() => {});
    }
  }
  async function restore(id: string) {
    if (dirtyRef.current) {
      setToast('请先保存或放弃源码修改');
      return;
    }
    try {
      await storageQueue.current;
      const p = await api(`/projects/${project!.id}/restore`, {
        method: 'POST',
        body: JSON.stringify({ versionId: id }),
      });
      showResult(project!.id, p);
      if (activeProject.current === project!.id) {
        setPanel('preview');
      }
      setToast('已恢复所选版本，应用数据保留');
      bootstrap().catch(() => {});
    } catch (e) {
      setError((e as Error).message);
    }
  }
  async function updateProject(id: string, data: { title?: string; pinned?: boolean }) {
    const updated = await api(`/projects/${id}`, { method: 'PATCH', body: JSON.stringify(data) });
    setProject((p) => (p?.id === id ? { ...p, ...updated } : p));
    await bootstrap();
    setToast(data.title !== undefined ? '项目已重命名' : data.pinned ? '项目已置顶' : '已取消置顶');
  }
  async function deleteProject(id: string) {
    await api(`/projects/${id}`, { method: 'DELETE', body: '{}' });
    storageJournal.clear(id);
    if (project?.id === id) {
      newProject();
    }
    setProjects((rows) => rows.filter((p) => p.id !== id));
    await bootstrap();
    setToast('项目及相关数据已删除');
  }

  function fixPrompt(review: VisualReview) {
    return (
      '根据实际渲染截图的视觉检查改进当前工程，保留功能、数据和存储键。请修复这些具体问题：\n' +
      review.issues.map((i, n) => `${n + 1}. ${i.problem}；修改：${i.fix}`).join('\n') +
      '\n保留已安装素材及许可，不要退回巨型居中卡片布局。'
    );
  }
  async function inspectRendered(automatic = false) {
    if (
      !project?.files ||
      !frame.current ||
      dirtyRef.current ||
      !taskStore.begin(project.id, 'review')
    ) {
      return;
    }
    const currentId = project.id,
      currentVersion = project.current_version;
    setReviewError('');
    try {
      const capture = await new Promise<any>((resolve, reject) => {
        const id = crypto.randomUUID();
        const timer = setTimeout(() => {
          if (capturePending.current?.id === id) {
            capturePending.current = null;
          }
          reject(Error('未能获取截图，请刷新预览后重试；旧版本可重新生成以启用截图工具。'));
        }, 30000);
        capturePending.current = { id, resolve, reject, timer };
        frame.current!.contentWindow!.postMessage({ type: 'studio:capture', requestId: id }, '*');
      });
      if (
        identity.current.projectId !== currentId ||
        identity.current.versionId !== currentVersion
      ) {
        throw Error('项目已切换，已丢弃旧截图');
      }
      const review = await api(`/projects/${currentId}/review`, {
        method: 'POST',
        body: JSON.stringify({
          versionId: currentVersion,
          screenshot: capture.screenshot,
          metrics: capture.metrics,
        }),
      });
      if (review.unavailable) {
        return;
      }
      setProject((p) =>
        p?.id === currentId && p.current_version === currentVersion ? { ...p, review } : p
      );
      if (
        identity.current.projectId === currentId &&
        identity.current.versionId === currentVersion &&
        automatic &&
        autoFix.current.has(currentId) &&
        review.verdict === 'revise' &&
        review.issues.some((i: any) => i.severity !== 'low')
      ) {
        autoFix.current.delete(currentId);
        setPendingFix({ projectId: currentId, versionId: currentVersion, text: fixPrompt(review) });
      }
    } catch (e) {
      if (
        identity.current.projectId === currentId &&
        identity.current.versionId === currentVersion
      ) {
        // A screenshot check is advisory and must not turn a usable app into a failed delivery.
        console.warn('Optional screenshot check unavailable:', (e as Error).message);
      }
    } finally {
      taskStore.finish(currentId, 'review');
    }
  }
  useEffect(() => {
    if (pendingFix && !busy && !reviewBusy && !dirtyRef.current) {
      const item = pendingFix;
      setPendingFix(null);
      if (project?.id === item.projectId && project.current_version === item.versionId) {
        generate(item.text, true);
      }
    }
  }, [pendingFix, busy, reviewBusy, project?.id, project?.current_version]);
  useEffect(
    () => () => {
      if (reviewTimer.current) {
        clearTimeout(reviewTimer.current);
      }
      reviewTimer.current = null;
    },
    [project?.id, project?.current_version]
  );
  const assets: Asset[] = useMemo(() => {
    try {
      return JSON.parse(project?.files?.['src/assets/manifest.json'] || '[]');
    } catch {
      return [];
    }
  }, [project?.files]);
  async function saveFiles(changes: { path: string; content: string }[]) {
    await storageQueue.current;
    const p = await api(`/projects/${project!.id}/files`, {
      method: 'PUT',
      body: JSON.stringify({ baseVersion: project!.current_version, files: changes }),
    });
    showResult(project!.id, p);
    setToast('源码已保存，工程构建成功');
    bootstrap().catch(() => {});
  }
  function download() {
    if (!project?.html) {
      return;
    }
    let blob: Blob, extension: string;
    if (project.files) {
      const entries = Object.fromEntries(
        Object.entries(project.files).map(([path, content]) => [path, strToU8(content)])
      );
      const bytes = zipSync(entries);
      blob = new Blob([bytes as BlobPart], { type: 'application/zip' });
      extension = '.zip';
    } else {
      const fallback = `<script>window.storage={get:(k,d=null)=>{try{return JSON.parse(localStorage.getItem(k)||'null')??d}catch{return d}},set:(k,v)=>localStorage.setItem(k,JSON.stringify(v))};</script>`;
      blob = new Blob([fallback + project.html], { type: 'text/html' });
      extension = '.html';
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = (project.title.replace(/[^\p{L}\p{N}_-]/gu, '_') || 'app') + extension;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    setToast(
      project.files ? '完整工程已下载。解压后 npm install，再 npm run dev。' : '旧版HTML已下载'
    );
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        newProject();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, editorDirty, reviewBusy, analysisBusy]);
  const locked =
    busy ||
    analysisBusy ||
    reviewBusy ||
    stage === 'recovering' ||
    !!(project && project.lock_until > Date.now());
  const saveState = project ? storageJournal.status(project.id) : { pending: 0, error: '' };
  const stageNames: Record<string, string> = {
    starting: '准备工作区',
    plan: '分析需求',
    build: '编写应用',
    check: '构建工程',
    repair: '修复问题',
    done: '应用已就绪',
    failed: '本次生成未完成',
  };
  const railToggle = (className: string) => (
    <button
      className={'icon-button ' + className}
      aria-label={sidebar ? '收起项目栏' : '展开项目栏'}
      title={sidebar ? '收起项目栏' : '展开项目栏'}
      onClick={() => {
        const next = !sidebar;
        try {
          window.localStorage.setItem('studio:sidebar-open', String(next));
        } catch {
          // The sidebar still works when browser storage is unavailable.
        }
        setSidebar(next);
      }}
    >
      {sidebar ? <PanelLeftClose size={18} /> : <PanelLeftOpen size={18} />}
    </button>
  );
  const requirementIndex = project?.requirements
    ? requirementsAnchor(project.messages, project.requirements)
    : -1;
  const requirementCard = project?.requirements ? (
    <div ref={requirementTurn} className="requirements-turn">
      <RequirementsPanel
        state={project.requirements}
        busy={locked}
        error={error}
        onRetry={analysisRetry ? () => submitRequirements(undefined, analysisRetry) : undefined}
        onAnswer={submitRequirements}
        onConfirm={confirmRequirements}
        onRevise={() => {
          setPrompt(project.requirements!.prompt);
          composer.current?.focus();
        }}
      />
    </div>
  ) : null;
  const composerView = (
    <form
      className="composer"
      onSubmit={(e) => {
        e.preventDefault();
        submitRequirements();
      }}
    >
      <textarea
        ref={composer}
        aria-label="应用需求"
        placeholder={
          project ? '描述想要调整的地方…' : '描述你的想法，例如：一个能记录每日开销的记账应用…'
        }
        value={prompt}
        maxLength={8000}
        onChange={(e) => setPrompt(e.target.value)}
        disabled={locked}
        onKeyDown={(e) => {
          if (
            e.key === 'Enter' &&
            !e.shiftKey &&
            !e.nativeEvent.isComposing &&
            e.nativeEvent.keyCode !== 229
          ) {
            e.preventDefault();
            if (!e.repeat && !locked && !editorDirty && prompt.trim().length >= 2) {
              submitRequirements();
            }
          }
        }}
      />
      <div className="composer-footer">
        <span className="model-label">
          <span className={configured ? 'connection-dot' : 'connection-dot offline'} />
          {model}
          <span className="model-tag">代码生成</span>
        </span>
        <button
          className="send-button"
          type="submit"
          aria-label="分析需求"
          disabled={locked || editorDirty || prompt.trim().length < 2}
        >
          {locked ? <Loader2 className="spin" size={18} /> : <Send size={18} />}
        </button>
      </div>
    </form>
  );
  return (
    <div className={'app-shell ' + (!sidebar ? 'rail-hidden' : '')}>
      <aside className="sidebar">
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            newProject();
          }}
        >
          <Brand />
          <span>
            atoms<span className="brand-studio">studio</span>
          </span>
        </a>
        <button className="new-project" onClick={newProject} disabled={editorDirty}>
          <Plus size={18} />
          新建应用<span>⌘ N</span>
        </button>
        <div className="rail-heading">
          你的项目 <span>{projects.length}</span>
        </div>
        <ProjectList
          projects={projects}
          activeId={project?.id}
          loading={loading}
          disabled={editorDirty}
          workingIds={Object.keys(tasks).filter((id) => taskStore.isWorking(id))}
          onOpen={openProject}
          onUpdate={updateProject}
          onDelete={deleteProject}
          deleteTarget={confirmDelete ? project : null}
          onDeleteTargetHandled={() => setConfirmDelete(false)}
        />
        <div className="rail-bottom">
          <div className="save-note">
            <span className="connection-dot" />
            项目自动保存
          </div>
          <p>
            无需注册，当前浏览器可恢复。
            <br />
            清除 Cookie 后将无法找回项目。
          </p>
          <div className="profile">
            <span className="avatar">你</span>
            <div>
              个人工作区<small>Atoms 独立 Demo</small>
            </div>
          </div>
        </div>
      </aside>
      <main className="main">
        {!configured && !loading && (
          <div className="config-banner">
            <AlertCircle size={16} />
            <span>添加 DeepSeek API Key 后即可开始真实生成。项目数据会自动保存。</span>
            <details>
              <summary>配置说明</summary>
              <div>
                在项目的 <code>.dev.vars</code> 中设置 <code>DEEPSEEK_API_KEY</code>
                ，重启服务；线上请在托管环境变量中配置。
              </div>
            </details>
          </div>
        )}
        {restoring && !project ? (
          <section className="workspace-restoring" aria-live="polite">
            <Loader2 size={20} className="spin" />
            <p>正在恢复项目…</p>
          </section>
        ) : !project ? (
          <section className="welcome">
            {railToggle('welcome-rail-toggle')}
            <div className="welcome-center">
              <div className="welcome-mark">
                <Brand />
              </div>
              <h1>
                让想法，<span>运行起来。</span>
              </h1>
              <p className="welcome-subtitle">说出你想构建的应用，和 AI 一起把它变成现实。</p>
              {composerView}
              {error && (
                <div className="error-box" role="alert">
                  <AlertCircle size={17} />
                  <span>{error}</span>
                  {analysisRetry && (
                    <button
                      type="button"
                      className="retry-analysis-button"
                      disabled={locked || editorDirty}
                      onClick={() => submitRequirements(undefined, analysisRetry)}
                    >
                      重试分析
                    </button>
                  )}
                </div>
              )}
              <div className="prompt-caption">从一个小想法开始</div>
              <div className="suggestions">
                {suggestions.map((s) => (
                  <button
                    key={s.label}
                    onClick={() => {
                      setPrompt(s.prompt);
                      composer.current?.focus();
                    }}
                  >
                    <s.icon size={20} />
                    <span>
                      <strong>{s.label}</strong>
                      <small>{s.title}</small>
                    </span>
                    <ChevronRight size={16} />
                  </button>
                ))}
              </div>
              <p className="welcome-footnote">
                <Code2 size={14} />
                真实代码生成<span>·</span>即时运行预览<span>·</span>版本随时回退
              </p>
            </div>
            <div className="welcome-bottom">从一句话，到第一个可用的版本。</div>
          </section>
        ) : (
          <>
            <div className="mobile-tabs">
              {railToggle('mobile-rail-toggle')}
              <button
                className={mobileTab === 'chat' ? 'selected' : ''}
                onClick={() => setMobileTab('chat')}
              >
                对话构建
              </button>
              <button
                className={mobileTab === 'preview' ? 'selected' : ''}
                onClick={() => setMobileTab('preview')}
              >
                应用预览
              </button>
            </div>
            <ResizableWorkspace>
              <section className={'conversation ' + (mobileTab === 'chat' ? 'mobile-active' : '')}>
                <div className="conversation-heading">
                  {railToggle('desktop-rail-toggle')}
                  <span>
                    <Sparkles size={16} />
                    一起构建
                  </span>
                  <span className="muted">DeepSeek</span>
                </div>
                <div className="messages">
                  <div className="assistant-intro">
                    <span className="agent-avatar">
                      <Brand />
                    </span>
                    <div>
                      <strong>先把需求说清楚</strong>
                      <p>我会先确认关键功能与技术方案，得到你的确认后再生成工程。</p>
                    </div>
                  </div>
                  {project.messages.map((m, index) => (
                    <Fragment key={m.id}>
                      <div className={'message ' + m.role}>
                        {m.role === 'assistant' && (
                          <span className="message-author">
                            <Brand />
                            构建助手
                          </span>
                        )}
                        {m.role === 'assistant' ? (
                          <MarkdownMessage
                            content={
                              m.content === '已收到补充信息，正在更新方案。'
                                ? '补充信息已保存，请查看下方更新的问题或方案。'
                                : m.content
                            }
                          />
                        ) : (
                          <p>{m.content}</p>
                        )}
                      </div>
                      {index === requirementIndex && requirementCard}
                    </Fragment>
                  ))}
                  {requirementIndex < 0 && requirementCard}
                  {analysisBusy && (
                    <div className="requirements-loading">
                      <Loader2 size={16} className="spin" />
                      正在分析需求，尚未生成代码…
                    </div>
                  )}
                  {(busy || stage === 'failed' ? toolEvents : project.events || []).length > 0 && (
                    <details className="agent-tools" open={busy}>
                      <summary>
                        工程执行记录 ·{' '}
                        {
                          (busy || stage === 'failed' ? toolEvents : project.events || []).filter(
                            (e) => e.status === 'done'
                          ).length
                        }{' '}
                        步
                      </summary>
                      <div>
                        {(busy || stage === 'failed' ? toolEvents : project.events || []).map(
                          (e, i) => (
                            <div key={i} className={'tool-event ' + e.status}>
                              {e.status === 'running' ? (
                                <Loader2 size={13} className="spin" />
                              ) : e.status === 'error' ? (
                                <AlertCircle size={13} />
                              ) : (
                                <Check size={13} />
                              )}
                              <span>{e.message}</span>
                            </div>
                          )
                        )}
                      </div>
                    </details>
                  )}
                  {stage && (
                    <div className="task-progress" aria-live="polite">
                      <strong>
                        {busy ? (
                          <Loader2 size={16} className="spin" />
                        ) : stage === 'done' ? (
                          <Check size={16} />
                        ) : (
                          <AlertCircle size={16} />
                        )}{' '}
                        {stageNames[stage]}
                      </strong>
                      <div className="task-steps">
                        {['plan', 'build', 'check'].map((s, i) => {
                          const pos = [
                            'starting',
                            'plan',
                            'build',
                            'check',
                            'repair',
                            'done',
                          ].indexOf(stage);
                          const complete = pos > i + 1;
                          const active = stage === s || (s === 'check' && stage === 'repair');
                          return (
                            <div
                              key={s}
                              className={complete ? 'complete' : active ? 'current' : ''}
                            >
                              {complete ? (
                                <Check size={13} />
                              ) : active ? (
                                <Loader2 size={13} className="spin" />
                              ) : (
                                <span className="step-circle" />
                              )}
                              <span>{['需求规划', '文件读写', '工程构建'][i]}</span>
                            </div>
                          );
                        })}
                      </div>
                      {plan && (
                        <details>
                          <summary>查看实现计划</summary>
                          <MarkdownMessage content={plan} />
                        </details>
                      )}
                    </div>
                  )}
                  {!busy && (project.lock_until > Date.now() || stage === 'recovering') && (
                    <div className="recovery-note">
                      <Loader2 className="spin" size={16} />
                      任务仍在服务端执行，正在生成中...
                    </div>
                  )}
                  {error && stage !== 'recovering' && (
                    <div className="error-box" role="alert">
                      <AlertCircle size={16} />
                      <span>{error}</span>
                      {analysisRetry && (
                        <button
                          type="button"
                          className="retry-analysis-button"
                          disabled={locked || editorDirty}
                          onClick={() => submitRequirements(undefined, analysisRetry)}
                        >
                          重试分析
                        </button>
                      )}
                    </div>
                  )}
                  <div ref={end} />
                </div>
                <div className="chat-composer">
                  {composerView}
                  <div className="composer-hint">
                    <span>Enter 发送 · Shift+Enter 换行</span>
                    <span>{editorDirty ? '请先保存或放弃源码修改' : '生成项目后请实际体验'}</span>
                  </div>
                </div>
              </section>
              <section
                className={'preview-section ' + (mobileTab === 'preview' ? 'mobile-active' : '')}
              >
                <div className="preview-toolbar">
                  <div className="view-tabs">
                    <button
                      aria-label="预览"
                      className={panel === 'preview' ? 'selected' : ''}
                      onClick={() => setPanel('preview')}
                    >
                      <Eye size={16} />
                      <span>预览</span>
                    </button>
                    <button
                      aria-label="工程代码"
                      className={panel === 'code' ? 'selected' : ''}
                      onClick={() => setPanel('code')}
                    >
                      <Code2 size={16} />
                      <span>工程代码</span>
                    </button>
                    <button
                      aria-label="版本"
                      className={panel === 'history' ? 'selected' : ''}
                      onClick={() => setPanel('history')}
                    >
                      <History size={16} />
                      <span>版本</span>
                      <span className="count">{project.versions.length}</span>
                    </button>
                    <button
                      aria-label="素材"
                      className={panel === 'assets' ? 'selected' : ''}
                      onClick={() => setPanel('assets')}
                    >
                      <Layers size={16} />
                      <span>素材</span>
                    </button>
                  </div>
                  <div className="preview-actions">
                    <div className="device-controls">
                      {project.files && reportHidden && (
                        <button
                          aria-label="查看视觉报告"
                          title="重新查看 AI 截图报告"
                          onClick={() => {
                            setReportHidden(false);
                            setPanel('preview');
                          }}
                        >
                          <Eye size={16} />
                        </button>
                      )}
                      <button
                        aria-label="桌面预览"
                        className={device === 'desktop' ? 'selected' : ''}
                        onClick={() => {
                          setDevice('desktop');
                          setPanel('preview');
                        }}
                      >
                        <Monitor size={16} />
                      </button>
                      <button
                        aria-label="手机预览"
                        className={device === 'mobile' ? 'selected' : ''}
                        onClick={() => {
                          setDevice('mobile');
                          setPanel('preview');
                        }}
                      >
                        <Smartphone size={16} />
                      </button>
                      <button
                        aria-label="刷新预览"
                        disabled={!project.html}
                        onClick={() => {
                          setProject((p) =>
                            p ? { ...p, storage: { ...storageData.current } } : p
                          );
                          setNonce((n) => n + 1);
                        }}
                      >
                        <RefreshCw size={15} />
                      </button>
                    </div>
                    <button
                      className="icon-button"
                      title="下载完整项目 ZIP"
                      aria-label="下载源码"
                      disabled={!project.html || busy}
                      onClick={download}
                    >
                      <Download size={17} />
                    </button>
                    <button
                      className="icon-button danger"
                      title="删除项目"
                      aria-label="删除项目"
                      disabled={locked || editorDirty}
                      onClick={() => setConfirmDelete(true)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                <div className={'preview-view ' + (panel !== 'preview' ? 'is-hidden' : '')}>
                  {project.files && !reportHidden && (
                    <QualityBar
                      review={project.review}
                      busy={reviewBusy}
                      error={reviewError}
                      onClose={() => setReportHidden(true)}
                      onReview={() => inspectRendered()}
                      onFix={() => project.review && generate(fixPrompt(project.review), true)}
                      disabled={busy || editorDirty}
                    />
                  )}
                  <div className={'preview-canvas ' + (device === 'mobile' ? 'mobile-device' : '')}>
                    {project.html ? (
                      <iframe
                        onLoad={() => {
                          if (
                            autoReview.current.get(project.id) === project.current_version &&
                            project.files
                          ) {
                            autoReview.current.delete(project.id);
                            reviewTimer.current = setTimeout(() => {
                              if (
                                identity.current.projectId === project.id &&
                                identity.current.versionId === project.current_version
                              ) {
                                inspectRendered(true);
                              }
                            }, 900);
                          }
                        }}
                        key={project.id + nonce}
                        ref={frame}
                        title="生成的应用"
                        sandbox="allow-scripts allow-forms"
                        srcDoc={source}
                      />
                    ) : (
                      <div className="preview-empty">
                        <div className="empty-art">
                          <Code2 size={32} />
                        </div>
                        <h2>{busy ? '你的应用正在成形' : '这里，即将成为你的应用'}</h2>
                        <p>
                          {busy
                            ? '规划、编写、检查。完成后即可在这里直接体验。'
                            : '在左侧描述需求，生成的应用会在这里运行。'}
                        </p>
                        {busy && (
                          <div className="build-pulse">
                            <span />
                            <span />
                            <span />
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                  <div className="preview-footer">
                    <span>
                      <span className="connection-dot" />
                      {project.html ? '隔离沙箱运行' : '预览工作区'}
                    </span>
                    <span>
                      {project.current_version
                        ? '当前版本 v' +
                          (project.versions.length -
                            project.versions.findIndex((v) => v.id === project.current_version))
                        : '尚无版本'}
                      <span className="footer-divider">·</span>
                      <span role="status" title={saveState.error || undefined}>
                        {saveState.error
                          ? saveState.pending
                            ? '服务器保存失败（本机已暂存）'
                            : '本机暂存失败，请勿刷新'
                          : saveState.pending
                            ? '保存中（本机已暂存）'
                            : '已保存'}
                      </span>
                      {saveState.error && saveState.pending > 0 && (
                        <button
                          type="button"
                          className="text-button"
                          onClick={() => flushStorage(project.id).catch(() => {})}
                        >
                          重试保存
                        </button>
                      )}
                    </span>
                  </div>
                </div>
                <div className={'code-workspace-wrap ' + (panel !== 'code' ? 'is-hidden' : '')}>
                  <CodeWorkspace
                    files={project.files}
                    versionId={project.current_version}
                    disabled={locked}
                    onSave={saveFiles}
                    onDirty={markDirty}
                    legacyHtml={project.html}
                  />
                </div>
                {panel === 'assets' ? (
                  <AssetPanel assets={assets} />
                ) : panel === 'history' ? (
                  <div className="history-panel">
                    <h2>每一次尝试，都有迹可循。</h2>
                    <p>恢复代码版本不会删除后续版本，也不会清除应用数据。</p>
                    {project.versions.length ? (
                      project.versions.map((v, i) => (
                        <article className="version-row" key={v.id}>
                          <div className="version-marker">
                            <Layers size={18} />
                          </div>
                          <div>
                            <div className="version-meta">
                              <strong>版本 {project.versions.length - i}</strong>
                              {v.id === project.current_version && <span>当前版本</span>}
                              <time>{stamp(v.created_at)}</time>
                            </div>
                            <p>{v.prompt}</p>
                            <button
                              className="text-button"
                              disabled={locked || v.id === project.current_version}
                              onClick={() => restore(v.id)}
                            >
                              <RotateCcw size={14} />
                              恢复这个版本
                            </button>
                          </div>
                        </article>
                      ))
                    ) : (
                      <div className="history-empty">
                        <History size={28} />
                        <p>生成第一个应用后，版本会保存在这里。</p>
                      </div>
                    )}
                  </div>
                ) : null}
              </section>
            </ResizableWorkspace>
          </>
        )}
      </main>
      {toast && (
        <div className="toast" role="status">
          <AlertCircle size={16} />
          <span>{toast}</span>
          <button className="icon-button" aria-label="关闭提示" onClick={() => setToast('')}>
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
