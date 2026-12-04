import { useEffect, useMemo, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileCode2,
  Folder,
  FolderOpen,
  Search,
  X,
  Save,
  RotateCcw,
  Pencil,
  Eye,
  Loader2,
} from 'lucide-react';
import Prism from 'prismjs';
import 'prismjs/components/prism-jsx';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-tsx';
import 'prismjs/components/prism-json';
import type { Files } from '../server/project-engine';
type Node = { name: string; path: string; children?: Node[] };
function tree(paths: string[]): Node[] {
  const root: Node[] = [];
  for (const path of paths.sort()) {
    let nodes = root;
    const parts = path.split('/');
    parts.forEach((name, i) => {
      const full = parts.slice(0, i + 1).join('/');
      let node = nodes.find((n) => n.path === full);
      if (!node) {
        node = { name, path: full, ...(i < parts.length - 1 ? { children: [] } : {}) };
        nodes.push(node);
      }
      if (node.children) {
        nodes = node.children;
      }
    });
  }
  return root.sort(
    (a, b) => Number(!!b.children) - Number(!!a.children) || a.name.localeCompare(b.name)
  );
}
export default function CodeWorkspace({
  files,
  versionId,
  disabled,
  onSave,
  onDirty,
  legacyHtml,
}: {
  files: Files | null;
  versionId: string | null;
  disabled: boolean;
  onSave: (changes: { path: string; content: string }[]) => Promise<void>;
  onDirty: (dirty: boolean) => void;
  legacyHtml: string;
}) {
  const originals = files || { 'index.html': legacyHtml };
  const [selected, setSelected] = useState('src/App.tsx'),
    [tabs, setTabs] = useState<string[]>(['src/App.tsx']),
    [expanded, setExpanded] = useState<Set<string>>(
      new Set(['src', 'src/components', 'src/data', 'src/lib', 'src/types'])
    ),
    [query, setQuery] = useState(''),
    [editing, setEditing] = useState(false),
    [changes, setChanges] = useState<Files>({}),
    [saving, setSaving] = useState(false),
    [error, setError] = useState('');
  useEffect(() => {
    const path = files?.['src/App.tsx'] ? 'src/App.tsx' : Object.keys(originals)[0] || 'index.html';
    setSelected(path);
    setTabs([path]);
    setChanges({});
    setError('');
    setEditing(false);
    onDirty(false);
  }, [versionId]);
  const protectedAsset =
    selected === 'PROJECT-PLAN.md' ||
    selected === 'src/lib/backend.ts' ||
    selected.startsWith('server/') ||
    selected.startsWith('migrations/') ||
    selected === 'app/backend.json' ||
    selected === 'wrangler.toml' ||
    selected === 'BACKEND-API.md' ||
    selected === 'ASSET-LICENSES.md' ||
    selected === 'src/assets/manifest.json' ||
    selected.startsWith('licenses/') ||
    selected.startsWith('src/assets/font-') ||
    (() => {
      try {
        return JSON.parse(originals['src/assets/manifest.json'] || '[]').some(
          (a: any) => a.path === selected
        );
      } catch {
        return false;
      }
    })();
  const dirty = Object.keys(changes).length > 0;
  useEffect(() => onDirty(dirty), [dirty]);
  const content = changes[selected] ?? originals[selected] ?? '';
  const extension = selected.split('.').pop() || 'markup';
  const language =
    (
      {
        ts: 'typescript',
        tsx: 'tsx',
        jsx: 'jsx',
        js: 'javascript',
        css: 'css',
        json: 'json',
        html: 'markup',
        svg: 'markup',
      } as Record<string, string>
    )[extension] || 'markup';
  const highlighted = useMemo(
    () => Prism.highlight(content, Prism.languages[language] || Prism.languages.markup, language),
    [content, language]
  );
  const paths = Object.keys(originals).filter(
    (path) =>
      !query ||
      path.toLowerCase().includes(query.toLowerCase()) ||
      (changes[path] ?? originals[path]).toLowerCase().includes(query.toLowerCase())
  );
  const open = (path: string) => {
    setSelected(path);
    setTabs((t) => (t.includes(path) ? t : [...t.slice(-7), path]));
  };
  const render = (nodes: Node[], depth = 0) =>
    nodes.map((node) =>
      node.children ? (
        <div key={node.path}>
          <button
            className="file-node folder-node"
            title={node.path}
            aria-label={'切换目录 ' + node.path}
            style={{ paddingLeft: 12 + depth * 14 }}
            onClick={() =>
              setExpanded((old) => {
                const n = new Set(old);
                if (n.has(node.path)) {
                  n.delete(node.path);
                } else {
                  n.add(node.path);
                }
                return n;
              })
            }
          >
            {expanded.has(node.path) ? <ChevronDown size={13} /> : <ChevronRight size={13} />}{' '}
            {expanded.has(node.path) ? <FolderOpen size={15} /> : <Folder size={15} />}
            <span>{node.name}</span>
          </button>
          {(expanded.has(node.path) || query) && render(node.children, depth + 1)}
        </div>
      ) : (
        <button
          key={node.path}
          className={'file-node ' + (selected === node.path ? 'selected' : '')}
          title={node.path}
          aria-label={'打开 ' + node.path}
          style={{ paddingLeft: 26 + depth * 14 }}
          onClick={() => open(node.path)}
        >
          <FileCode2 size={14} />
          <span>{node.name}</span>
          {changes[node.path] !== undefined && <i />}
        </button>
      )
    );
  async function save() {
    setSaving(true);
    setError('');
    try {
      await onSave(Object.entries(changes).map(([path, content]) => ({ path, content })));
      setChanges({});
      setEditing(false);
      onDirty(false);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return (
    <div className="code-workspace">
      <aside className="file-explorer">
        <div className="explorer-heading">
          项目文件 <span>{Object.keys(originals).length}</span>
        </div>
        <div className="file-search">
          <Search size={14} />
          <input
            aria-label="搜索项目文件"
            placeholder="搜索文件或内容"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <div className="file-tree" role="navigation" aria-label="工程文件树">
          {render(tree(paths))}
        </div>
        <div className="explorer-footer">
          {files ? 'React · TypeScript · Vite' : '旧版 HTML 项目'}
        </div>
      </aside>
      <div className="source-editor">
        <div className="file-tabs">
          {tabs
            .filter((path) => originals[path] !== undefined)
            .map((path) => (
              <div className={selected === path ? 'selected' : ''} key={path}>
                <button title={path} aria-label={'打开 ' + path} onClick={() => open(path)}>
                  <FileCode2 size={14} />
                  {path.split('/').pop()}
                  {changes[path] !== undefined && <i />}
                </button>
                {tabs.length > 1 && (
                  <button
                    className="close-tab"
                    aria-label={'关闭 ' + path}
                    onClick={() => {
                      const next = tabs.filter((t) => t !== path);
                      setTabs(next);
                      if (path === selected) {
                        setSelected(next.at(-1)!);
                      }
                    }}
                  >
                    <X size={12} />
                  </button>
                )}
              </div>
            ))}
        </div>
        <div className="editor-toolbar">
          <span title={selected}>{selected}</span>
          <div>
            {dirty && (
              <button
                onClick={() => {
                  setChanges({});
                  onDirty(false);
                  setError('');
                }}
                disabled={saving}
              >
                <RotateCcw size={13} />
                放弃修改
              </button>
            )}
            <button
              aria-label={editing ? '查看代码' : '编辑文件'}
              onClick={() => setEditing(!editing)}
              disabled={!files || disabled || saving || protectedAsset}
            >
              {editing ? <Eye size={14} /> : <Pencil size={14} />}
              <span>{editing ? '查看代码' : '编辑文件'}</span>
            </button>
            <button
              className="save-build"
              aria-label="保存并构建"
              disabled={!dirty || disabled || saving}
              onClick={save}
            >
              {saving ? <Loader2 size={14} className="spin" /> : <Save size={14} />}
              <span>保存并构建</span>
            </button>
          </div>
        </div>
        {!files && (
          <div className="legacy-notice">
            这是历史单文件版本。发送“升级为组件化 React 工程”后，系统会生成完整项目。
          </div>
        )}
        {error && (
          <div className="build-error" role="alert">
            <strong>构建失败，未覆盖当前版本</strong>
            <pre>{error}</pre>
          </div>
        )}
        <div className="editor-body">
          <div className="line-numbers" aria-hidden="true">
            {content.split('\n').map((_, i) => (
              <div key={i}>{i + 1}</div>
            ))}
          </div>
          {editing ? (
            <textarea
              aria-label={'编辑 ' + selected}
              spellCheck={false}
              value={content}
              disabled={disabled || saving}
              onChange={(e) => {
                const value = e.target.value;
                const next = { ...changes };
                if (value === originals[selected]) {
                  delete next[selected];
                } else {
                  next[selected] = value;
                }
                onDirty(Object.keys(next).length > 0);
                setChanges(next);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Tab') {
                  e.preventDefault();
                  const el = e.currentTarget,
                    start = el.selectionStart,
                    end = el.selectionEnd;
                  const value = content.slice(0, start) + '  ' + content.slice(end);
                  onDirty(true);
                  setChanges((old) => ({ ...old, [selected]: value }));
                  requestAnimationFrame(() => {
                    el.selectionStart = el.selectionEnd = start + 2;
                  });
                }
              }}
            />
          ) : (
            <pre className={'language-' + language} tabIndex={0}>
              <code dangerouslySetInnerHTML={{ __html: highlighted }} />
            </pre>
          )}
        </div>
        <div className="editor-status">
          <span>{language.toUpperCase()} · UTF-8</span>
          <span>
            {content.split('\n').length} 行 · {new Blob([content]).size.toLocaleString()} bytes
            {dirty ? ' · 有未保存修改' : ''}
          </span>
        </div>
      </div>
    </div>
  );
}
