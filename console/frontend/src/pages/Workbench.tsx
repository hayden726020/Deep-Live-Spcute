import { QQOutputs } from "./QQOutputs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api, fmt, patch, post } from "../api";
import { AudioClient, AudioClientStats, listDevices } from "../audio";
import type { Ctx } from "../App";

const RES = [
  { label: "480P (854×480)", w: 854, h: 480 },
  { label: "720P (1280×720)", w: 1280, h: 720 },
  { label: "1080P (1920×1080)", w: 1920, h: 1080 },
];

function Preview({ which, title, badge, badgeCls, active }: { which: string; title: string; badge: string; badgeCls: string; active: boolean }) {
  const [ver, setVer] = useState(0);
  const [failed, setFailed] = useState(false);
  const [frames, setFrames] = useState(0);
  useEffect(() => {
    setFailed(false);
    const t = window.setInterval(() => setFrames((f) => f + 1), 1000);
    return () => window.clearInterval(t);
  }, [ver]);
  return (
    <div>
      <div className="row between" style={{ marginBottom: 6 }}>
        <h3>{title}</h3>
        <span className="hint">MJPEG 实时预览</span>
      </div>
      <div className="preview-wrap">
        {active ? (
          <img key={ver} src={`/api/video/preview/${which}?v=${ver}`} alt={title}
            onError={() => { setFailed(true); window.setTimeout(() => setVer((v) => v + 1), 2500); }} />
        ) : (
          <div className="preview-empty">未采集（启动视频链路并在笔记本上推流后显示）</div>
        )}
        <div className={`preview-badge ${badgeCls}`}>{badge}</div>
        {active && failed && <div className="preview-empty" style={{ alignItems: "flex-end", paddingBottom: 12 }}>画面中断，重连中…</div>}
      </div>
    </div>
  );
}

export default function Workbench({ ctx }: { ctx: Ctx }) {
  const { overview, metrics, refresh, toast } = ctx;
  const [busy, setBusy] = useState<string | null>(null);
  const st = overview?.state;
  const vs = overview?.video?.state || {};
  const vc = st?.voice || {};
  const pipe = overview?.video?.pipeline || {};

  // ---- 视频参数 ----
  const [resIdx, setResIdx] = useState(1);
  const [fpsCap, setFpsCap] = useState(0);
  const [faceId, setFaceId] = useState("");
  useEffect(() => {
    if (!overview) return;
    const i = RES.findIndex((r) => r.w === vs.width && r.h === vs.height);
    if (i >= 0) setResIdx(i);
    setFpsCap(Number(vs.fps_cap || 0));
    if (vs.face_id) setFaceId(vs.face_id);
  }, [overview?.video?.state?.width, overview?.video?.state?.height, vs.face_id]);

  const faces: any[] = overview?.faces || [];

  // ---- 变声 ----
  const [voiceModels, setVoiceModels] = useState<any[]>([]);
  const [selectedModel, setSelectedModel] = useState<string>("");
  const loadVoiceModels = useCallback(async () => {
    try {
      const r = await api("/api/voice/models");
      setVoiceModels(r.models || []);
      if (r.selected) setSelectedModel(r.selected);
      else if (r.models?.length && !selectedModel) setSelectedModel(r.models[0].id);
    } catch { /* 服务未启动 */ }
  }, [selectedModel]);
  useEffect(() => { loadVoiceModels(); }, [loadVoiceModels, overview?.voice?.service?.state, overview?.voice?.service?.model]);
  useEffect(() => {
    if (overview?.voice?.service?.model) setSelectedModel(overview.voice.service.model);
  }, [overview?.voice?.service?.model]);

  const [voiceParams, setVoiceParams] = useState<any>({});
  useEffect(() => {
    if (!st?.voice || Object.keys(voiceParams).length) return;
    setVoiceParams({
      pitch_shift: Number(vc.pitch_shift ?? 0), input_gain_db: Number(vc.input_gain_db ?? 0),
      output_gain_db: Number(vc.output_gain_db ?? 0), chunk_sec: Number(vc.chunk_sec ?? 0.12),
      context_sec: Number(vc.context_sec ?? 0.4), index_ratio: Number(vc.index_ratio ?? 0),
      protect: Number(vc.protect ?? 0.5), backend: vc.backend || "directml",
    });
  }, [vc, voiceParams]);
  const setParam = (k: string, v: any) => setVoiceParams((p: any) => ({ ...p, [k]: v }));

  const [devices, setDevices] = useState<{ mics: MediaDeviceInfo[]; speakers: MediaDeviceInfo[] }>({ mics: [], speakers: [] });
  const [reduceBreath, setReduceBreath] = useState(() => localStorage.getItem("reduceBreath") !== "off");
  const isShimeng = overview?.voice?.service?.model === "shimeng-150";
  const gentleTone = overview?.voice?.service?.model === "zhirou-150";
  const brightnessKey = isShimeng ? "shimengSoft" : gentleTone ? "zhirou150Gentle" : "bright241";
  const [bright, setBright] = useState(false);
  useEffect(() => {
    const stored = localStorage.getItem(brightnessKey);
    const on = stored === null ? (gentleTone || isShimeng) : stored === "on";
    setBright(on);
    if (clientRef.current) {
      clientRef.current.softTone = isShimeng;
      clientRef.current.lowShelfDb = isShimeng ? -3.2 : 0;
      clientRef.current.previewGain = isShimeng ? 2.51 : 1;
      clientRef.current.gentleTone = gentleTone;
      clientRef.current.setBright(on);
    }
  }, [brightnessKey, gentleTone, isShimeng]);
  const [micId, setMicId] = useState("");
  const [spkId, setSpkId] = useState("");
  useEffect(() => { listDevices().then(setDevices).catch(() => {}); }, []);
  useEffect(() => {
    if (!micId && devices.mics.length) setMicId(devices.mics[0].deviceId);
  }, [devices, micId]);

  // ---- 音频客户端 ----
  const clientRef = useRef<AudioClient | null>(null);
  const [audioRunning, setAudioRunning] = useState(false);
  const [audioStats, setAudioStats] = useState<Partial<AudioClientStats>>({ connected: false, ready: false, mode: null });
  const [playoutMs, setPlayoutMs] = useState(80);
  const [meterIn, setMeterIn] = useState<number | null>(null);
  const [meterOut, setMeterOut] = useState<number | null>(null);

  const startAudio = async () => {
    if (clientRef.current) return;
    const c = new AudioClient({ deviceId: micId || undefined, sinkId: spkId || undefined, playoutMs });
    c.reduceBreath = reduceBreath;
    c.softTone = isShimeng;
    c.lowShelfDb = isShimeng ? -3.2 : 0;
    c.previewGain = isShimeng ? 2.51 : 1;
    c.gentleTone = gentleTone;
    c.setBright(bright);
    clientRef.current = c;
    c.onStatus = (s) => setAudioStats((p) => ({ ...p, ...s }));
    c.onStats = (s) => {
      setAudioStats((p) => ({ ...p, ...s }));
      if (s.inputLevel !== undefined) setMeterIn(s.inputLevel);
      if (s.outputLevel !== undefined) setMeterOut(s.outputLevel);
    };
    try {
      await c.start(!!vc.enabled);
      c.startStatsLoop();
      setAudioRunning(true);
      toast("音频客户端已启动：请佩戴耳机，避免扬声器回授啸叫");
    } catch (e: any) {
      clientRef.current = null;
      toast("启动音频客户端失败: " + (e.message || e), false);
    }
  };
  const stopAudio = async () => {
    await clientRef.current?.stop();
    clientRef.current = null;
    setAudioRunning(false);
    setAudioStats({ connected: false, ready: false, mode: null });
    setMeterIn(null); setMeterOut(null);
  };
  useEffect(() => () => { clientRef.current?.stop(); }, []);

  // ---- 同步 ----
  const syncCfg = st?.sync || {};
  const [autoSync, setAutoSync] = useState(true);
  const [manualOffset, setManualOffset] = useState(0);
  useEffect(() => { setAutoSync(syncCfg.auto !== false); setManualOffset(Number(syncCfg.manual_offset_ms || 0)); }, [st?.sync?.auto]);
  const applySync = async (auto: boolean, offset: number) => {
    try {
      await post("/api/sync", { auto, manual_offset_ms: offset });
      refresh();
    } catch (e: any) { toast(e.message, false); }
  };

  const run = async (name: string, fn: () => Promise<any>, okMsg?: string) => {
    setBusy(name);
    try {
      const r = await fn();
      const log = r?.log ? "\n" + r.log.filter(Boolean).join("\n") : (r?.out ? "\n" + String(r.out).slice(-300) : "");
      const success = r?.ok !== false && r?.voice_ok !== false;
      toast((success ? okMsg || "完成" : name + "未全部完成") + log, success);
    } catch (e: any) {
      toast(`${name}失败: ${e.message || e}`, false);
    } finally {
      setBusy(null);
      refresh();
      loadVoiceModels();
    }
  };

  const mp = metrics?.audio || {};
  const syncMeasured = metrics?.sync || {};
  const rec = metrics?.audio?.recording || overview?.recording?.active;

  const faceBadge = pipe?.dlc ? "AI 换脸中" : "AI 换脸关闭 · 原始画面";
  const voiceRunning = overview?.voice?.service?.state === "running" && vc.enabled;

  const decodedChunk = useMemo(() => [
    { v: 0.06, t: "60ms（更低延迟，负载高）" }, { v: 0.08, t: "80ms（低延迟）" },
    { v: 0.12, t: "120ms（实测零超时）" }, { v: 0.16, t: "160ms（最稳）" },
  ], []);

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="card">
        <div className="row between">
          <div className="row">
            <button className="primary" disabled={busy !== null}
              onClick={() => run("一键启动", () => post("/api/system/start-all", { width: RES[resIdx].w, height: RES[resIdx].h, voice: !!vc.enabled }), "已启动全部任务")}>
              {busy === "一键启动" ? "启动中…" : "▶ 一键启动全部"}
            </button>
            <button className="danger" disabled={busy !== null}
              onClick={() => run("一键停止", () => post("/api/system/stop-all"), "已停止全部任务")}>■ 一键停止全部</button>
            <select value={overview?.state?.preset || "balanced"} onChange={(e) => run("切换预设", () => post("/api/system/preset", { preset: e.target.value }), "预设已切换")}>
              {Object.entries(overview?.presets || {}).map(([k, p]: any) => (
                <option key={k} value={k}>{p.label}模式{p.note ? ` · ${p.note}` : ""}</option>
              ))}
            </select>
          </div>
          <div className="row">
            <span className={`chip ${rec ? "ok" : ""}`}><span className="led" />{rec ? "录制中" : "未录制"}</span>
            {!rec ? (
              <button className="small" onClick={() => run("开始录制", () => post("/api/record/start"), "录制已开始")}>开始录制</button>
            ) : (
              <button className="small danger" onClick={() => run("停止录制", () => post("/api/record/stop"), "录制已停止")}>停止并保存</button>
            )}
          </div>
        </div>
      </div>

      <QQOutputs data={overview?.qq} />
      <div className="grid cols-2">
        {/* ---------------- 视频 ---------------- */}
        <div className="card stack">
          <div className="card-head">
            <h2>实时换脸</h2>
            <div className="row">
              <span className={`chip ${pipe?.dlc ? "ok" : ""}`}><span className="led" />{pipe?.dlc ? `DLC 运行中 · ${fmt(metrics?.video?.proc_fps, 1)} FPS · 推理 ${fmt(metrics?.video?.infer_ms_p50, 1)} ms` : "未运行"}</span>
              <label className="switch" title="AI 换脸开关">
                <input type="checkbox" checked={!!pipe?.dlc} disabled={busy !== null}
                  onChange={(e) => run(e.target.checked ? "开启换脸" : "关闭换脸", () => post("/api/video/face-toggle", { on: e.target.checked }), e.target.checked ? "AI 换脸已开启" : "AI 换脸已关闭（显示原始画面）")} />
                <span className="slider" />
              </label>
            </div>
          </div>
          <div className="grid cols-2" style={{ gap: 10 }}>
            <Preview which="original" title="原始画面" badge="原始摄像头" badgeCls="raw" active={!!pipe?.mediamtx} />
            <Preview which="swapped" title="处理后画面" badge={faceBadge} badgeCls={pipe?.dlc ? "ai" : "raw"} active={!!pipe?.dlc} />
          </div>
          <div className="row">
            <label className="field"><span>分辨率</span>
              <select value={resIdx} onChange={(e) => setResIdx(Number(e.target.value))}>
                {RES.map((r, i) => <option key={r.label} value={i}>{r.label}</option>)}
              </select>
            </label>
            <label className="field"><span>推理帧率上限</span>
              <select value={fpsCap} onChange={(e) => setFpsCap(Number(e.target.value))}>
                <option value={0}>不限（处理多少算多少）</option>
                <option value={15}>15 FPS</option>
                <option value={24}>24 FPS</option>
                <option value={30}>30 FPS</option>
              </select>
            </label>
            <label className="field"><span>人脸素材</span>
              <select value={faceId} onChange={(e) => setFaceId(e.target.value)}>
                <option value="">（沿用当前）</option>
                {faces.map((f) => <option key={f.id} value={f.id}>{f.name}{f.kind === "builtin" ? "（示例）" : ""}</option>)}
              </select>
            </label>
          </div>
          <div className="row">
            <button disabled={busy !== null} onClick={() => run("应用视频参数", () => post("/api/video/start", { width: RES[resIdx].w, height: RES[resIdx].h, fps_cap: fpsCap, face_id: faceId }), "视频参数已应用")}>应用视频参数并启动</button>
            <button disabled={busy !== null || !faceId || faceId === vs.face_id} onClick={() => run("切换人脸", () => post("/api/video/face", { face_id: faceId }), "人脸素材已切换")}>切换人脸</button>
            <button className="ghost" disabled={busy !== null} onClick={() => run("停止视频", () => post("/api/video/stop"), "视频链路已停止")}>停止视频链路</button>
          </div>
          <div className="hint">
            上游采集由笔记本 <code>laptop-client/start-camera-push.bat</code> 推流到 MediaMTX（RTSP <code>{overview?.server?.rtsp_in}</code>）。
            换脸关闭时预览切到原始画面并明确标注；AI 失败时不会自动回退原始输出。
          </div>
        </div>

        {/* ---------------- 变声 ---------------- */}
        <div className="card stack">
          <div className="card-head">
            <h2>实时变声</h2>{overview?.voice?.service?.model === "shimeng-150" && <small>AI 变声 · 角色配音：可可味 · 语音模型训练者：Richopera</small>}{overview?.voice?.service?.model === "zhirou-150" && <small>AI 变声 · 角色配音：酒儿 · 语音模型训练者：Richopera</small>}{overview?.voice?.service?.model === "model-2" && <small>あみたろ音色转换 · 非本人发声</small>}
            <div className="row">
              <span className={`chip ${voiceRunning ? "ok" : ""}`}><span className="led" />{voiceRunning ? `AI 变声运行中 · ${mp.backend || vc.backend || ""}` : (vc.enabled ? "变声启动中" : "直通（未变声）")}</span>
              <label className="switch" title="AI 变声开关">
                <input type="checkbox" checked={!!vc.enabled} disabled={busy !== null}
                  onChange={(e) => run(e.target.checked ? "开启变声" : "关闭变声", () => post("/api/audio/mode", { enabled: e.target.checked }), e.target.checked ? "AI 变声已开启" : "AI 变声已关闭（原始音频直通）")} />
                <span className="slider" />
              </label>
            </div>
          </div>
          <div className="row">
            <label className="field" style={{ flex: 2 }}>
              <span>音色模型（已选中的会在 vcclient 中加载）</span>
              <select value={selectedModel} onChange={(e) => setSelectedModel(e.target.value)}>
                {voiceModels.map((m) => <option key={m.id} value={m.id}>{m.name} · {m.sample_rate / 1000}kHz{m.has_f0 ? " · F0" : ""}</option>)}
                {!voiceModels.length && <option value="">（尚无音色模型，请到模型管理导入）</option>}
              </select>
            </label>
            <button className="small" disabled={!selectedModel || busy !== null}
              onClick={() => run("加载音色模型", () => post(`/api/voice/models/${encodeURIComponent(selectedModel)}/select`), "音色模型已加载")}>加载模型</button>
          </div>
          <div className="row">
            <label className="field"><span>麦克风</span>
              <select value={micId} onChange={(e) => setMicId(e.target.value)}>
                {devices.mics.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "麦克风"}</option>)}
              </select>
            </label>
            <label className="field"><span>输出设备（试听）</span>
              <select value={spkId} onChange={(e) => setSpkId(e.target.value)}>
                <option value="">系统默认输出</option>
                {devices.speakers.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label || "扬声器"}</option>)}
              </select>
            </label>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <label><input type="checkbox" checked={bright} onChange={e => {
                const on = e.target.checked;
                setBright(on);
                localStorage.setItem(brightnessKey, on ? "on" : "off");
                clientRef.current?.setBright(on);
              }} /> 清甜提亮（仅变声试听）</label>
              <label><input type="checkbox" checked={reduceBreath} onChange={e => {
                const on = e.target.checked;
                setReduceBreath(on);
                localStorage.setItem("reduceBreath", on ? "on" : "off");
                if (clientRef.current) clientRef.current.reduceBreath = on;
              }} /> 气声抑制（仅变声试听）</label>
              {!audioRunning ? (
                <button className="primary" onClick={startAudio}>{vc.enabled ? "开始试听（变声）" : "开始试听（原声）"}</button>
              ) : (
                <button className="danger" onClick={stopAudio}>停止试听</button>
              )}
            </div>
          </div>
          <div className="row" style={{ gap: 16 }}>
            <div style={{ flex: 1 }}>
              <div className="hint">原始输入电平 {meterIn !== null ? `${meterIn} dBFS` : "—"}</div>
              <div className="meter"><div style={{ width: `${meterIn === null ? 0 : Math.max(0, Math.min(100, (meterIn + 60) / 60 * 100))}%` }} /></div>
            </div>
            <div style={{ flex: 1 }}>
              <div className="hint">处理后输出电平 {meterOut !== null ? `${meterOut} dBFS` : "—"}</div>
              <div className="meter out"><div style={{ width: `${meterOut === null ? 0 : Math.max(0, Math.min(100, (meterOut + 60) / 60 * 100))}%` }} /></div>
            </div>
          </div>
          <div className="row">
            <span className={`chip ${audioStats.connected && audioStats.mode === "ai" ? "ok" : ""}`}><span className="led" />{audioStats.connected ? (audioStats.mode === "ai" ? "音频链路已连接（AI 变声）" : "正在播放原声，请打开 AI 变声后再试听女声") : "音频客户端未连接"}</span>
            <span className="hint">客户端往返 P50 {fmt(audioStats.rttP50, 0)} ms · 欠载 {audioStats.underruns ?? 0} 次 · 缓冲 {audioStats.playoutMs ?? "—"} ms</span>
            {audioStats.error && <span className="err-text">{String(audioStats.error)}</span>}
          </div>
          <div className="row">
            <label className="field"><span>音高（半音）<b>{fmt(voiceParams.pitch_shift, 1)}</b></span>
              <input type="range" min={-12} max={12} step={0.5} value={voiceParams.pitch_shift ?? 0} onChange={(e) => setParam("pitch_shift", Number(e.target.value))} />
            </label>
            <label className="field"><span>输入增益 (dB)<b>{fmt(voiceParams.input_gain_db, 1)}</b></span>
              <input type="range" min={-24} max={24} step={1} value={voiceParams.input_gain_db ?? 0} onChange={(e) => setParam("input_gain_db", Number(e.target.value))} />
            </label>
            <label className="field"><span>输出音量 (dB)<b>{fmt(voiceParams.output_gain_db, 1)}</b></span>
              <input type="range" min={-24} max={24} step={1} value={voiceParams.output_gain_db ?? 0} onChange={(e) => setParam("output_gain_db", Number(e.target.value))} />
            </label>
          </div>
          <div className="row">
            <label className="field"><span>音频块长</span>
              <select value={voiceParams.chunk_sec ?? 0.12} onChange={(e) => setParam("chunk_sec", Number(e.target.value))}>
                {decodedChunk.map((c) => <option key={c.v} value={c.v}>{c.t}</option>)}
              </select>
            </label>
            <label className="field"><span>上下文长度</span>
              <select value={voiceParams.context_sec ?? 0.4} onChange={(e) => setParam("context_sec", Number(e.target.value))}>
                <option value={0.2}>0.20s</option><option value={0.3}>0.30s</option>
                <option value={0.4}>0.40s</option><option value={0.5}>0.50s</option><option value={0.56}>0.56s</option><option value={0.64}>0.64s</option>
              </select>
            </label>
            <label className="field"><span>推理后端</span>
              <select value={voiceParams.backend ?? "directml"} onChange={(e) => setParam("backend", e.target.value)}>
                <option value="directml">DirectML（RX 6900 XT）</option>
                <option value="cpu">CPU（Ryzen 5 5600）</option>
              </select>
            </label>
          </div>
          <div className="row">
            <label className="field"><span>Index 混合率<b>{fmt(voiceParams.index_ratio, 2)}</b></span>
              <input type="range" min={0} max={1} step={0.05} value={voiceParams.index_ratio ?? 0} onChange={(e) => setParam("index_ratio", Number(e.target.value))} />
            </label>
            <label className="field"><span>无声音保护<b>{fmt(voiceParams.protect, 2)}</b></span>
              <input type="range" min={0} max={0.5} step={0.01} value={voiceParams.protect ?? 0.5} onChange={(e) => setParam("protect", Number(e.target.value))} />
            </label>
            <div className="row" style={{ alignItems: "flex-end" }}>
              <button disabled={busy !== null} onClick={() => run("应用音频参数", () => patch("/api/voice/settings", voiceParams), "音频参数已应用")}>应用音频参数</button>
            </div>
          </div>
          <div className="hint">
            降噪/回声消除：本链路默认关闭浏览器侧降噪与自动增益（避免与模型重复处理造成失真）；如需降噪请在系统麦克风设置中只启用一个模块。
            实时处理耗时 P50 {fmt(mp.proc_ms_p50, 1)} ms · P99 {fmt(mp.proc_ms_p99, 1)} ms · 超时 {mp.deadline_misses ?? "—"} 次 · 丢弃 {fmt(mp.input_dropped_ms, 0)} ms
          </div>
        </div>
      </div>

      {/* ---------------- 同步 ---------------- */}
      <div className="card stack">
        <div className="card-head"><h2>音视频同步与延迟</h2>
          <span className={`chip ${Math.abs(Number(syncMeasured.skew_after_ms ?? syncMeasured.skew_ms ?? 0)) <= 80 ? "warn" : "err"}`} style={{ marginLeft: "auto" }}>
            <span className="led" />同步偏差 {syncMeasured.skew_after_ms !== null && syncMeasured.skew_after_ms !== undefined ? `${fmt(syncMeasured.skew_after_ms, 0)} ms（补偿后）` : (syncMeasured.skew_ms !== null && syncMeasured.skew_ms !== undefined ? `${fmt(syncMeasured.skew_ms, 0)} ms` : "不可用")}
          </span>
        </div>
        <div className="grid cols-4">
          <div className="stat"><div className="label">视频端到端延迟（时间码探针）</div><div className="value">{fmt(syncMeasured.video_latency_ms, 0)} <small>ms</small></div><div className="note">{metrics?.video?.latency_probe_age_sec != null ? `测量于 ${metrics.video.latency_probe_age_sec} 秒前` : "尚未测量（性能监控页可运行探针）"}</div></div>
          <div className="stat"><div className="label">音频端到端延迟（客户端往返+播放缓冲）</div><div className="value">{fmt(syncMeasured.audio_latency_ms, 0)} <small>ms</small></div><div className="note">客户端 RTT {fmt(mp.client_rtt_p50, 0)} ms + 缓冲 {fmt(mp.playout_ms ?? playoutMs, 0)} ms</div></div>
          <div className="stat"><div className="label">自动补偿的音频延迟</div><div className="value">{fmt(syncMeasured.audio_delay_ms, 0)} <small>ms</small></div><div className="note">偏差 {fmt(syncMeasured.skew_ms, 0)} ms（补偿前）</div></div>
          <div className="stat"><div className="label">手动偏移量</div><div className="value">{manualOffset} <small>ms</small></div><div className="note">正值让音频更晚播放</div></div>
        </div>
        <div className="row">
          <label className="switch"><input type="checkbox" checked={autoSync} onChange={(e) => { setAutoSync(e.target.checked); applySync(e.target.checked, manualOffset); }} /><span className="slider" /></label>
          <span>自动同步（按实测延迟给较快的一路补偿缓冲，避免长时漂移）</span>
          <div style={{ flex: 1 }} />
          <span className="hint">手动偏移</span>
          <input type="range" min={-300} max={300} step={10} value={manualOffset} style={{ width: 220 }}
            onChange={(e) => setManualOffset(Number(e.target.value))}
            onMouseUp={() => applySync(autoSync, manualOffset)} onTouchEnd={() => applySync(autoSync, manualOffset)} />
          <span className="mono" style={{ width: 64, textAlign: "right" }}>{manualOffset} ms</span>
        </div>
        <div className="hint">
          定义：视频延迟 = 笔记本端打时间码 → 台式机换脸 → 回传流被解码（scripts/latency_probe.py 实测）；音频延迟 = 客户端发送样本 → 收到转换后帧的往返（客户端按帧头 input_end 实测）+ 播放缓冲。
          真实摄像头不携带时间码时，视频延迟无法持续测量，页面显示「不可用」，不会用估算值冒充。
        </div>
      </div>
    </div>
  );
}
