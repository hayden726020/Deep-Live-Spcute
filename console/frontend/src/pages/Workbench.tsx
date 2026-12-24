import { useEffect, useState, useRef, useCallback } from "react";
import { api } from "../api";
import VoiceSettings from "./VoiceSettings";
import { QQOutputs } from "./QQOutputs";
const states: Record<string, string> = {
  idle: "空闲",
  checking: "检查中",
  ready: "就绪",
  starting: "启动中",
  running: "等待输出确认",
  degraded: "部分异常",
  stopping: "停止中",
  failed: "失败",
};
const statuses: Record<string, string> = {
  unknown: "未知",
  measuring: "测量中",
  valid: "有效",
  stale: "已过期",
  manual: "手动",
};
function valid(x: any) {
  return (
    x &&
    Number.isInteger(x.revision) &&
    Object.hasOwnProperty.call(states, x.state) &&
    (x.session_id === null || typeof x.session_id === "string") &&
    Array.isArray(x.checks) &&
    x.checks.every(
      (c: any) => typeof c?.ok === "boolean" && typeof c.message === "string",
    ) &&
    [
      x.video?.active,
      x.video?.fresh,
      x.video?.face_enabled,
      x.audio?.active,
      x.audio?.fresh,
      x.audio?.muted,
    ].every((v) => typeof v === "boolean") &&
    ["raw", "ai"].includes(x.audio.requested) &&
    [null, "raw", "ai"].includes(x.audio.actual) &&
    (!x.issue || typeof x.issue.message === "string")
  );
}
export default function Workbench({ ctx, tab, openSettings }: any) {
  const [s, set] = useState<any>(null),
    [error, fail] = useState(""),
    [offline, warn] = useState(""),
    [busy, lock] = useState<Record<string, boolean>>({});
  const last = useRef<any>(null),
    seq = useRef(0),
    accepted = useRef(0),
    timer = useRef<number>(),
    mounted = useRef(false);
  const [config, change] = useState({
      camera_id: "default",
      mic_id: "default",
      voice_mode: "ai",
      face_enabled: true,
    }),
    [checked, approve] = useState(false),
    [muted, mute] = useState(true),
    [devices, list] = useState<MediaDeviceInfo[]>([]);
  const refresh = useCallback(async () => {
    const n = ++seq.current;
    try {
      const x = await api("/api/session", {
        cache: "no-store",
        signal: AbortSignal.timeout(2800),
      });
      if (!mounted.current || n <= accepted.current) return;
      if (!valid(x) || x.revision < (last.current?.revision ?? -1))
        throw Error();
      accepted.current = n;
      last.current = x;
      set(x);
      warn("");
      clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        set(null);
        if (last.current) last.current = { ...last.current, revision: -1 };
        approve(false);
      }, 3000);
    } catch (e: any) {
      if (mounted.current && n > accepted.current) {
        warn(e.status === 404 ? "会话服务不可用" : "无法刷新会话");
        if (e.status === 404) set(null);
      }
    }
  }, []);
  useEffect(() => {
    mounted.current = true;
    refresh();
    const t = setInterval(refresh, 1000);
    const media = navigator.mediaDevices;
    const scan = () =>
      media
        ?.enumerateDevices()
        .then(list)
        .catch(() => list([]));
    scan();
    media?.addEventListener("devicechange", scan);
    return () => {
      mounted.current = false;
      clearInterval(t);
      clearTimeout(timer.current);
      media?.removeEventListener("devicechange", scan);
    };
  }, [refresh]);
  const id = s?.session_id ?? last.current?.session_id ?? null,
    idle = ["idle", "ready"].includes(s?.state),
    active =
      !!id && ["running", "degraded", "failed", "starting"].includes(s?.state),
    prepare = idle || (!id && s?.state === "failed");
  async function send(path: string, data: any = {}, key = path) {
    if (busy[key]) return;
    lock((b) => ({ ...b, [key]: true }));
    fail("");
    const body =
      path === "check"
        ? data
        : {
            ...(path === "start" ? {} : { session_id: id }),
            request_id: crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-"),
            ...data,
          };
    try {
      const r = await api("/api/session/" + path, {
        method: "POST",
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
      if (r?.ok === false) throw Error(r.detail);
      if (path === "check") approve(valid(r) && r.state === "ready" && r.checks.length > 0 && r.checks.every((c: any) => c.ok));
      if (path === "start" || path === "stop") approve(false);
    } catch (e: any) {
      fail(
        e.status === 409
          ? "状态已变化，正在刷新"
          : e.status === 404
            ? "会话服务不可用"
            : `操作失败，请重试：${e.message}`,
      );
    } finally {
      void refresh();
      lock((b) => ({ ...b, [key]: false }));
    }
  }
  const control = (data: any, key = "control") => send("control", data, key),
    stop = () => send("stop"),
    mode = active ? s.audio.requested : config.voice_mode,
    sync = s?.sync?.voice_mode === mode ? s.sync : null;
  const adjust = (action: string, track?: string) =>
    send("sync", {
      voice_mode: mode,
      action,
      ...(track ? { delay_track: track, step_ms: 10 } : {}),
    });
  const update = (v: any) => {
    approve(false);
    change({ ...config, ...v });
  };
  const consent = () =>
    window.confirm("关闭换脸后，QQ 将看到你的真实原始画面。确认允许吗？");
  const check = () => {
    approve(false);
    send("check", config);
  };
  const action = s?.issue?.action;
  const safety = (
    <div className="row">
      {id && (
        <button
          disabled={busy.mute}
          onClick={() => control({ muted: !s?.audio.muted }, "mute")}
        >
          {s?.audio.muted ? "取消静音" : "静音"}
        </button>
      )}
      <button
        className="danger"
        disabled={busy.stop || (!id && idle && !busy.start)}
        onClick={stop}
      >
        {action === "retry_stop" ? "重试停止" : "停止"}
      </button>
    </div>
  );
  const notice = (
    <div role="alert">
      {offline} {error} {s?.issue?.message}{" "}
      {action === "open_settings" && (
        <button onClick={openSettings}>打开设置</button>
      )}
      {action === "retry" && <button onClick={refresh}>重试刷新</button>}
    </div>
  );
  if (tab === "system")
    return (
      <>
        <VoiceSettings overview={ctx.overview} />
        <section className="card">
          <h2>性能模式</h2>
          {["auto", "fixed"].map((v) => (
            <button
              key={v}
              disabled={!active || busy.control}
              onClick={() => control({ performance_mode: v })}
            >
              {v === "auto" ? "自动" : "固定"}
            </button>
          ))}
          {notice}
        </section>
      </>
    );
  if (tab === "monitor")
    return (
      <section className="card">
        <h2>会话诊断 · {states[s?.state] ?? "未知"}</h2>
        {notice}
        <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
          {JSON.stringify(s, null, 2)}
        </pre>
      </section>
    );
  if (tab !== "workbench") return null;
  return (
    <main className="session stack">
      <section className="card stack">
        <div className="row between">
          <h2 role="status">通话 · {s?.state === "running" && id && s.video.active && s.video.fresh && s.audio.active && s.audio.fresh && (s.audio.actual || s.audio.muted) ? "本机输出中" : states[s?.state] ?? "未知"}</h2>
          {safety}
        </div>
        {notice}
        {s?.performance?.reason && (
          <div>性能提示：{String(s.performance.reason)}</div>
        )}
      </section>
      <div className="stage">
        <QQOutputs session={s} />
        <section className="card stack">
          <h2>设备与声音</h2>
          {!id && (
            <>
              {(["camera_id", "mic_id"] as const).map((k) => (
                <label key={k} className="field">
                  {k === "camera_id" ? "摄像头" : "麦克风"}
                  <select
                    disabled={!prepare || busy.check || busy.start}
                    value={config[k]}
                    onChange={(e) => update({ [k]: e.target.value })}
                  >
                    <option value="default">系统默认</option>
                    {devices
                      .filter(
                        (d) =>
                          d.deviceId &&
                          d.deviceId !== "default" &&
                          d.kind ===
                            (k === "camera_id" ? "videoinput" : "audioinput"),
                      )
                      .map((d, i) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `设备 ${i + 1}`}
                        </option>
                      ))}
                  </select>
                </label>
              ))}
              <label>
                <input
                  type="checkbox"
                  checked={muted}
                  onChange={(e) => mute(e.target.checked)}
                />
                启动时静音
              </label>
            </>
          )}
          <div className="row">
            {["raw", "ai"].map((v) => (
              <button
                key={v}
                aria-pressed={mode === v}
                disabled={
                  (!active && !prepare) ||
                  busy.control ||
                  busy.check ||
                  busy.start ||
                  mode === v
                }
                onClick={() =>
                  active
                    ? control({ voice_mode: v })
                    : update({ voice_mode: v })
                }
              >
                {v === "ai" ? "AI 变声" : "原声"}
              </button>
            ))}
          </div>
          {active && s.audio.requested !== s.audio.actual && (
            <span>请求与实际声音不一致，等待确认</span>
          )}
          <label>
            <input
              type="checkbox"
              disabled={
                (!active && !prepare) ||
                busy.control ||
                busy.check ||
                busy.start
              }
              checked={active ? s.video.face_enabled : config.face_enabled}
              onChange={(e) => {
                const face_enabled = e.target.checked;
                if (face_enabled || consent())
                  active ? control({ face_enabled }) : update({ face_enabled });
              }}
            />
            启用换脸
          </label>
          {s?.checks.map((c: any) => (
            <div key={c.id}>
              {c.ok ? "通过" : "未通过"} · {c.id}：{c.message}
            </div>
          ))}
          {!id ? (
            <div className="row">
              <button
                disabled={!prepare || busy.check || busy.start}
                onClick={check}
              >
                {action === "retry_check" ? "重新检查" : "检查设备"}
              </button>
              <button
                className="primary"
                disabled={
                  !checked ||
                  s?.state !== "ready" ||
                  !s.checks.length ||
                  !s.checks.every((c: any) => c.ok) ||
                  busy.start ||
                  busy.check
                }
                onClick={() => send("start", { ...config, muted })}
              >
                开始通话
              </button>
            </div>
          ) : (
            <div className="row">
              {["audio", "video"].map((retry) => (
                <button
                  key={retry}
                  disabled={!active || busy.control}
                  onClick={() => control({ retry })}
                >
                  {retry === "audio" ? "重试音频" : "重试视频"}
                </button>
              ))}
            </div>
          )}
        </section>
      </div>
      <section className="card stack">
        <h2>同步向导 · {mode === "ai" ? "变声" : "原声"}</h2>
        <div>1. 空闲或就绪时测量。面对镜头拍手，再检查偏差。</div>
        <button
          disabled={!idle || busy.sync || sync?.status === "measuring"}
          onClick={() => adjust("measure")}
        >
          测量同步
        </button>
        <div role="status">
          {statuses[sync?.status] ?? "未知"} · 偏差 {sync?.skew_ms ?? "—"} ms ·
          音频 {sync?.audio_delay_ms ?? "—"} ms · 视频{" "}
          {sync?.video_delay_ms ?? "—"} ms · 样本 {sync?.sample_count ?? "—"} ·{" "}
          {sync?.measured_at ?? "尚未测量"}
        </div>
        <div>2. 通话时延迟较早的一轨，或恢复自动同步。</div>
        <div className="row">
          {["audio", "video", "undo", "auto"].map((v, i) => (
            <button
              key={v}
              disabled={!active || busy.sync || sync?.status === "measuring"}
              onClick={() => (i < 2 ? adjust("adjust", v) : adjust(v))}
            >
              {["音频 +10 ms", "视频 +10 ms", "撤销", "自动同步"][i]}
            </button>
          ))}
        </div>
      </section>
    </main>
  );
}
