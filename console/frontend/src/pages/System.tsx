import { useCallback, useEffect, useState } from "react";
import { api, post } from "../api";
import type { Ctx } from "../App";

export default function SystemPage({ ctx }: { ctx: Ctx }) {
  const { overview, refresh, toast } = ctx;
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
    } catch (e: any) { /* ignore */ }
  }, [source, lines]);
  useEffect(() => { loadLogs(); }, [loadLogs]);

  const run = async (name: string, fn: () => Promise<any>, okMsg: string) => {
    setBusy(name);
    try { const r = await fn(); toast(okMsg + (r?.log ? "\n" + r.log.join("\n") : ""), r?.ok !== false); }
    catch (e: any) { toast(`${name}失败: ${e.message || e}`, false); }
    finally { setBusy(null); refresh(); loadLogs(); }
  };

  const s = overview?.server || {};
  const v = overview?.video?.state || {};
  const voiceService = overview?.voice?.service || {};
  const info = overview?.voice?.info || {};
  const backends = info.backends || [];

  return (
    <div className="stack">
      <div className="grid cols-2">
        <div className="card stack">
          <div className="card-head"><h2>双机连接</h2></div>
          <table>
            <tbody>
              <tr><th>台式机 Tailscale IP</th><td className="mono">{s.desktop_ip}</td></tr>
              <tr><th>台式机局域网 IP</th><td className="mono">{s.lan_ip}</td></tr>
              <tr><th>笔记本 IP（网络质量检测目标）</th><td className="mono">{s.laptop_ip}</td></tr>
              <tr><th>笔记本打开控制台</th><td className="mono">{s.console_url}</td></tr>
              <tr><th>笔记本摄像头推流目标</th><td className="mono">{s.rtsp_in}</td></tr>
              <tr><th>处理结果回传流（RTSP）</th><td className="mono">{s.rtsp_out}</td></tr>
              <tr><th>WebRTC 预览</th><td className="mono">{s.webrtc_url}</td></tr>
              <tr><th>变声服务</th><td className="mono">127.0.0.1:{s.voice_port}（仅本机监听，由控制台代理）</td></tr>
              <tr><th>配对码（笔记本登录用）</th>
                <td>
                  {showCode ? <code>{code}</code> : <span className="hint">已隐藏</span>}
                  <button className="small" style={{ marginLeft: 8 }} onClick={async () => {
                    if (showCode) { setCode(""); setShowCode(false); return; }
                    try {
                      const r = await api("/api/pairing");
                      if (!r?.code) throw new Error();
                      setCode(r.code);
                      setShowCode(true);
                    } catch { toast("无法读取配对码，请在台式机上查看。", false); }
                  }}>{showCode ? "隐藏" : "显示"}</button>
                  <div className="hint">配对码保存在台式机 <code>D:\DeepLive\config\console-token.txt</code>；请勿外泄。</div>
                </td>
              </tr>
            </tbody>
          </table>
          <div className="hint">
            双机步骤：① 台式机运行 <code>start-server.ps1</code> 启动统一控制台与变声服务；② 两台设备接入同一 Tailscale 网络；
            ③ 笔记本运行 <code>start-client.ps1</code>（推摄像头到台式机，并打开控制台）；④ 在笔记本浏览器输入配对码，进入工作台点「检查设备」，按提示授权麦克风。
          </div>
        </div>

        <div className="card stack">
          <div className="card-head"><h2>服务进程与推理后端</h2></div>
          <div className="row">
            <button className="small" disabled={busy !== null} onClick={() => run("启动变声服务", () => post("/api/system/voice-service", { action: "start" }), "变声服务已启动")}>启动变声服务</button>
            <button className="small" disabled={busy !== null} onClick={() => run("重启变声服务", () => post("/api/system/voice-service", { action: "restart" }), "变声服务已重启")}>重启变声服务</button>
            <button className="small danger" disabled={busy !== null} onClick={() => run("停止变声服务", () => post("/api/system/voice-service", { action: "stop" }), "变声服务已停止")}>停止变声服务</button>
            <span className={`chip ${voiceService.state === "running" ? "ok" : ""}`}><span className="led" />变声状态 {voiceService.state || "不可达"}</span>
          </div>
          <table>
            <thead><tr><th>变声后端</th><th>可用</th><th>说明</th></tr></thead>
            <tbody>
              {backends.map((b: any) => (
                <tr key={b.name}>
                  <td>{b.name}{b.name === info.recommended_backend ? "（推荐）" : ""}</td>
                  <td className={b.available ? "ok-text" : "hint"}>{b.available ? "是" : "否"}</td>
                  <td className="hint">{b.reason || (b.packaged ? "随发行版提供" : "")}</td>
                </tr>
              ))}
              {!backends.length && <tr><td colSpan={3} className="hint">变声服务未运行，无法读取后端列表。</td></tr>}
            </tbody>
          </table>
          <table>
            <tbody>
              <tr><th>换脸推理</th><td>DirectML（onnxruntime-directml 1.21.0）· DLC {overview?.video?.pipeline?.dlc ? "运行中" : "未运行"} · {v.width}×{v.height} · 帧率上限 {v.fps_cap || "不限"}</td></tr>
              <tr><th>变声推理</th><td>{voiceService.engine?.backend || "—"} {voiceService.engine?.description ? `· ${voiceService.engine.description}` : ""}</td></tr>
              <tr><th>共享模型</th><td>HuBERT {overview?.voice?.info?.shared_models?.hubert?.state || "—"} · RMVPE {overview?.voice?.info?.shared_models?.rmvpe?.state || "—"}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="card stack">
        <div className="card-head"><h2>日志</h2>
          <div className="row">
            <select aria-label="日志来源" value={source} onChange={(e) => setSource(e.target.value)}>
              <option value="all">全部</option><option value="dlc">DLC Live</option>
              <option value="dlc_err">DLC 错误输出</option><option value="mediamtx">MediaMTX</option>
              <option value="voice">变声服务</option><option value="console">控制台</option>
            </select>
            <select aria-label="日志行数" value={lines} onChange={(e) => setLines(Number(e.target.value))}>
              <option value={40}>40 行</option><option value={80}>80 行</option>
              <option value={200}>200 行</option><option value={500}>500 行</option>
            </select>
            <button className="small" onClick={loadLogs}>刷新</button>
          </div>
        </div>
        {Object.entries(logs).map(([k, arr]) => (
          <div key={k}>
            <h3>{k}（{arr.length} 行）</h3>
            <div className="logbox">{arr.join("\n") || "（空）"}</div>
          </div>
        ))}
        {!Object.keys(logs).length && <div className="hint">暂无日志。</div>}
      </div>

      <div className="card stack">
        <div className="card-head"><h2>安全与合规说明</h2></div>
        <ul className="hint" style={{ margin: 0, paddingLeft: 18, lineHeight: 1.9 }}>
          <li>所有 AI 推理都在本机 / 本局域网设备完成，不上传摄像头、麦克风、人脸图片与音色模型到任何第三方服务。</li>
          <li>控制台与音频链路使用 HTTPS/WSS（自签名证书，首次访问需在浏览器手动信任），登录使用配对码；变声服务只监听 127.0.0.1，由控制台后端代理并复用同一鉴权。</li>
          <li>默认不录制、不保存原始音视频。</li>
          <li>日志不输出配对码、变声服务令牌；页面上的配对码默认隐藏。</li>
          <li>AI 转换失败或关闭时，界面明确显示「原始画面 / 原始音频直通」状态；失败时不会未经确认自动回退原始输出。</li>
          <li>仅可用于个人数字人、娱乐创作及获得授权的音视频转换；禁止用于身份验证绕过、冒充他人等用途。</li>
        </ul>
      </div>
    </div>
  );
}
