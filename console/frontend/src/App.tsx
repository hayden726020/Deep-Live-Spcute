import { useCallback, useEffect, useRef, useState } from "react";
import { api, fmtUptime } from "./api";
import Workbench from "./pages/Workbench";
import Monitor from "./pages/Monitor";
import Models from "./pages/Models";
import SystemPage from "./pages/System";
import "./styles.css";

export type TabKey = "workbench" | "monitor" | "models" | "system";

export interface Ctx {
  overview: any;
  metrics: any;
  refresh: () => void;
  toast: (text: string, ok?: boolean) => void;
}

function Login({ onOk }: { onOk: () => void }) {
  const [token, setToken] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    setBusy(true); setErr("");
    try {
      await api("/api/auth/login", { method: "POST", body: JSON.stringify({ token }) });
      onOk();
    } catch (e: any) {
      setErr(e.message || "登录失败");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="login-wrap">
      <div className="login-card">
        <h1>DeepLive 实时 AI 音视频转换控制台</h1>
        <p>输入配对码（台式机 <code>D:\DeepLive\config\console-token.txt</code>，或台式机控制台「系统」页查看）。</p>
        <input type="password" placeholder="配对码 / 访问令牌" value={token}
          onChange={(e) => setToken(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") submit(); }} />
        <button className="primary" disabled={busy || !token} onClick={submit}>{busy ? "验证中…" : "进入控制台"}</button>
        {err && <div className="err-text" style={{ marginTop: 10 }}>{err}</div>}
        <div className="hint" style={{ marginTop: 14 }}>
          浏览器首次访问自签名证书会提示不安全，请选择「高级 → 继续访问」。麦克风仅在 HTTPS 下可用。
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [tab, setTab] = useState<TabKey>("workbench");
  const [overview, setOverview] = useState<any>(null);
  const [metrics, setMetrics] = useState<any>(null);
  const [toastText, setToastText] = useState<{ text: string; ok: boolean } | null>(null);
  const toastTimer = useRef<number | null>(null);

  const toast = useCallback((text: string, ok = true) => {
    setToastText({ text, ok });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastText(null), 5000);
  }, []);

  const checkAuth = useCallback(async () => {
    try {
      const r = await api("/api/auth/status");
      setAuthed(!!r.authenticated);
    } catch {
      setAuthed(false);
    }
  }, []);

  useEffect(() => { checkAuth(); }, [checkAuth]);
  useEffect(() => {
    const h = () => { setAuthed(false); setTab("workbench"); };
    window.addEventListener("dl-unauthorized", h);
    return () => window.removeEventListener("dl-unauthorized", h);
  }, []);

  const loadOverview = useCallback(async () => {
    try { setOverview(await api("/api/system/overview")); } catch { /* ignore */ }
  }, []);
  const loadMetrics = useCallback(async () => {
    try { setMetrics(await api("/api/metrics")); } catch { /* ignore */ }
  }, []);

  useEffect(() => {
    if (!authed) return;
    loadOverview(); loadMetrics();
    const t1 = window.setInterval(loadOverview, 3000);
    const t2 = window.setInterval(loadMetrics, 1000);
    return () => { window.clearInterval(t1); window.clearInterval(t2); };
  }, [authed, loadOverview, loadMetrics]);

  if (authed === null) return <div className="login-wrap"><div className="hint">正在检查登录状态…</div></div>;
  if (!authed) return <Login onOk={() => { setAuthed(true); }} />;

  const pipe = overview?.video?.pipeline;
  const voiceState = overview?.voice?.service?.state;
  const faceOn = !!overview?.video?.state?.ai_face_on && !!pipe?.dlc;
  const voiceOn = !!overview?.state?.voice?.enabled && voiceState === "running";
  const audioClient = !!overview?.audio?.connected;
  const chipCls = (b: boolean) => (b ? "chip ok" : "chip");

  const refresh = () => { loadOverview(); loadMetrics(); };
  const ctx: Ctx = { overview, metrics, refresh, toast };

  return (
    <div className="app">
      <div className="topbar">
        <div className="brand"><span className="dot" />DeepLive <span style={{ color: "var(--muted)", fontWeight: 400 }}>实时 AI 音视频转换</span></div>
        <div className="chips">
          <span className={chipCls(faceOn)}><span className="led" />{faceOn ? "AI 换脸 开启" : "AI 换脸 关闭"}</span>
          <span className={chipCls(voiceOn)}><span className="led" />{voiceOn ? "AI 变声 开启" : (overview?.state?.voice?.enabled ? "变声 加载中/未运行" : "AI 变声 关闭（直通）")}</span>
          <span className={chipCls(pipe?.mediamtx && pipe?.dlc)}><span className="led" />视频链路 {pipe?.dlc ? "运行中" : (pipe?.mediamtx ? "仅中继" : "已停止")}</span>
          <span className={chipCls(audioClient)}><span className="led" />音频客户端 {audioClient ? "已连接" : "未连接"}</span>
        </div>
        <div className="spacer" />
        <span className="hint">运行时间 {fmtUptime(metrics?.uptime_sec)}</span>
        <button className="small ghost" onClick={async () => { await api("/api/auth/logout", { method: "POST" }).catch(() => {}); setAuthed(false); }}>退出</button>
      </div>
      <div className="topbar" style={{ position: "static", padding: "6px 18px" }}>
        <div className="tabs" style={{ marginLeft: 0 }}>
          {([["workbench", "工作台"], ["monitor", "性能监控"], ["models", "模型管理"], ["system", "系统与日志"]] as [TabKey, string][]).map(([k, label]) => (
            <button key={k} className={`tab ${tab === k ? "active" : ""}`} onClick={() => setTab(k)}>{label}</button>
          ))}
        </div>
      </div>
      <div className="content">
        {tab === "workbench" && <Workbench ctx={ctx} />}
        {tab === "monitor" && <Monitor ctx={ctx} />}
        {tab === "models" && <Models ctx={ctx} />}
        {tab === "system" && <SystemPage ctx={ctx} />}
      </div>
      {toastText && <div className={`toast ${toastText.ok ? "ok" : "err"}`}>{toastText.text}</div>}
    </div>
  );
}
