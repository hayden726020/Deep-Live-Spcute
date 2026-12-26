import "./styles.css";
import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "./api";
import Workbench from "./pages/Workbench";
import Models from "./pages/Models";
import SystemPage from "./pages/System";

export type TabKey = "workbench" | "models" | "system";

function Brand() {
  return (
    <strong className="brand">
      <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
        <path fill="#93c5fd" d="M18 0 34 9v18L18 36 2 27V9Z"/>
        <path fill="#67e8f9" d="M2 9 18 0l-5 19Z"/>
        <path fill="#c4b5fd" d="M18 0 34 9 13 19Z"/>
        <path fill="#f9a8d4" d="M34 9v18l-21-8Z"/>
        <path fill="#a78bfa" d="m13 19 21 8-16 9Z"/>
        <path fill="#60a5fa" d="M2 27 13 19l5 17Z"/>
      </svg>
      <span>DeepLive<small>Consumer AI Studio</small></span>
    </strong>
  );
}

const navigation = [
  { key: "workbench", label: "工作台", icon: "M3 4h18v13H3z M8 21h8 M12 17v4 M15 4v13" },
  { key: "models", label: "模型库", icon: "M12 2 2 7.5 12 13 22 7.5z M2 12l10 5.5L22 12 M2 16.5 12 22l10-5.5" },
] as const;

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
    setBusy(true);
    setErr("");
    try {
      await api("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ token }),
      });
      onOk();
    } catch (e: any) {
      setErr(e.message || "登录失败");
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="login-wrap">
      <form className="login-card card stack" onSubmit={(event) => {
        event.preventDefault();
        if (token && !busy) submit();
      }}>
        <Brand />
        <h1>连接到工作台</h1>
        <p>
          在台式机的「设置」或 <code>D:\DeepLive\config\console-token.txt</code> 中查看配对码。
        </p>
        <input
          type="password"
          aria-label="配对码 / 访问令牌"
          autoComplete="current-password"
          placeholder="配对码 / 访问令牌"
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
        <button className="primary" disabled={busy || !token}>
          {busy ? "验证中…" : "进入控制台"}
        </button>
        {err && (
          <div className="err-text" role="alert">
            {err}
          </div>
        )}
        <div className="hint">麦克风需要 HTTPS。若首次访问提示自签名证书，请先核实设备地址和证书。</div>
      </form>
    </div>
  );
}

export default function App() {
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [connected, connect] = useState(false);
  const [tab, setTab] = useState<TabKey>("workbench");
  const [deviceRequest, setDeviceRequest] = useState(0);
  const [overview, setOverview] = useState<any>(null);
  const [metrics, setMetrics] = useState<any>(null);
  const [toastText, setToastText] = useState<{
    text: string;
    ok: boolean;
  } | null>(null);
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

  useEffect(() => {
    checkAuth();
  }, [checkAuth]);
  const resetLogin = useCallback(() => {
    setAuthed(false);
    setTab("workbench");
    setDeviceRequest(0);
    connect(false);
    setToastText(null);
    setOverview(null);
    setMetrics(null);
  }, []);
  useEffect(() => {
    window.addEventListener("dl-unauthorized", resetLogin);
    return () => window.removeEventListener("dl-unauthorized", resetLogin);
  }, [resetLogin]);

  const loadOverview = useCallback(async () => {
    try {
      setOverview(await api("/api/system/overview"));
    } catch {
      /* ignore */
    }
  }, []);
  const loadMetrics = useCallback(async () => {
    try {
      setMetrics(await api("/api/metrics"));
    } catch {
      /* ignore */
    }
  }, []);

  useEffect(() => {
    if (!authed) return;
    loadOverview();
    loadMetrics();
    const t1 = window.setInterval(loadOverview, 3000);
    const t2 = window.setInterval(loadMetrics, 1000);
    return () => {
      window.clearInterval(t1);
      window.clearInterval(t2);
    };
  }, [authed, loadOverview, loadMetrics]);

  if (authed === null)
    return (
      <div className="login-wrap">
        <div className="hint">正在检查登录状态…</div>
      </div>
    );
  if (!authed)
    return (
      <Login
        onOk={() => {
          setAuthed(true);
        }}
      />
    );

  const refresh = () => {
    loadOverview();
    loadMetrics();
  };
  const ctx: Ctx = { overview, metrics, refresh, toast };

  const openModels = () => setTab("models");
  const openSettings = () => setTab("system");

  return (
    <div className="app">
      <header className="bar">
        <Brand />
        <nav aria-label="主导航">
          {navigation.map(({ key, label, icon }) => (
            <button
              key={key}
              aria-current={tab === key ? "page" : undefined}
              onClick={() => setTab(key)}
            >
              <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d={icon} />
              </svg>
              {label}
            </button>
          ))}
        </nav>
        <div className="tools"><span role="status" className={`connection${connected ? " online" : ""}`}>
          {connected ? "已连接" : "未连接"}
        </span>
        <button aria-haspopup="dialog" onClick={() => { setTab("workbench"); setDeviceRequest(n => n + 1); }}>
          <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="2" aria-hidden="true"><rect x="9" y="2" width="6" height="13" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v4"/></svg>设备
        </button>
        <button
          className="settings-btn"
          aria-label="系统设置"
          title="系统设置"
          aria-current={tab === "system" ? "page" : undefined}
          onClick={() => setTab("system")}
        >
          <svg width="18" height="18" viewBox="0 0 24 24" stroke="currentColor" fill="none" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="3" />
            <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
          </svg>
        </button></div>
      </header>
      <main className="content">
        <Workbench
          connect={connect}
          openSettings={openSettings}
          onModels={openModels}
          deviceRequest={deviceRequest}
          tab={tab}
          ctx={ctx}
        />
        {tab === "models" && <Models ctx={ctx} />}
        {tab === "system" && (
          <SystemPage
            ctx={ctx}
            connected={connected}
            onLogout={async () => {
              await api("/api/auth/logout", { method: "POST" }).catch(() => {});
              resetLogin();
            }}
          />
        )}
      </main>
      {toastText && (
        <div role={toastText.ok ? "status" : "alert"} className={`toast ${toastText.ok ? "ok" : "err"}`}>
          {toastText.text}
        </div>
      )}
    </div>
  );
}
