import {
  Children,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';

const STORAGE_KEY = 'studio:conversation-ratio';
const DEFAULT_RATIO = 0.4;
const readRatio = () => {
  try {
    const value = Number(localStorage.getItem(STORAGE_KEY));
    return value > 0 && value <= DEFAULT_RATIO ? value : DEFAULT_RATIO;
  } catch {
    return DEFAULT_RATIO;
  }
};
function limits(width: number) {
  const min = Math.min(280, width * 0.45);
  return { min, max: Math.max(min, Math.min(640, width * DEFAULT_RATIO, width - 320)) };
}

export default function ResizableWorkspace({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0),
    [ratio, setRatio] = useState(readRatio),
    [dragging, setDragging] = useState(false);
  const ratioRef = useRef(ratio);
  const drag = useRef<{ id: number; startX: number; startWidth: number } | null>(null);
  useLayoutEffect(() => {
    const element = root.current!;
    setWidth(element.getBoundingClientRect().width);
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  const { min, max } = limits(width),
    chatWidth = Math.max(min, Math.min(max, width * ratio));
  const update = (value: number) => {
    const next = Math.max(min, Math.min(max, value)) / Math.max(1, width);
    ratioRef.current = next;
    setRatio(next);
  };
  const persist = () => {
    try {
      localStorage.setItem(STORAGE_KEY, String(ratioRef.current));
    } catch {
      /* Layout still works when browser storage is disabled. */
    }
  };
  const finish = () => {
    drag.current = null;
    setDragging(false);
    persist();
  };
  const panels = Children.toArray(children);
  return (
    <div
      ref={root}
      className={'workbench resizable-workspace' + (dragging ? ' is-resizing' : '')}
      style={{ '--conversation-width': width ? `${chatWidth}px` : '40%' } as CSSProperties}
    >
      {panels[0]}
      <div
        className="workspace-divider"
        role="separator"
        aria-label="调整对话与预览宽度"
        aria-orientation="vertical"
        aria-valuemin={Math.round(min)}
        aria-valuemax={Math.round(max)}
        aria-valuenow={Math.round(chatWidth)}
        aria-valuetext={`对话区域 ${Math.round(chatWidth)} 像素`}
        tabIndex={0}
        title="拖动调整宽度，双击恢复默认"
        onPointerDown={(event) => {
          if (event.button !== 0) {
            return;
          }
          event.preventDefault();
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          drag.current = { id: event.pointerId, startX: event.clientX, startWidth: chatWidth };
          setDragging(true);
        }}
        onPointerMove={(event) => {
          if (drag.current?.id === event.pointerId) {
            update(drag.current.startWidth + event.clientX - drag.current.startX);
          }
        }}
        onPointerUp={(event) => {
          if (drag.current?.id !== event.pointerId) {
            return;
          }
          finish();
          event.currentTarget.releasePointerCapture(event.pointerId);
        }}
        onPointerCancel={finish}
        onLostPointerCapture={() => {
          if (drag.current) {
            finish();
          }
        }}
        onDoubleClick={() => {
          ratioRef.current = DEFAULT_RATIO;
          setRatio(DEFAULT_RATIO);
          persist();
        }}
        onKeyDown={(event) => {
          if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) {
            return;
          }
          event.preventDefault();
          update(
            event.key === 'Home'
              ? min
              : event.key === 'End'
                ? max
                : chatWidth + (event.key === 'ArrowLeft' ? -1 : 1) * (event.shiftKey ? 40 : 16)
          );
          persist();
        }}
      >
        <span />
      </div>
      {panels[1]}
    </div>
  );
}
