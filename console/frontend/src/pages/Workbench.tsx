import { useEffect, useState, useRef, useCallback } from "react";
import { api } from "../api";
import VoiceSettings from "./VoiceSettings";
import type { Ctx, TabKey } from "../App";
import { Icon } from "./QQOutputs";
import Preview from "./Preview";
import "./bench.css";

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
interface Props {
  ctx: Ctx;
  tab: TabKey;
  openSettings: () => void;
  onModels: () => void;
  deviceRequest: number;
  connect: (connected: boolean) => void;
}

export default function Workbench({ ctx, tab, openSettings, connect, onModels, deviceRequest }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const handledRequest = useRef(0);
  const [settingsOpen, setSettingsOpen] = useState(false);
  function showSettings() {
    if (!dialog.current || dialog.current.open) return;
    dialog.current.showModal();
    dialog.current.scrollTop = 0;
    setSettingsOpen(true);
  }
  useEffect(() => {
    if (tab === "workbench" && deviceRequest > handledRequest.current) {
      showSettings();
      handledRequest.current = deviceRequest;
    }
  }, [deviceRequest, tab]);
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
  const [faces, setFaces] = useState<any>(null),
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
    if (tab === "workbench") load();
    else {
      approve(false);
      setSettingsOpen(false);
    }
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
  const notice = (offline || error || s?.issue) && (
    <div className="bench-notice" role="alert">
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
    !!offline || busy.check || busy.start || busy.model || busy.control || busy.stop;
  const device = (k: "camera_id" | "mic_id") => (
    <label className="bench-field">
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
  const available = !frozen && (prepare || active);
  const faceEnabled = active ? s.video.face_enabled : config.face_enabled;
  const isMuted = id ? !!s?.audio.muted : muted;
  const faceList = Array.isArray(faces?.faces) ? faces.faces : null;
  const voiceList = Array.isArray(voices?.models) ? voices.models : null;
  const voicePicker = (
    <label className="bench-field">
      音色模型
      <select
        disabled={!available || !voiceList?.length}
        value={voices?.selected ?? ""}
        onChange={(e) => choose(false, e.target.value)}
      >
        <option value="" disabled>
          {!voiceList ? "列表不可用" : voiceList.length ? "请选择" : "请先在模型库导入"}
        </option>
        {voiceList?.map((m: any) => (
          <option key={m.id} value={m.id}>{m.name || m.id}</option>
        ))}
      </select>
    </label>
  );
  const voiceSwitch = (
    <div className="bench-segments" role="group" aria-label="声音模式">
      {["raw", "ai"].map((v) => (
        <button
          key={v}
          aria-pressed={mode === v}
          disabled={!available}
          onClick={() => {
            if (mode !== v) active ? control({ voice_mode: v }) : update({ voice_mode: v });
          }}
        >
          {v === "ai" ? "AI 变声" : "原声"}
        </button>
      ))}
    </div>
  );
  const faceSwitch = (
    <label className="bench-switch">
      换脸
      <input
        type="checkbox"
        role="switch"
        disabled={!available}
        checked={faceEnabled}
        onChange={(e) => {
          const face_enabled = e.target.checked;
          if (face_enabled || consent())
            active ? control({ face_enabled }) : update({ face_enabled });
        }}
      />
    </label>
  );
  const wizard = (
    <section className="card stack">
      <h2>同步向导 · {mode === "ai" ? "变声" : "原声"}</h2>
      <div>1. 空闲或就绪时测量。面对镜头拍手，再检查偏差。</div>
      <button
        disabled={frozen || !idle || busy.sync || sync?.status === "measuring"}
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
            disabled={frozen || !active || busy.sync || sync?.status === "measuring"}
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
    <div className="studio-bench">
      <Preview />
      <footer className="bench-dock card">
        {!settingsOpen && notice}
        <div className="bench-status" role="status">
          <strong>通话 · {confirmed ? "本机输出中" : (states[s?.state] ?? "未知")}</strong>
          <small>
            {confirmed
              ? `${s.video.face_enabled ? "换脸" : "原画"} · ${s.audio.muted ? "静音" : s.audio.actual === "ai" ? "变声" : "原声"}`
              : prepare
                ? ready
                  ? "已通过检查，请主动开始"
                  : "选择设备和模型，然后检查设备"
                : active ? "QQ：OBS2MF 和 CABLE Output" : ""}
          </small>
        </div>
        {active && ["audio", "video"].map((retry) => (
          <button key={retry} disabled={frozen} onClick={() => control({ retry })}>
            {retry === "audio" ? "重试音频" : "重试视频"}
          </button>
        ))}
        <button
          disabled={busy.mute || (!id && !prepare)}
          aria-pressed={isMuted}
          onClick={() => id ? control({ muted: !s?.audio.muted }, "mute") : mute(!muted)}
        >
          <Icon d={isMuted ? "M3 3l18 18M9 9v3a3 3 0 0 0 5 2m1-4V5a3 3 0 0 0-5-2M5 11v1a7 7 0 0 0 12 5m2-4v-2M12 19v3" : "M9 5a3 3 0 0 1 6 0v7a3 3 0 0 1-6 0zM5 11v1a7 7 0 0 0 14 0v-1M12 19v3"} />
          {isMuted ? "取消静音" : "静音"}
        </button>
        {stopping ? (
          <button className="bench-stop" disabled={busy.stop} onClick={stop}>
            <Icon d="M6 6h12v12H6z" />
            {action === "retry_stop" ? "重试停止" : "停止"}
          </button>
        ) : (
          <button
            className="primary"
            disabled={!prepare || frozen}
            onClick={() => {
              if (!ready) check();
              else if (config.face_enabled || consent()) send("start", { ...config, muted });
            }}
          >
            <Icon d={ready ? "M6 4l14 8-14 8z" : "M12 2l9 4v5c0 5-5 9-9 11-4-2-9-6-9-11V6zM8 12l3 3 5-6"} />
            {ready ? "开始通话" : action === "retry_check" ? "重新检查" : "检查设备"}
          </button>
        )}
      </footer>
      <aside className="bench-rail card" aria-label="效果控制">
        <section className="bench-effects">
          <div className="bench-line">
            <h2><Icon d="M3 5h18v14H3zM3 16l6-6 5 5 3-3 4 4" />画面效果</h2>
            {faceSwitch}
          </div>
          {device("camera_id")}
        </section>
        <section className="bench-models">
          <div className="bench-line">
            <h2>选择人脸模型</h2>
            <button className="bench-link" onClick={load} disabled={busy.model} aria-label="刷新模型" title="刷新模型">
              <Icon d="M21 10a9 9 0 1 0-2 8M21 4v6h-6" />
            </button>
          </div>
          <div className="bench-gallery">
            {faceList?.map((face: any) => {
              const selected = face.id === faces.active_face_id;
              return (
                <button
                  key={face.id}
                  className="bench-face"
                  disabled={!available}
                  aria-pressed={selected}
                  title={face.name || face.id}
                  onClick={() => !selected && choose(true, face.id)}
                >
                  <span className="bench-photo">
                    <img src={"/api/models/faces/thumb?id=" + encodeURIComponent(face.id)}
                      alt="" loading="lazy" onError={(e) => { e.currentTarget.hidden = true; }} />
                    {selected && <Icon d="M5 12l5 5 9-10" />}
                  </span>
                  <span>{face.name || face.id}</span>
                </button>
              );
            })}
            <button className="bench-add" onClick={onModels}>
              <span className="bench-photo"><Icon d="M12 4v16M4 12h16" /></span>
              导入模型
            </button>
            {!faceList?.length && <small>{faceList ? "暂无人脸模型，请在模型库导入。" : "人脸列表不可用，请刷新重试。"}</small>}
          </div>
        </section>
        <section className="bench-effects">
          <div className="bench-line">
            <h2><Icon d="M3 10v4m5-9v14m5-17v20m5-15v10m4-7v4" />声音效果</h2>
            {voiceSwitch}
          </div>
          {voicePicker}
          {active && s.audio.actual !== mode && <small>声音切换尚未确认</small>}
          <button className="bench-advanced" onClick={showSettings} aria-haspopup="dialog">
            <Icon d="M3 6h4m4 0h10M3 18h10m4 0h4M7 4h4v4H7zM13 16h4v4h-4z" />
            高级设置
            <Icon d="M9 6l6 6-6 6" />
          </button>
        </section>
      </aside>
      <dialog ref={dialog} className="bench-dialog" aria-labelledby="bench-title" onClose={() => setSettingsOpen(false)}>
        <div className="bench-line">
          <h2 id="bench-title">设备与高级设置</h2>
          <button aria-label="关闭" onClick={() => dialog.current?.close()}><Icon d="M6 6l12 12M6 18L18 6" /></button>
        </div>
        {settingsOpen && notice}
        <div className="bench-settings stack">
          <section className="card stack">
            <h2>设备</h2>
            {device("camera_id")}
            {device("mic_id")}
            <small>QQ 视频选择 OBS2MF，音频选择 CABLE Output。当前不支持独立试听。</small>
            {s?.checks.map((c: any) => (
              <small key={c.id}>{c.ok ? "通过" : "未通过"} · {c.id}：{c.message}</small>
            ))}
          </section>
          <section className="card stack">
            <h2>性能偏好</h2>
            <div className="row">
              {["auto", "fixed"].map((v) => (
                <button key={v} disabled={!active || frozen} onClick={() => control({ performance_mode: v })}>
                  {v === "auto" ? "自动" : "固定"}
                </button>
              ))}
              {s?.performance?.reason && <span>性能提示：{String(s.performance.reason)}</span>}
            </div>
            <small>通话时可调整性能偏好。当前不支持画质增强调节。</small>
          </section>
          <VoiceSettings overview={ctx.overview} />
          {wizard}
        </div>
      </dialog>
    </div>
  );
}
