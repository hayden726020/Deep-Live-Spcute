import { useState, useRef, useEffect } from "react";
export function Icon({ d }: { d: string }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d={d} />
    </svg>
  );
}
function Feed({ original }: { original: boolean }) {
  const [failed, set] = useState(false),
    [retry, bump] = useState(0);
  const title = original ? "原始画面" : "换脸预览";
  return (
    <figure>
      <img
        key={retry}
        hidden={failed}
        alt={title}
        src={
          "/api/video/preview/" +
          (original ? "original" : "swapped") +
          (retry ? "?retry=" + retry : "")
        }
        onError={() => set(true)}
      />
      <figcaption>{title}</figcaption>
      {failed && (
        <div>
          {original ? "暂无原始画面，请检查摄像头" : "暂无换脸画面，请检查模型"}
          <button
            onClick={() => {
              set(false);
              bump(retry + 1);
            }}
          >
            重连{title}
          </button>
        </div>
      )}
    </figure>
  );
}
export function QQOutputs() {
  const [pip, toggle] = useState(false),
    [full, expand] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sync = () => expand(!!document.fullscreenElement);
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") expand(false);
    };
    document.addEventListener("fullscreenchange", sync);
    window.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("fullscreenchange", sync);
      window.removeEventListener("keydown", esc);
    };
  }, []);
  return (
    <div ref={panel} className={full ? "cinema" : ""}>
      <div className="row between">
        <h1>工作台</h1>
        <div className="row">
          <button onClick={() => toggle(!pip)}>
            <Icon d="M2 4h20v16H2z M12 11h8v7h-8z" />
            {pip ? "恢复并排" : "画中画"}
          </button>
          <button
            onClick={() => {
              if (document.fullscreenElement) void document.exitFullscreen();
              else if (full) expand(false);
              else if (panel.current?.requestFullscreen)
                panel.current.requestFullscreen().catch(() => expand(true));
              else expand(true);
            }}
          >
            <Icon d="M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6" />
            {full ? "退出全屏" : "全屏"}
          </button>
        </div>
      </div>
      <div className={"feeds " + (pip ? "pip" : "")}>
        <Feed original />
        <Feed original={false} />
      </div>
    </div>
  );
}
