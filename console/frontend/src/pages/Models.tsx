import { useCallback, useEffect, useState } from "react";
import { api, del, post } from "../api";
import type { Ctx } from "../App";

export default function Models({ ctx }: { ctx: Ctx }) {
  const { overview, refresh, toast } = ctx;
  const faces: any[] = overview?.faces || [];
  const [voiceModels, setVoiceModels] = useState<any[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [samples, setSamples] = useState<any[]>([]);
  const [integrity, setIntegrity] = useState<any>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [faceAuth, setFaceAuth] = useState(false);
  const [faceSource, setFaceSource] = useState("");
  const [faceLicense, setFaceLicense] = useState("");
  const [faceFiles, setFaceFiles] = useState<FileList | null>(null);
  const [vName, setVName] = useState(""); const [vEmbedder, setVEmbedder] = useState("");
  const [vSource, setVSource] = useState(""); const [vLicense, setVLicense] = useState("");
  const [vAuth, setVAuth] = useState(false); const [vFile, setVFile] = useState<File | null>(null);

  const loadVoice = useCallback(async () => {
    try {
      const r = await api("/api/voice/models");
      setVoiceModels(r.models || []); setSelected(r.selected || "");
    } catch { /* 服务未启动 */ }
    try { const s = await api("/api/voice/samples"); setSamples(s.samples || []); } catch { /* ignore */ }
  }, []);
  useEffect(() => { loadVoice(); }, [loadVoice, overview?.voice?.service?.state]);

  const run = async (name: string, fn: () => Promise<any>, okMsg: string) => {
    setBusy(name);
    try {
      const r = await fn();
      if (r?.ok === false || (["切换人脸", "选择模型"].includes(name) && r?.ok !== true)) throw new Error(r?.detail || "服务未确认操作");
      toast(okMsg + (r?.out ? `\n${String(r.out).slice(-200)}` : ""), r?.ok !== false);
    } catch (e: any) { toast(`${name}失败: ${e.message || e}`, false); }
    finally { setBusy(null); refresh(); loadVoice(); }
  };

  const activateFace = (id: string) => window.confirm("切换人脸可能重启视频链路，确认继续？") && run("切换人脸", () => post("/api/video/face", { face_id: id }), "已切换人脸素材");
  const removeFace = (id: string) => {
    if (!window.confirm("确认删除该人脸素材？此操作会删除导入的文件（不可恢复）。")) return;
    run("删除人脸", () => del(`/api/models/faces?id=${encodeURIComponent(id)}&confirm=true`), "已删除");
  };
  const uploadFaces = () => {
    if (!faceFiles?.length) { toast("请选择图片文件", false); return; }
    if (!faceAuth) { toast("必须勾选授权声明", false); return; }
    const fd = new FormData();
    fd.append("source", faceSource); fd.append("license_note", faceLicense);
    fd.append("authorization", "导入者声明：本人或已获得明确授权（肖像权/著作权）");
    Array.from(faceFiles).forEach((f) => fd.append("files", f));
    run("导入人脸", () => api("/api/models/faces", { method: "POST", body: fd }), "人脸素材已导入");
  };
  const uploadVoice = () => {
    if (!vFile) { toast("请选择 .pth 文件", false); return; }
    if (!vAuth) { toast("必须勾选授权声明", false); return; }
    const fd = new FormData();
    fd.append("name", vName || vFile.name.replace(/\.pth$/i, "")); fd.append("embedder", vEmbedder);
    fd.append("source", vSource); fd.append("license_note", vLicense);
    fd.append("authorization", "导入者声明：本人或已获得明确授权的音色模型");
    fd.append("file", vFile);
    run("导入音色模型", () => api("/api/voice/models/upload", { method: "POST", body: fd }), "音色模型已导入（未自动加载）");
  };
  const checkIntegrity = () => run("完整性检查", () => api("/api/models/integrity").then((r) => { setIntegrity(r); return { ok: r.faces.all_ok && r.voice.all_ok, out: `人脸: ${r.faces.all_ok ? "完整" : "有问题"}；音色: ${r.voice.all_ok ? "完整" : "有问题"}` }; }), "完整性检查完成");

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="card stack">
        <div className="card-head"><h2>人脸素材（换脸源）</h2>
          <button className="small" disabled={busy !== null} onClick={checkIntegrity}>完整性检查</button>
        </div>
        <div className="face-grid">
          {faces.map((f) => (
            <div key={f.id} className={`face-card ${f.active ? "active" : ""}`}>
              <img src={`/api/models/faces/thumb?id=${encodeURIComponent(f.id)}`} alt={f.name} loading="lazy" />
              <div className="meta">
                <div style={{ color: "var(--text)", fontWeight: 600 }}>{f.name}{f.active ? " · 当前" : ""}</div>
                <div>{f.kind === "builtin" ? "内置示例" : "用户导入"} · {(f.size / 1024).toFixed(0)} KB</div>
                <div>来源：{f.source}</div>
                <div>许可：{f.license}</div>
                <div>授权：{f.authorization}</div>
                {f.imported_at && <div>导入：{f.imported_at}</div>}
              </div>
              <div className="row">
                <button className="small" disabled={busy !== null || f.active} onClick={() => activateFace(f.id)}>设为当前</button>
                {f.kind === "imported" && <button className="small danger" disabled={busy !== null} onClick={() => removeFace(f.id)}>删除</button>}
              </div>
            </div>
          ))}
          {!faces.length && <div className="hint">没有可用人脸素材。</div>}
        </div>
        <div className="card" style={{ background: "var(--panel-2)" }}>
          <h3>导入人脸图片</h3>
          <div className="row" style={{ marginTop: 8 }}>
            <input type="file" accept="image/jpeg,image/png,image/webp,image/bmp" multiple onChange={(e) => setFaceFiles(e.target.files)} />
            <input type="text" placeholder="来源（如：本人自拍 / 授权图库）" value={faceSource} onChange={(e) => setFaceSource(e.target.value)} style={{ flex: 1 }} />
            <input type="text" placeholder="许可证/备注" value={faceLicense} onChange={(e) => setFaceLicense(e.target.value)} style={{ flex: 1 }} />
          </div>
          <label className="row" style={{ marginTop: 8 }}>
            <input type="checkbox" checked={faceAuth} onChange={(e) => setFaceAuth(e.target.checked)} />
            <span>我确认拥有该人脸图片/肖像的使用权，并仅用于个人数字人、娱乐创作或已获授权的转换（禁止用于身份验证绕过、冒充他人等用途）</span>
          </label>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="primary" disabled={busy !== null} onClick={uploadFaces}>导入</button>
            <span className="hint">仅接受 jpg/png/webp/bmp，≤20MB；导入后自动计算 SHA-256 并登记来源与授权信息。</span>
          </div>
        </div>
        {integrity && (
          <div className="logbox">{JSON.stringify(integrity, null, 2)}</div>
        )}
      </div>

      <div className="card stack">
        <div className="card-head"><h2>音色模型（变声，RVC v2）</h2>
          <span className="hint">由 vcclient-server 安全加载（自研 .pth 读取器，不执行 pickle），上传后自动校验格式</span>
        </div>
        <table>
          <thead><tr><th>名称</th><th>ID</th><th>格式</th><th>来源 / 许可 / 授权</th><th>完整性</th><th>操作</th></tr></thead>
          <tbody>
            {voiceModels.map((m) => (
              <tr key={m.id}>
                <td>{m.name}{selected === m.id ? <span className="ok-text"> · 当前</span> : ""}</td>
                <td className="mono">{m.id}</td>
                <td>{m.sample_rate / 1000}kHz · {m.has_f0 ? "F0" : "无F0"} · {m.vocoder}<br />特征提取 {m.embedder}{m.has_index ? ` · index ${m.index_vectors} 向量` : ""}</td>
                <td>来源：{m.source || "—"}<br />许可：{m.license || "—"}<br />授权：{m.authorization || "—"}{m.terms_url && <span className="terms"><br /><a href={m.terms_url} target="_blank" rel="noreferrer">terms_of_use</a></span>}</td>
                <td>{m.has_index ? "含 index" : "无 index"} · {(m.file_bytes / 1048576).toFixed(1)} MB</td>
                <td className="row">
                  <button className="small" disabled={busy !== null || selected === m.id} onClick={() => run("选择模型", () => post(`/api/voice/models/${encodeURIComponent(m.id)}/select`), "已加载音色模型")}>加载</button>
                  <button className="small danger" disabled={busy !== null} onClick={() => { if (window.confirm(`确认删除音色模型「${m.name}」？将同时删除其 index 与图标。`)) run("删除音色模型", () => del(`/api/voice/models/${encodeURIComponent(m.id)}?confirm=true`), "已删除"); }}>删除</button>
                </td>
              </tr>
            ))}
            {!voiceModels.length && <tr><td colSpan={6} className="hint">尚无音色模型（可下载下方示例模型或导入自己的 RVC v2 .pth）。</td></tr>}
          </tbody>
        </table>
        <div className="card" style={{ background: "var(--panel-2)" }}>
          <h3>导入音色模型（RVC v2 .pth）</h3>
          <div className="row" style={{ marginTop: 8 }}>
            <input type="file" accept=".pth" onChange={(e) => setVFile(e.target.files?.[0] || null)} />
            <input type="text" placeholder="显示名称" value={vName} onChange={(e) => setVName(e.target.value)} />
            <select value={vEmbedder} onChange={(e) => setVEmbedder(e.target.value)} title="特征提取模型类型（Applio 训练模型才需要指定）">
              <option value="">特征提取：自动</option>
              <option value="contentvec">contentvec</option>
              <option value="chinese-hubert-base">chinese-hubert-base</option>
              <option value="japanese-hubert-base">japanese-hubert-base</option>
              <option value="korean-hubert-base">korean-hubert-base</option>
            </select>
          </div>
          <div className="row" style={{ marginTop: 8 }}>
            <input type="text" placeholder="来源（如：自录训练 / 项目主页）" value={vSource} onChange={(e) => setVSource(e.target.value)} style={{ flex: 1 }} />
            <input type="text" placeholder="许可证/条款" value={vLicense} onChange={(e) => setVLicense(e.target.value)} style={{ flex: 1 }} />
          </div>
          <label className="row" style={{ marginTop: 8 }}>
            <input type="checkbox" checked={vAuth} onChange={(e) => setVAuth(e.target.checked)} />
            <span>我确认拥有该音色模型的授权（本人声音、虚构角色或明确授权），仅用于娱乐创作等已授权用途</span>
          </label>
          <div className="row" style={{ marginTop: 8 }}>
            <button className="primary" disabled={busy !== null} onClick={uploadVoice}>导入</button>
            <span className="hint">只接受 RVC v2（32/40/48kHz，F0 有/无）；RVC v1 与不支持的声码器会被拒绝并给出原因。</span>
          </div>
        </div>
        <div>
          <h3 style={{ marginBottom: 6 }}>示例音色模型（需遵守各模型使用条款）</h3>
          <table>
            <thead><tr><th>示例</th><th>状态</th><th>50%</th><th>条款</th><th>操作</th></tr></thead>
            <tbody>
              {samples.map((s) => (
                <tr key={s.id}>
                  <td>{s.name} <span className="hint">({s.id})</span></td>
                  <td>{s.state}{s.state === "downloading" ? ` ${Math.round((s.progress?.bytes || 0) / 1048576)}/${Math.round((s.progress?.total || 1) / 1048576)} MB` : ""}</td>
                  <td>{(s.bytes / 1048576).toFixed(0)} MB</td>
                  <td><a href={s.terms_url} target="_blank" rel="noreferrer">terms_of_use</a></td>
                  <td>
                    {s.state === "available" || s.state === "error" ? (
                      <button className="small" disabled={busy !== null} onClick={() => run("下载示例模型", () => post(`/api/voice/samples/${s.id}/download`), "已开始下载示例模型")}>下载</button>
                    ) : s.state === "installed" ? <span className="ok-text">已安装</span> : <span>处理中…</span>}
                  </td>
                </tr>
              ))}
              {!samples.length && <tr><td colSpan={5} className="hint">变声服务未运行或不可达。</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
