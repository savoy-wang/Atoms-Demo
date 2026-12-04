import { useEffect, useRef, useState } from 'react';
import {
  Folder,
  Layers,
  MoreHorizontal,
  Pin,
  PinOff,
  Pencil,
  Trash2,
  X,
  Loader2,
} from 'lucide-react';
type Item = {
  id: string;
  title: string;
  pinned_at?: number;
  lock_until: number;
  current_version: string | null;
};
type Props = {
  projects: Item[];
  activeId?: string;
  loading: boolean;
  disabled: boolean;
  workingIds?: string[];
  onOpen: (id: string) => void;
  onUpdate: (id: string, data: { title?: string; pinned?: boolean }) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
  deleteTarget?: Item | null;
  onDeleteTargetHandled: () => void;
};
export default function ProjectList({
  projects,
  activeId,
  loading,
  disabled,
  workingIds = [],
  onOpen,
  onUpdate,
  onDelete,
  deleteTarget,
  onDeleteTargetHandled,
}: Props) {
  const [menu, setMenu] = useState<string | null>(null),
    [action, setAction] = useState<{ kind: 'rename' | 'delete'; project: Item } | null>(null);
  const [name, setName] = useState(''),
    [error, setError] = useState(''),
    [saving, setSaving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null),
    cancel = useRef<HTMLButtonElement>(null),
    trigger = useRef<HTMLButtonElement | null>(null);
  useEffect(() => {
    if (!menu) {
      return;
    }
    const outside = (e: MouseEvent) => {
      if ((e.target as Element).closest('.project-row')?.getAttribute('data-project-id') !== menu) {
        setMenu(null);
      }
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMenu(null);
      }
    };
    document.addEventListener('mousedown', outside);
    document.addEventListener('keydown', escape);
    return () => {
      document.removeEventListener('mousedown', outside);
      document.removeEventListener('keydown', escape);
    };
  }, [menu]);
  useEffect(() => {
    const element = dialog.current!;
    if (action) {
      setError('');
      element.showModal();
      if (action.kind === 'rename') {
        input.current?.focus();
        input.current?.select();
      } else {
        cancel.current?.focus();
      }
    } else if (element.open) {
      element.close();
      if (trigger.current?.isConnected) {
        trigger.current.focus();
      } else {
        document.querySelector<HTMLButtonElement>('.new-project')?.focus();
      }
    }
  }, [action]);
  useEffect(() => {
    if (deleteTarget) {
      trigger.current = document.querySelector<HTMLButtonElement>(
        '.preview-actions [aria-label="删除项目"]'
      );
      setMenu(null);
      setAction({ kind: 'delete', project: deleteTarget });
      onDeleteTargetHandled();
    }
  }, [deleteTarget]);
  const begin = (kind: 'rename' | 'delete', project: Item) => {
    setMenu(null);
    setName(project.title);
    setAction({ kind, project });
  };
  async function submit() {
    if (!action || saving) {
      return;
    }
    if (action.kind === 'rename' && (!name.trim() || name.trim().length > 60)) {
      setError('请输入1–60个字符的项目名称');
      return;
    }
    setSaving(true);
    setError('');
    try {
      if (action.kind === 'rename') {
        await onUpdate(action.project.id, { title: name.trim() });
      } else {
        await onDelete(action.project.id);
      }
      setAction(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  async function togglePin(project: Item) {
    setSaving(true);
    setError('');
    try {
      await onUpdate(project.id, { pinned: !project.pinned_at });
      setMenu(null);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <nav className="project-nav" aria-label="项目列表">
        {loading ? (
          <p className="rail-empty">正在加载项目…</p>
        ) : projects.length ? (
          projects.map((p) => {
            const unavailable =
              disabled || saving || workingIds.includes(p.id) || p.lock_until > Date.now();
            return (
              <div
                key={p.id}
                data-project-id={p.id}
                className={'project-row ' + (activeId === p.id ? 'active' : '')}
              >
                <div className="project-row-main">
                  <button
                    className="project-item"
                    onClick={() => {
                      setMenu(null);
                      onOpen(p.id);
                    }}
                    disabled={disabled}
                    title={p.title}
                    aria-current={activeId === p.id ? 'page' : undefined}
                  >
                    <Folder size={16} />
                    <span>{p.title}</span>
                    {workingIds.includes(p.id) || p.lock_until > Date.now() ? (
                      <Loader2 className="spin project-working" size={13} aria-label="项目处理中" />
                    ) : p.pinned_at ? (
                      <Pin className="project-pin" size={12} aria-label="已置顶" />
                    ) : (
                      p.current_version && <span className="project-ready" />
                    )}
                  </button>
                  <button
                    className="project-menu-trigger icon-button"
                    aria-label={'管理项目：' + p.title}
                    aria-expanded={menu === p.id}
                    disabled={unavailable}
                    title={unavailable ? '请先完成当前操作' : '管理项目'}
                    onClick={(e) => {
                      trigger.current = e.currentTarget;
                      setError('');
                      setMenu(menu === p.id ? null : p.id);
                    }}
                  >
                    <MoreHorizontal size={17} />
                  </button>
                </div>
                {menu === p.id && (
                  <div className="project-row-actions" role="group" aria-label={p.title + '的操作'}>
                    <button onClick={() => begin('rename', p)} disabled={unavailable}>
                      <Pencil size={13} />
                      重命名
                    </button>
                    <button onClick={() => togglePin(p)} disabled={unavailable}>
                      {p.pinned_at ? <PinOff size={13} /> : <Pin size={13} />}{' '}
                      {p.pinned_at ? '取消置顶' : '置顶'}
                    </button>
                    <button
                      className="project-delete"
                      onClick={() => begin('delete', p)}
                      disabled={unavailable}
                    >
                      <Trash2 size={13} />
                      删除
                    </button>
                    {error && <p role="alert">{error}</p>}
                  </div>
                )}
              </div>
            );
          })
        ) : (
          <div className="rail-empty">
            <Layers size={24} />
            <p>
              你的第一个想法，
              <br />
              会成为这里的第一个应用。
            </p>
          </div>
        )}
      </nav>
      <dialog
        ref={dialog}
        className="project-dialog"
        aria-labelledby="project-dialog-title"
        onCancel={(e) => {
          e.preventDefault();
          if (!saving) {
            setAction(null);
          }
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <header>
            <h2 id="project-dialog-title">
              {action?.kind === 'delete' ? '删除项目' : '重命名项目'}
            </h2>
            <button
              type="button"
              className="icon-button"
              aria-label="关闭项目管理"
              disabled={saving}
              onClick={() => setAction(null)}
            >
              <X size={17} />
            </button>
          </header>
          {action?.kind === 'rename' ? (
            <label className="project-name-field">
              项目名称
              <input
                ref={input}
                value={name}
                maxLength={60}
                required
                onChange={(e) => setName(e.target.value)}
                autoComplete="off"
                disabled={saving}
              />
              <small>{name.length}/60</small>
            </label>
          ) : (
            <>
              <p className="project-delete-title">确定删除「{action?.project.title}」？</p>
              <p className="project-delete-description">
                将永久删除项目、对话、全部源码版本及应用数据，包括账户与订单。此操作无法撤销。
              </p>
            </>
          )}
          {error && (
            <p className="project-dialog-error" role="alert">
              {error}
            </p>
          )}
          <footer>
            <button ref={cancel} type="button" disabled={saving} onClick={() => setAction(null)}>
              取消
            </button>
            <button
              className={action?.kind === 'delete' ? 'confirm-delete' : 'confirm-save'}
              type="submit"
              disabled={saving || (action?.kind === 'rename' && !name.trim())}
            >
              {saving ? (
                <>
                  <Loader2 size={14} className="spin" />
                  处理中…
                </>
              ) : action?.kind === 'delete' ? (
                '确认删除'
              ) : (
                '保存名称'
              )}
            </button>
          </footer>
        </form>
      </dialog>
    </>
  );
}
