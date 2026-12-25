import { useCallback, useEffect, useState } from "react";
import { api, fmt, fmtUptime, post } from "../api";
import type { Ctx } from "../App";

function Spark({ data, color = "var(--accent)", max, unit = "" }: { data: number[]; color?: string; max?: number; unit?: string }) {
  const w = 220, h = 46;
  const pts = data.filter((v) => typeof v === "number" && !Number.isNaN(v));
  if (pts.length < 2) return <svg className="spark" viewBox={`0 0 ${w} ${h}`} />;
  const mx = max ?? Math.max(...pts, 1);
  const step = w / (pts.length - 1);
  const d = pts.map((v, i) => `${i === 0 ? "M" : "L"}${(i * step).toFixed(1)},${(h - 2 - (Math.max(0, Math.min(mx, v)) / mx) * (h - 4)).toFixed(1)}`).join(" ");
  return (
    <svg className="spark" viewBox={`0 0 ${w} ${h}`} preserveAspectRatio="none">
      <path d={d} fill="none" stroke={color} strokeWidth="1.6" />
      <text x={w - 4} y={12} textAnchor="end" fontSize="10" fill="var(--muted)">{Math.round(pts[pts.length - 1])}{unit}</text>
    </svg>
  );
}

function Metric({ title, value, unit, note, cls, children }: any) {
  return (
    <div className={`stat ${cls || ""}`}>
      <div className="label">{title}</div>
      <div className="value">{value} {unit && <small>{unit}</small>}</div>
      {note && <div className="note">{note}</div>}
      {children}
    </div>
  );
}

export default function Monitor({ ctx }: { ctx: Ctx }) {
  const { metrics: m, overview, refresh, toast } = ctx;
  const [history, setHistory] = useState<any[]>([]);
  const [probe, setProbe] = useState<any>(null);
  const [probeBusy, setProbeBusy] = useState(false);

  const loadHistory = useCallback(async () => {
    try {
      const r = await api("/api/metrics/history?n=300");
      setHistory(r.history || []);
    } catch { /* ignore */ }
  }, []);
  const loadProbe = useCallback(async () => {
    try { setProbe(await api("/api/video/probe")); } catch { /* ignore */ }
  }, []);
  useEffect(() => {
    loadHistory(); loadProbe();
    const t1 = window.setInterval(loadHistory, 2000);
    const t2 = window.setInterval(loadProbe, 2000);
    return () => { window.clearInterval(t1); window.clearInterval(t2); };
  }, [loadHistory, loadProbe]);

  const runProbe = async (mode: string) => {
    setProbeBusy(true);
    try {
      await post("/api/video/probe", { mode, samples: 30 });
      toast("延迟探针已启动（需模拟源带时间码，约 10-20 秒）");
    } catch (e: any) { toast(e.message, false); }
    setTimeout(() => { setProbeBusy(false); loadProbe(); }, 3000);
  };

  if (!m) return <div className="hint">正在采集指标…</div>;
  const cpu = m.cpu || {}, mem = m.mem || {}, gpu = m.gpu || {}, procs = m.processes || {};
  const v = m.video || {}, a = m.audio || {}, net = m.network || {}, sync = m.sync || {}, conn = m.connection || {};
  const pipe = v.pipeline || {};
  const sk = sync.skew_after_ms !== null && sync.skew_after_ms !== undefined ? sync.skew_after_ms : null;
  const series = (key: string) => history.map((h) => h[key]).filter((x) => typeof x === "number");

  return (
    <div className="stack">
      <div className="section-title"><h2>硬件与推理后端</h2><div className="line" /></div>
      <div className="grid cols-4">
        <Metric title="CPU 使用率" value={fmt(cpu.pct, 1)} unit="%" note={`${cpu.cores ?? "—"} 逻辑核心 · 进程后端 ${fmt(procs.backend_cpu_pct, 1)}%`} cls={(cpu.pct ?? 0) > 90 ? "warn" : ""}>
          <Spark data={series("cpu")} color="var(--ok)" max={100} unit="%" />
        </Metric>
        <Metric title="CPU 温度" value={cpu.temp_c !== null && cpu.temp_c !== undefined ? fmt(cpu.temp_c, 1) : "不可用"}
          unit={cpu.temp_c !== null && cpu.temp_c !== undefined ? "°C" : ""} note={cpu.temp_note || "来源：ACPI Thermal Zone 计数器"} />
        <Metric title="GPU 使用率（RX 6900 XT）" value={fmt(gpu.util_pct, 1)} unit="%" note="来源：Windows PDH GPU Engine 计数器（按引擎聚合取最大值）">
          <Spark data={series("gpu")} color="var(--accent-2)" max={100} unit="%" />
        </Metric>
        <Metric title="GPU 温度" value="不可用" note={gpu.temp_note} />
        <Metric title="显存占用（专用显存）" value={fmt(gpu.vram_used_mb, 0)} unit={`MB / ${gpu.vram_total_mb ?? 16384} MB`}
          note={`总占用（全系统）· DLC ${fmt(procs.dlc_vram_mb, 0)} MB · 变声 ${fmt(procs.voice_vram_mb, 0)} MB`} cls={(gpu.vram_used_mb ?? 0) > 15000 ? "warn" : ""}>
          <Spark data={series("vram")} color="var(--warn)" max={16384} unit=" MB" />
        </Metric>
        <Metric title="内存占用" value={fmt(mem.used_mb, 0)} unit={`MB / ${fmt(mem.total_mb, 0)} MB`} note={`已用 ${fmt(mem.pct, 1)}% · DLC 进程 ${fmt(procs.dlc_rss_mb, 0)} MB · 变声进程 ${fmt(procs.voice_rss_mb, 0)} MB`} cls={(mem.pct ?? 0) > 90 ? "warn" : ""}>
          <Spark data={series("mem")} color="var(--ok)" max={100} unit="%" />
        </Metric>
        <Metric title="换脸推理后端" value={pipe.dlc ? "DirectML" : "—"} note={`Deep-Live-Cam · onnxruntime-directml 1.21.0 · det_size 640${pipe.dlc_pids?.length ? ` · PID ${pipe.dlc_pids.join(",")}` : ""}`} />
        <Metric title="变声推理后端" value={a.backend || "—"} note={a.engine?.description || "vcclient-server v3 · ONNX Runtime DirectML"} />
        <Metric title="服务运行时间" value={fmtUptime(m.uptime_sec)} note={`视频链路 ${pipe.dlc ? "运行中" : "已停止"} · 变声服务 ${conn.voice_service === false ? "不可达" : (a.state || "—")}`} />
      </div>

      <div className="section-title"><h2>视频链路</h2><div className="line" /></div>
      <div className="grid cols-4">
        <Metric title="视频处理帧率（DLC）" value={fmt(v.proc_fps, 1)} unit="FPS" note={`分辨率 ${v.res || "—"} · 日志更新于 ${v.fps_age_sec ?? "—"} 秒前`} cls={(v.proc_fps ?? 0) >= 30 ? "ok" : (v.proc_fps !== null && (v.proc_fps ?? 0) < 20 ? "warn" : "")}>
          <Spark data={series("vfps")} color="var(--accent)" max={60} unit=" FPS" />
        </Metric>
        <Metric title="视频输入帧率（上游）" value="不可用" note="上游笔记本 ffmpeg 推流未向本机上报采集帧率；DLC 日志只给出处理后帧率" />
        <Metric title="换脸推理耗时（worker 内实测）" value={fmt(v.infer_ms_p50, 1)} unit="ms" note={`P99 ${fmt(v.infer_ms_p99, 1)} ms · 最大 ${fmt(v.infer_ms_max, 1)} ms · 来自 DLC 日志 [live-lat]（采集出队→处理完成）`} cls={(v.infer_ms_p50 ?? 0) > 50 ? "warn" : "ok"} />
        <Metric title="视频端到端延迟" value={fmt(v.latency_ms, 0)} unit="ms" note={v.latency_ms !== null ? `来源：${v.latency_note}` : "不可用：需带时间码的模拟源并运行探针"} />
      </div>
      <div className="card stack">
        <div className="row">
          <h2>延迟探针</h2>
          <span className="hint">用带时间码的模拟源测真实端到端延迟（不含真实摄像头与浏览器渲染）</span>
          <div style={{ flex: 1 }} />
          <button className="small" disabled={probeBusy || probe?.running} onClick={() => runProbe("window")}>测 window（换脸窗口）</button>
          <button className="small" disabled={probeBusy || probe?.running} onClick={() => runProbe("stream")}>测 stream（回传流）</button>
        </div>
        {probe?.running && <div className="warn-text">探针运行中…</div>}
        {probe?.result && (
          <div className="logbox">{probe.result.out}</div>
        )}
        {!probe?.result && <div className="hint">尚未运行探针。先启动模拟摄像头（POST /api/video/simulator {"{action:'start'}"} 或脚本 scripts/cam_simulator.py）再测量。</div>}
      </div>

      <div className="section-title"><h2>音频链路</h2><div className="line" /></div>
      <div className="grid cols-4">
        <Metric title="变声推理耗时 P50 / P99" value={fmt(a.proc_ms_p50, 1)} unit="ms" note={`P99 ${fmt(a.proc_ms_p99, 1)} ms · 最大 ${fmt(a.proc_ms_max, 1)} ms · 块长 ${fmt(a.engine?.chunk_sec, 2)} s`} cls={(a.proc_ms_p99 ?? 0) > (a.engine?.chunk_sec ? a.engine.chunk_sec * 1000 : 9999) ? "warn" : "ok"}>
          <Spark data={series("audio_p50")} color="var(--accent-2)" max={200} unit=" ms" />
        </Metric>
        <Metric title="音频端到端延迟" value={fmt(a.latency_ms, 0)} unit="ms" note={`客户端往返 P50 ${fmt(a.client_rtt_p50, 1)} ms（浏览器实测）· 播放缓冲 ${fmt(a.playout_ms, 0)} ms`} cls={(a.latency_ms ?? 9999) <= 250 ? "ok" : "warn"}>
          <Spark data={series("audio_lat")} color="var(--ok)" max={500} unit=" ms" />
        </Metric>
        <Metric title="推理超时 / 输入丢弃" value={`${a.deadline_misses ?? "—"} / ${fmt(a.input_dropped_ms, 0)} ms`} note={`超时=处理超过块长次数（会由积压上限吸收）；丢弃=积压超过上限被丢弃的输入时长`} cls={(a.deadline_misses ?? 0) > 5 ? "warn" : ""} />
        <Metric title="缓冲队列 / 欠载" value={`${fmt(a.queued_ms, 1)} ms`} note={`服务器 ws 积压 ${fmt(a.queued_ms, 1)} ms · 输出队列 ${fmt(a.output_queue_ms, 1)} ms · 客户端欠载 ${a.underruns ?? 0} 次 · 服务器丢弃 ${fmt(a.ws_dropped_ms, 1)} ms`} />
        <Metric title="原始 / 处理后电平" value={`${fmt(a.input_db, 1)} / ${fmt(a.output_db, 1)}`} unit="dBFS" note="来自实际转发的 PCM 块" />
        <Metric title="音频链路状态" value={a.connected ? (a.mode === "ai" ? "AI 变声" : "直通") : "客户端未连接"} note={`vcclient 状态 ${a.state || "—"} · 模型 ${overview?.voice?.service?.model || "—"} · 录制 ${a.recording ? "中" : "关"}`} cls={a.connected ? "ok" : ""}>
          <Spark data={series("queued")} color="var(--warn)" max={200} unit=" ms" />
        </Metric>
      </div>

      <div className="section-title"><h2>网络与同步</h2><div className="line" /></div>
      <div className="grid cols-4">
        <Metric title="网络 RTT（台式机→笔记本）" value={fmt(net.rtt_ms, 0)} unit="ms" note={`ping ${net.peer} · 抖动 ${fmt(net.jitter_ms, 1)} ms · 丢包 ${fmt(net.loss_pct, 0)}%`} cls={(net.rtt_ms ?? 0) > 100 ? "err" : ((net.rtt_ms ?? 0) > 40 ? "warn" : "ok")}>
          <Spark data={series("rtt")} color="var(--warn)" max={800} unit=" ms" />
        </Metric>
        <Metric title="Tailscale 吞吐" value={net.io ? `${fmt(net.io.rx_kbps, 0)} / ${fmt(net.io.tx_kbps, 0)}` : "不可用"} unit="KB/s" note="rx / tx（Tailscale 接口）" />
        <Metric title="音视频同步偏差（补偿后）" value={sk !== null ? fmt(Math.abs(sk), 0) : "不可用"} unit={sk !== null ? "ms" : ""} note={`补偿前 ${fmt(sync.skew_ms, 0)} ms · 自动 ${sync.auto ? "开" : "关"} · 音频补偿 ${fmt(sync.audio_delay_ms, 0)} ms · 手动偏移 ${fmt(sync.manual_offset_ms, 0)} ms`} cls={sk !== null && Math.abs(sk) <= 40 ? "ok" : (sk !== null && Math.abs(sk) <= 80 ? "warn" : "")} />
        <Metric title="连接状态" value={conn.video_pipeline === "running" ? "正常" : (conn.video_pipeline || "—")} note={`视频链路 ${conn.video_pipeline || "未知"} · 变声服务 ${conn.voice_service == null ? "未知" : conn.voice_service ? "在线" : "不可达"} · 音频客户端 ${conn.audio_client == null ? "未知" : conn.audio_client ? "已连接" : "未连接"} · 笔记本 ${conn.laptop_online == null ? "未知" : conn.laptop_online ? "在线" : "离线"}`} cls={conn.video_pipeline === "running" ? "ok" : "warn"} />
      </div>
    </div>
  );
}
