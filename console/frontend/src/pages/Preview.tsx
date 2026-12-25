import { useEffect, useRef, useState } from "react";
import "./preview.css";

const modes = [
  ["split", "双屏对比", "M3 5h18v14H3zM12 5v14"],
  ["single", "单屏", "M3 5h18v14H3z"],
  ["pip", "画中画", "M3 5h18v14H3zM12 11h6v5h-6z"],
] as const;
type Mode = (typeof modes)[number][0];

function Icon({ d }: { d: string }) {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24"
      fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d={d} />
    </svg>
  );
}

function Feed({ source }: { source: "original" | "swapped" }) {
  const original = source === "original";
  const title = original ? "原始画面" : "换脸预览";
  const [retry, setRetry] = useState(0);
  const [status, setStatus] = useState<"loading" | "ready" | "error">("loading");

  return (
    <figure className={`preview-feed ${source}`}>
      <img
        key={retry}
        alt={title}
        src={`/api/video/preview/${source}${retry ? `?retry=${retry}` : ""}`}
        hidden={status !== "ready"}
        onLoad={() => setStatus("ready")}
        onError={() => setStatus("error")}
      />
      <figcaption>{title}{!original && " · AI"}</figcaption>
      {status === "error" && (
        <div className="preview-message">
          <Icon d={original
            ? "M3 6h12v12H3zM15 10l6-3v10l-6-3"
            : "M12 3l2.4 6.6L21 12l-6.6 2.4L12 21l-2.4-6.6L3 12l6.6-2.4zM19 2v4m-2-2h4"} />
          <span role="status">
            {original ? "暂无原始画面，请检查摄像头" : "暂无换脸画面，请检查模型"}
          </span>
          {status === "error" && (
            <button type="button" aria-label={`重连${title}`} onClick={() => {
              setStatus("loading");
              setRetry((count) => count + 1);
            }}>
              <Icon d="M4 10a8 8 0 1 1 1 7M4 4v6h6" />重连
            </button>
          )}
        </div>
      )}
    </figure>
  );
}

export default function Preview() {
  const panel = useRef<HTMLElement>(null);
  const [mode, setMode] = useState<Mode>("split");
  const [comparing, setComparing] = useState(false);
  const [full, setFull] = useState(false);
  const release = () => setComparing(false);

  useEffect(() => {
    const sync = () => setFull(document.fullscreenElement === panel.current);
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      release();
      if (!document.fullscreenElement) setFull(false);
    };
    document.addEventListener("fullscreenchange", sync);
    document.addEventListener("visibilitychange", release);
    window.addEventListener("blur", release);
    window.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      document.removeEventListener("visibilitychange", release);
      window.removeEventListener("blur", release);
      window.removeEventListener("keydown", escape);
    };
  }, []);

  async function toggleFull() {
    if (document.fullscreenElement === panel.current) {
      await document.exitFullscreen();
    } else if (full) {
      setFull(false);
    } else {
      try {
        await panel.current?.requestFullscreen();
      } catch {
        // Embedded browsers may only support expanding within the page.
        setFull(true);
      }
    }
  }

  return (
    <section ref={panel} className={`studio-preview${full ? " is-full" : ""}`} aria-label="画面预览">
      <div className="preview-toolbar">
        <div className="preview-modes" role="group" aria-label="预览布局">
          {modes.map(([id, label, path]) => (
            <button key={id} type="button" aria-pressed={mode === id} onClick={() => setMode(id)}>
              <Icon d={path} />{label}
            </button>
          ))}
        </div>
        <button type="button" onClick={toggleFull}>
          <Icon d={full ? "M3 9h6V3m6 0v6h6m0 6h-6v6m-6 0v-6H3" : "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6"} />
          {full ? "退出全屏" : "全屏"}
        </button>
      </div>
      {/* Keep both streams mounted when only the local layout changes. */}
      <div className="preview-stage" data-view={comparing ? "original" : mode === "single" ? "pip" : mode}>
        <Feed source="original" />
        <Feed source="swapped" />
        {mode !== "split" && (
        <button type="button" className="preview-compare" aria-pressed={comparing}
          title="按住查看原始画面，松开恢复当前布局"
          onPointerDown={(event) => {
            if (!event.isPrimary || event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setComparing(true);
          }}
          onPointerUp={release}
          onPointerCancel={release}
          onLostPointerCapture={release}
          onBlur={release}
          onKeyDown={(event) => {
            if (event.key === " " || event.key === "Enter") {
              event.preventDefault();
              if (!event.repeat) setComparing(true);
            }
          }}
          onKeyUp={(event) => {
            if (event.key === " " || event.key === "Enter") release();
          }}>
          <Icon d="M12 3v18M8 8l-4 4 4 4m8-8 4 4-4 4" />按住对比
        </button>
        )}
      </div>
    </section>
  );
}
