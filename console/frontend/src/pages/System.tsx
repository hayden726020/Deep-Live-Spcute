import { useCallback, useEffect, useState } from "react";
import { api, post } from "../api";
import type { Ctx } from "../App";
import Monitor from "./Monitor";
import "./system.css";

type SubTab = "pair" | "engines" | "diag" | "privacy";

function Svg({ d, size = 18 }: { d: string; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={d} />
    </svg>
  );
}

const subTabs: { key: SubTab; label: string; icon: string }[] = [
  { key: "pair", label: "连接与配对", icon: "M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71" },
  { key: "engines", label: "服务与引擎", icon: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.01a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.01a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" },
  { key: "diag", label: "诊断与日志", icon: "M3 12h4l3-8 4 16 3-8h4" },
  { key: "privacy", label: "隐私与安全", icon: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" },
];

export default function SystemPage({
  ctx,
  connected,
  onLogout,
}: {
  ctx: Ctx;
  connected: boolean;
  onLogout: () => void | Promise<void>;
}) {
  const { overview, refresh, toast } = ctx;
  const [sub, setSub] = useState<SubTab>("pair");
  const [code, setCode] = useState<string>("");
  const [showCode, setShowCode] = useState(false);
  const [source, setSource] = useState("all");
  const [lines, setLines] = useState(80);
  const [logs, setLogs] = useState<Record<string, string[]>>({});
  const [busy, setBusy] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    try {
      const r = await api(`/api/system/logs?source=${source}&lines=${lines}`);
      setLogs(r.logs || {});
    } catch {
      /* ignore */
    }
  }, [source, lines]);

  useEffect(() => {
    if (sub === "diag") loadLogs();
  }, [sub, loadLogs]);

  const run = async (name: string, fn: () => Promise<any>, okMsg: string) => {
    setBusy(name);
    try {
      const r = await fn();
      toast(okMsg + (r?.log ? "\n" + r.log.join("\n") : ""), r?.ok !== false);
    } catch (e: any) {
      toast(`${name}失败: ${e.message || e}`, false);
    } finally {
      setBusy(null);
      refresh();
      if (sub === "diag") loadLogs();
    }
  };

  const ensureCode = async () => {
    if (code) return code;
    const r = await api("/api/pairing");
    if (!r?.code) throw new Error("空配对码");
    setCode(r.code);
    return r.code as string;
  };

  const toggleCode = async () => {
    if (showCode) {
      setShowCode(false);
      return;
    }
    try {
      await ensureCode();
      setShowCode(true);
    } catch {
      toast("无法读取配对码，请在台式机上查看。", false);
    }
  };

  const copyText = async (label: string, value?: string) => {
    if (!value) {
      toast(`暂无可复制的${label}`, false);
      return;
    }
    try {
      await navigator.clipboard.writeText(value);
      toast(`已复制${label}`);
    } catch {
      toast(`复制${label}失败，请手动复制`, false);
    }
  };

  const copyPairing = async () => {
    try {
      const c = await ensureCode();
      await navigator.clipboard.writeText(c);
      toast("已复制配对码");
    } catch {
      toast("无法复制配对码，请在台式机查看 console-token.txt", false);
    }
  };

  const s = overview?.server || {};
  const v = overview?.video?.state || {};
  const dlcRunning = !!overview?.video?.pipeline?.dlc;
  const voiceService = overview?.voice?.service || {};
  const voiceRunning = voiceService.state === "running";
  const info = overview?.voice?.info || {};
  const backends = info.backends || [];
  const resLabel = v.width && v.height ? `${v.height}P` : "—";
  const fpsLabel = v.fps_cap ? `${v.fps_cap} FPS` : "不限帧率";

  const addrRows: [string, string | undefined][] = [
    ["台式机 Tailscale IP", s.desktop_ip],
    ["台式机局域网 IP", s.lan_ip],
    ["笔记本 IP", s.laptop_ip],
    ["控制台地址", s.console_url],
    ["推流入口（RTSP In）", s.rtsp_in],
    ["回传流（RTSP Out）", s.rtsp_out],
    ["WebRTC 预览", s.webrtc_url],
    ["变声服务（仅本机）", s.voice_port ? `127.0.0.1:${s.voice_port}` : undefined],
  ];

  const subTitle: Record<SubTab, string> = {
    pair: "系统设置",
    engines: "服务与引擎",
    diag: "诊断与日志",
    privacy: "隐私与安全",
  };

  return (
    <div className="sys-shell">
      <aside className="card sys-nav-card" aria-label="系统设置导航">
        <div className="sys-nav-list">
          {subTabs.map((item) => (
            <button
              key={item.key}
              className={`sys-nav-item${sub === item.key ? " active" : ""}`}
              aria-current={sub === item.key ? "page" : undefined}
              onClick={() => setSub(item.key)}
            >
              <Svg d={item.icon} size={17} />
              <span>{item.label}</span>
              {item.key === "diag" && (
                <span className={`sys-nav-dot ${connected ? "ok" : "warn"}`} aria-hidden="true" />
              )}
            </button>
          ))}
        </div>
        <div className="sys-nav-foot">
          <button className="sys-logout-btn" onClick={onLogout}>
            <Svg d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" size={17} />
            <span>退出登录</span>
          </button>
        </div>
      </aside>

      <div className="sys-main">
        <div className="sys-page-head">
          <h1>{subTitle[sub]}</h1>
          {sub !== "pair" && <span className="sys-page-sub">DeepLive Consumer AI Studio</span>}
        </div>

        {sub === "pair" && (
          <>
            <section className="card sys-card stack">
              <div className="sys-card-title">
                <Svg d="M4 6h12a2 2 0 0 1 2 2v8H2V8a2 2 0 0 1 2-2zM20 9h2a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-2M8 20h8" />
                双机连接与配对
              </div>

              <div className="sys-topo" role="region" aria-label="双机连接拓扑">
                <div className="sys-endpoint">
                  <Svg d="M4 6h16a1 1 0 0 1 1 1v9H3V7a1 1 0 0 1 1-1zM2 18h20" size={18} />
                  <strong>笔记本</strong>
                  <span>· {s.laptop_ip || "未配置"}</span>
                </div>
                <div className={`sys-link-line${connected ? "" : " offline"}`}>
                  <span className={`sys-link-pill${connected ? " ok" : ""}`}>
                    {connected ? "已连接" : "未连接"}
                  </span>
                </div>
                <div className="sys-endpoint">
                  <Svg d="M4 4h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1zM8 20h8M12 16v4" size={18} />
                  <strong>台式机</strong>
                  <span>· {s.desktop_ip || "未配置"}</span>
                </div>
              </div>

              <div className="sys-pair-block">
                <label className="sys-pair-label" htmlFor="sys-pairing-input">配对码</label>
                <div className="sys-pair-row">
                  <input
                    id="sys-pairing-input"
                    className="sys-pair-input"
                    type={showCode ? "text" : "password"}
                    readOnly
                    value={showCode ? code : "••••••••"}
                    aria-label="控制台配对码"
                  />
                  <button type="button" onClick={toggleCode}>
                    <Svg d={showCode ? "M17.94 17.94A10.94 10.94 0 0 1 12 20c-7 0-11-8-11-8a21.8 21.8 0 0 1 5.06-5.94M1 1l22 22" : "M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z"} size={15} />
                    {showCode ? "隐藏" : "显示"}
                  </button>
                  <button type="button" onClick={copyPairing}>
                    <Svg d="M9 9h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" size={15} />
                    复制
                  </button>
                </div>
                <span className="hint">配对码保存在台式机 <code>D:\DeepLive\config\console-token.txt</code>，请勿外泄。</span>
              </div>

              <div className="sys-disclosures">
                <details className="sys-disclosure">
                  <summary>网络地址明细（局域网 IP / RTSP / WebRTC）</summary>
                  <div className="sys-kv-list">
                    {addrRows.map(([label, val]) => (
                      <div className="sys-kv-row" key={label}>
                        <span>{label}</span>
                        <span className="mono">{val || "—"}</span>
                        <button
                          type="button"
                          className="small"
                          disabled={!val}
                          onClick={() => copyText(label, val)}
                        >
                          复制
                        </button>
                      </div>
                    ))}
                  </div>
                </details>
                <details className="sys-disclosure">
                  <summary>双机配置向导</summary>
                  <ol className="sys-steps">
                    <li><b>1</b><span>台式机运行 <code>start-server.ps1</code> 启动统一控制台与变声服务。</span></li>
                    <li><b>2</b><span>两台设备接入同一局域网或 Tailscale 网络。</span></li>
                    <li><b>3</b><span>笔记本运行 <code>start-client.ps1</code> 推流摄像头并打开控制台。</span></li>
                    <li><b>4</b><span>输入配对码进入工作台，点击「检查设备」并按提示授权麦克风。</span></li>
                  </ol>
                </details>
              </div>
            </section>

            <section className="card sys-card stack">
              <div className="sys-card-title">
                <Svg d="M9 3h6v4H9zM9 17h6v4H9zM3 9h4v6H3zM17 9h4v6h-4zM7 7h10v10H7z" />
                服务与推理引擎
              </div>
              <div className="sys-engine-grid">
                <div className="sys-engine-tile">
                  <div className="sys-engine-head">
                    <strong>AI 换脸推理</strong>
                    <span className={`sys-badge${dlcRunning ? " ok" : ""}`}>
                      {dlcRunning ? "运行中" : "待机"}
                    </span>
                  </div>
                  <div className="sys-tags">
                    <span className="sys-tag">DirectML</span>
                    <span className="sys-tag">{resLabel}</span>
                    <span className="sys-tag">{fpsLabel}</span>
                  </div>
                </div>
                <div className="sys-engine-tile">
                  <div className="sys-engine-head">
                    <strong>AI 变声服务</strong>
                    <span className={`sys-badge${voiceRunning ? " ok" : ""}`}>
                      {voiceRunning ? "运行中" : voiceService.state === "stopped" ? "已停止" : (voiceService.state || "已停止")}
                    </span>
                  </div>
                  <div className="sys-engine-foot">
                    <span className="hint">{voiceService.engine?.backend || "本地代理 127.0.0.1"}</span>
                    {voiceRunning ? (
                      <button
                        type="button"
                        className="danger"
                        disabled={busy !== null}
                        onClick={() => run("停止变声服务", () => post("/api/system/voice-service", { action: "stop" }), "变声服务已停止")}
                      >
                        停止服务
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="primary"
                        disabled={busy !== null}
                        onClick={() => run("启动变声服务", () => post("/api/system/voice-service", { action: "start" }), "变声服务已启动")}
                      >
                        启动服务
                      </button>
                    )}
                  </div>
                </div>
              </div>
            </section>

            <div className="sys-trust-strip" role="note">
              <span className="sys-trust-item">
                <Svg d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" size={15} />
                纯本地推理不上传
              </span>
              <span className="sys-trust-item">
                <Svg d="M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z" size={15} />
                加密链路鉴权
              </span>
              <span className="sys-trust-item">
                <Svg d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm-4 10h8" size={15} />
                默认不录制
              </span>
            </div>
          </>
        )}

        {sub === "engines" && (
          <>
            <section className="card sys-card stack">
              <div className="card-head">
                <div className="sys-card-title">
                  <Svg d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zM10 8l6 4-6 4V8z" />
                  变声服务进程控制
                </div>
                <span className={`sys-badge${voiceRunning ? " ok" : ""}`}>
                  变声状态 · {voiceService.state || "不可达"}
                </span>
              </div>
              <div className="row">
                <button
                  className="primary"
                  disabled={busy !== null}
                  onClick={() => run("启动变声服务", () => post("/api/system/voice-service", { action: "start" }), "变声服务已启动")}
                >
                  启动变声服务
                </button>
                <button
                  disabled={busy !== null}
                  onClick={() => run("重启变声服务", () => post("/api/system/voice-service", { action: "restart" }), "变声服务已重启")}
                >
                  重启变声服务
                </button>
                <button
                  className="danger"
                  disabled={busy !== null}
                  onClick={() => run("停止变声服务", () => post("/api/system/voice-service", { action: "stop" }), "变声服务已停止")}
                >
                  停止变声服务
                </button>
              </div>
            </section>

            <section className="card sys-card stack">
              <div className="sys-card-title">
                <Svg d="M4 6h16M4 12h16M4 18h16" />
                变声推理后端列表
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>后端名称</th>
                      <th>可用状态</th>
                      <th>说明</th>
                    </tr>
                  </thead>
                  <tbody>
                    {backends.map((b: any) => (
                      <tr key={b.name}>
                        <td>
                          <strong>{b.name}</strong>
                          {b.name === info.recommended_backend && (
                            <span className="sys-badge ok" style={{ marginLeft: 8 }}>推荐</span>
                          )}
                        </td>
                        <td>
                          <span className={`sys-badge${b.available ? " ok" : ""}`}>
                            {b.available ? "可用" : "不可用"}
                          </span>
                        </td>
                        <td className="hint">{b.reason || (b.packaged ? "随发行版提供" : "—")}</td>
                      </tr>
                    ))}
                    {!backends.length && (
                      <tr>
                        <td colSpan={3} className="hint">变声服务未运行，无法读取后端列表。</td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="card sys-card stack">
              <div className="sys-card-title">
                <Svg d="M9 3h6v4H9zM9 17h6v4H9zM3 9h4v6H3zM17 9h4v6h-4zM7 7h10v10H7z" />
                换脸引擎与共享模型
              </div>
              <div className="sys-kv-list">
                <div className="sys-kv-row">
                  <span>换脸推理</span>
                  <span>DirectML（onnxruntime-directml 1.21.0）· DLC {dlcRunning ? "运行中" : "未运行"} · {v.width || "—"}×{v.height || "—"} · {fpsLabel}</span>
                  <span className={`sys-badge${dlcRunning ? " ok" : ""}`}>{dlcRunning ? "运行中" : "待机"}</span>
                </div>
                <div className="sys-kv-row">
                  <span>变声推理</span>
                  <span>{voiceService.engine?.backend || "—"} {voiceService.engine?.description ? `· ${voiceService.engine.description}` : ""}</span>
                  <span className={`sys-badge${voiceRunning ? " ok" : ""}`}>{voiceRunning ? "在线" : "离线"}</span>
                </div>
                <div className="sys-kv-row">
                  <span>共享模型</span>
                  <span>HuBERT {overview?.voice?.info?.shared_models?.hubert?.state || "—"} · RMVPE {overview?.voice?.info?.shared_models?.rmvpe?.state || "—"}</span>
                  <span className="sys-tag">RVC v2</span>
                </div>
              </div>
            </section>
          </>
        )}

        {sub === "diag" && (
          <>
            <section className="card sys-card stack sys-monitor-wrap">
              <div className="sys-card-title">
                <Svg d="M3 12h4l3-8 4 16 3-8h4" />
                性能诊断
              </div>
              <Monitor ctx={ctx} />
            </section>

            <section className="card sys-card stack">
              <div className="card-head">
                <div className="sys-card-title">
                  <Svg d="M4 6h16M4 10h16M4 14h10M4 18h6" />
                  运行日志
                </div>
                <div className="row">
                  <select aria-label="日志来源" value={source} onChange={(e) => setSource(e.target.value)}>
                    <option value="all">全部来源</option>
                    <option value="dlc">DLC Live</option>
                    <option value="dlc_err">DLC 错误输出</option>
                    <option value="mediamtx">MediaMTX</option>
                    <option value="voice">变声服务</option>
                    <option value="console">控制台</option>
                  </select>
                  <select aria-label="日志行数" value={lines} onChange={(e) => setLines(Number(e.target.value))}>
                    <option value={40}>40 行</option>
                    <option value={80}>80 行</option>
                    <option value={200}>200 行</option>
                    <option value={500}>500 行</option>
                  </select>
                  <button className="small" onClick={loadLogs}>刷新</button>
                </div>
              </div>
              {Object.entries(logs).map(([k, arr]) => (
                <div key={k} className="stack" style={{ gap: 6 }}>
                  <h3>{k}（{arr.length} 行）</h3>
                  <div className="sys-log-block">{arr.join("\n") || "（空）"}</div>
                </div>
              ))}
              {!Object.keys(logs).length && <div className="hint">暂无日志。</div>}
            </section>
          </>
        )}

        {sub === "privacy" && (
          <>
            <div className="sys-pillars">
              <div className="sys-pillar">
                <Svg d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" size={20} />
                <strong>纯本地推理不上传</strong>
                <span className="hint">音视频帧、人脸素材与音色模型全程保留在本地设备。</span>
              </div>
              <div className="sys-pillar">
                <Svg d="M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z" size={20} />
                <strong>加密链路鉴权</strong>
                <span className="hint">控制台与音频代理采用 HTTPS/WSS + 配对码鉴权。</span>
              </div>
              <div className="sys-pillar">
                <Svg d="M12 2a10 10 0 1 0 10 10A10 10 0 0 0 12 2zm-4 10h8" size={20} />
                <strong>默认不录制</strong>
                <span className="hint">未手动触发录制前，不保存任何原始音视频文件。</span>
              </div>
            </div>

            <section className="card sys-card stack">
              <div className="sys-card-title">
                <Svg d="M9 12l2 2 4-4m6 2a9 9 0 1 1-18 0 9 9 0 0 1 18 0z" />
                安全与合规说明
              </div>
              <div className="sys-policy-list">
                <div className="sys-policy-item">
                  <strong>本地推理边界</strong>
                  所有 AI 推理都在本机 / 本局域网设备完成，不上传摄像头、麦克风、人脸图片与音色模型到任何第三方服务。
                </div>
                <div className="sys-policy-item">
                  <strong>链路加密与代理</strong>
                  控制台与音频链路使用 HTTPS/WSS（自签名证书，首次访问需手动信任），登录使用配对码；变声服务仅监听 127.0.0.1，由控制台代理鉴权。
                </div>
                <div className="sys-policy-item">
                  <strong>录制控制</strong>
                  默认不录制、不保存原始音视频。录制文件仅在用户主动启用后保存至 <code>D:\DeepLive\recordings</code>。
                </div>
                <div className="sys-policy-item">
                  <strong>敏感信息脱敏</strong>
                  日志不输出配对码与变声服务令牌；界面中的配对码默认隐藏。
                </div>
                <div className="sys-policy-item">
                  <strong>直通状态透明</strong>
                  AI 转换失败或关闭时，界面明确显示原始画面 / 原声状态；失败时不会未经确认自动回退原始输出。
                </div>
                <div className="sys-policy-item">
                  <strong>合规使用范围</strong>
                  仅可用于个人数字人、娱乐创作及获得授权的音视频转换；禁止用于身份验证绕过、冒充他人等用途。
                </div>
              </div>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
