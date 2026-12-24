import { useEffect, useState, useRef, useCallback } from "react";
import { api } from "../api";
import VoiceSettings from "./VoiceSettings";
import { QQOutputs, Icon } from "./QQOutputs";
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
export default function Workbench({ ctx, tab, openSettings, connect }: any) {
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
            request_id:
              crypto.randomUUID?.() ??
              Array.from(crypto.getRandomValues(new Uint32Array(4))).join("-"),
            ...data,
          };
    try {
      const r = await api("/api/session/" + path, {
        method: "POST",
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      });
      if (r?.ok === false) throw Error(r.detail);
      if (path === "check")
        approve(
          valid(r) &&
            r.state === "ready" &&
            r.checks.length > 0 &&
            r.checks.every((c: any) => c.ok),
        );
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
  const [open, show] = useState(-1),
    [faces, setFaces] = useState<any>(null),
    [voices, setVoices] = useState<any>(null);
  useEffect(() => connect(!!s && !offline), [s, offline, connect]);
  const load = useCallback(() => {
    api("/api/models/faces")
      .then(setFaces)
      .catch(() => setFaces(null));
    api("/api/voice/models")
      .then(setVoices)
      .catch(() => setVoices(null));
  }, []);
  useEffect(() => {
    if (tab === "workbench") load(); else approve(false);
  }, [tab, load]);
  async function choose(face: boolean, value: string) {
    if (
      !value ||
      busy.model ||
      (face && !confirm("切换人脸可能重启视频链路，确认继续？"))
    )
      return;
    lock((b) => ({ ...b, model: true }));
    approve(false);
    fail("");
    try {
      const result = await api(
        face
          ? "/api/video/face"
          : `/api/voice/models/${encodeURIComponent(value)}/select`,
        {
          method: "POST",
          body: JSON.stringify(face ? { face_id: value } : {}),
          signal: AbortSignal.timeout(15000),
        },
      );
      if (result?.ok !== true) throw Error(result?.detail || "服务未确认切换");
      load();
      ctx.refresh();
    } catch (e: any) {
      fail("切换失败：" + e.message);
    } finally {
      lock((b) => ({ ...b, model: false }));
      void refresh();
    }
  }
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
      <section className="card">
        <h2>会话诊断 · {states[s?.state] ?? "未知"}</h2>
        {notice}
        <details>
          <summary>查看实时数据</summary>
          <pre>{JSON.stringify(s, null, 2)}</pre>
        </details>
      </section>
    );
  if (tab !== "workbench") return null;
  const frozen =
    busy.check || busy.start || busy.model || busy.control || busy.stop;
  const device = (k: "camera_id" | "mic_id") => (
    <label>
      {k === "camera_id" ? "摄像头" : "麦克风"}
      <select
        disabled={!prepare || frozen}
        value={config[k]}
        onChange={(e) => update({ [k]: e.target.value })}
      >
        <option value="default">系统默认</option>
        {devices
          .filter(
            (d) =>
              d.deviceId &&
              d.deviceId !== "default" &&
              d.kind === (k === "camera_id" ? "videoinput" : "audioinput"),
          )
          .map((d, i) => (
            <option key={d.deviceId} value={d.deviceId}>
              {d.label || `设备 ${i + 1}`}
            </option>
          ))}
      </select>
    </label>
  );
  const model = (face: boolean) => {
    const items = face ? faces?.faces : voices?.models;
    return (
      <label>
        {face ? "人脸模型" : "音色模型"}
        <select
          disabled={frozen || !items?.length || (!prepare && !active)}
          value={(face ? faces?.active_face_id : voices?.selected) ?? ""}
          onChange={(e) => choose(face, e.target.value)}
        >
          <option value="" disabled>
            {!items
              ? "列表不可用"
              : items.length
                ? "请选择"
                : "请先在模型库导入"}
          </option>
          {items?.map((m: any) => (
            <option key={m.id} value={m.id}>
              {m.name || m.id}
            </option>
          ))}
        </select>
      </label>
    );
  };
  const video = (
    <div className="stack">
      <div className="row">
        {faces?.faces?.map((f: any) => (
          <button
            key={f.id}
            disabled={
              frozen || (!prepare && !active) || f.id === faces.active_face_id
            }
            aria-pressed={f.id === faces.active_face_id}
            onClick={() => choose(true, f.id)}
          >
            <img
              width="44"
              height="44"
              alt=""
              src={"/api/models/faces/thumb?id=" + encodeURIComponent(f.id)}
            />
            {f.name || f.id}
          </button>
        ))}
        <button onClick={load}>刷新模型</button>
      </div>
      <details>
        <summary>高级设置</summary>
        增强：当前接口未提供调节。性能偏好（通话时可用）
        {["auto", "fixed"].map((v) => (
          <button
            key={v}
            disabled={!active || frozen}
            onClick={() => control({ performance_mode: v })}
          >
            {v === "auto" ? "自动" : "固定"}
          </button>
        ))}
      </details>
    </div>
  );
  const audio = (
    <div className="stack">
      <div className="row">
        {device("mic_id")}
        {["raw", "ai"].map((v) => (
          <button
            key={v}
            aria-pressed={mode === v}
            disabled={frozen || (!active && !prepare) || mode === v}
            onClick={() =>
              active ? control({ voice_mode: v }) : update({ voice_mode: v })
            }
          >
            {v === "ai" ? "AI 变声" : "原声"}
          </button>
        ))}
        {model(false)}
      </div>
      {active && s.audio.actual !== mode && "声音切换尚未确认"}
      <small>当前接口未提供独立试听。</small>
      <VoiceSettings overview={ctx.overview} />
    </div>
  );
  const wizard = (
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
  );
  const ready =
    checked &&
    s?.state === "ready" &&
    s.checks.length > 0 &&
    s.checks.every((c: any) => c.ok);
  const stopping =
    !!id ||
    busy.start ||
    ["starting", "stopping", "running", "degraded"].includes(s?.state) ||
    action === "retry_stop";
  const confirmed =
    s?.state === "running" &&
    id &&
    s.video.active &&
    s.video.fresh &&
    s.audio.active &&
    s.audio.fresh &&
    (s.audio.actual || s.audio.muted);
  return (
    <main className="session stack">
      <QQOutputs />
      <div className="controls">
        {device("camera_id")}
        {model(true)}
        <label>
          换脸
          <input
            type="checkbox"
            role="switch"
            disabled={frozen || (!active && !prepare)}
            checked={active ? s.video.face_enabled : config.face_enabled}
            onChange={(e) => {
              const face_enabled = e.target.checked;
              if (face_enabled || consent())
                active ? control({ face_enabled }) : update({ face_enabled });
            }}
          />
        </label>
      </div>
      {notice}
      {s?.performance?.reason && (
        <span>性能提示：{String(s.performance.reason)}</span>
      )}
      {active && (
        <div className="row">
          QQ：OBS2MF 和 CABLE Output{" "}
          {["audio", "video"].map((retry) => (
            <button
              key={retry}
              disabled={frozen}
              onClick={() => control({ retry })}
            >
              {retry === "audio" ? "重试音频" : "重试视频"}
            </button>
          ))}
        </div>
      )}
      <section className="folds">
        {["画面效果", "声音效果", "音画同步"].map((name, i) => (
          <div key={name}>
            <button
              className="fold"
              aria-expanded={open === i}
              aria-controls={"panel" + i}
              onClick={() => show(open === i ? -1 : i)}
            >
              <Icon
                d={
                  [
                    "M3 5h18v14H3z M3 16l6-6 5 5 3-3 4 4",
                    "M3 10v4m5-9v14m5-17v20m5-15v10m4-7v4",
                    "M3 12a9 9 0 1 0 3-7L3 8m0-5v5h5m4-1v6l4 2",
                  ][i]
                }
              />
              {name}
              <small>
                {
                  [
                    (active ? s.video.face_enabled : config.face_enabled)
                      ? "换脸开启"
                      : "原画",
                    mode === "ai" ? "AI 变声" : "原声",
                    statuses[sync?.status] ?? "尚未测量",
                  ][i]
                }
              </small>
              <Icon d={open === i ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} />
            </button>
            <div className="panel" id={"panel" + i} hidden={open !== i}>
              {[video, audio, wizard][i]}
            </div>
          </div>
        ))}
      </section>
      {s?.checks.map((c: any) => (
        <small key={c.id}>
          {c.ok ? "通过" : "未通过"} · {c.id}：{c.message}
        </small>
      ))}
      <footer>
        <div role="status">
          通话 · {confirmed ? "本机输出中" : (states[s?.state] ?? "未知")}
          <small>
            {confirmed
              ? `${s.video.face_enabled ? "换脸" : "原画"} · ${s.audio.muted ? "静音" : s.audio.actual === "ai" ? "变声" : "原声"}`
              : prepare
                ? ready
                  ? "已通过检查，请主动开始"
                  : "选择设备和模型，然后检查设备"
                : ""}
          </small>
        </div>
        <button
          disabled={busy.mute || (!id && !prepare)}
          aria-pressed={id ? !!s?.audio.muted : muted}
          onClick={() =>
            id ? control({ muted: !s?.audio.muted }, "mute") : mute(!muted)
          }
        >
          {(id ? s?.audio.muted : muted) ? "取消静音" : "静音"}
        </button>
        {stopping ? (
          <button className="halt" disabled={busy.stop} onClick={stop}>
            {action === "retry_stop" ? "重试停止" : "停止"}
          </button>
        ) : (
          <button
            className="primary"
            disabled={!prepare || frozen || !!offline}
            onClick={() => {
              if (!ready) check();
              else if (config.face_enabled || consent())
                send("start", { ...config, muted });
            }}
          >
            {ready
              ? "开始通话"
              : action === "retry_check"
                ? "重新检查"
                : "检查设备"}
          </button>
        )}
      </footer>
    </main>
  );
}
