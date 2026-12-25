import ImportSheet from "./ImportSheet";
import "./models.css";
import { useCallback, useEffect, useState } from "react";
import { api, del, post } from "../api";
import type { Ctx } from "../App";

function result(group: any, id?: string) {
  const rows = group?.items ?? group?.results ?? group?.files;
  const row = Array.isArray(rows) ? rows.find(item => item.id === id) : rows?.[id ?? ""];
  const ok = id === undefined ? group?.all_ok : row?.ok;
  return ok === true ? "完整" : ok === false ? "存在异常" : id && group?.all_ok === true ? "分组完整" : "暂无单项结果";
}

export default function Models({ ctx }: { ctx: Ctx }) {
  const { overview, refresh, toast } = ctx;
  const faces: any[] = overview?.faces || [];
  const [voiceModels, setVoiceModels] = useState<any[]>([]);
  const [selected, setSelected] = useState<string>("");
  const [samples, setSamples] = useState<any[]>([]);
  const [integrity, setIntegrity] = useState<any>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [voice, setVoice] = useState(false);
  const [upload, setUpload] = useState<File[] | null>(null);
  const [drag, setDrag] = useState(false);
  const [menu, setMenu] = useState<string | null>(null);
  const [available, setAvailable] = useState(false);
  const [source, setSource] = useState<any>(null);
  const [checkError, setCheckError] = useState("");
  const refreshLibrary = () => { setIntegrity(null); refresh(); loadVoice(); };

  const loadVoice = useCallback(async () => {
    try {
      const r = await api("/api/voice/models");
      setAvailable(Array.isArray(r.models)); setVoiceModels(r.models || []); setSelected(r.selected || "");
    } catch { setAvailable(false); setVoiceModels([]); }
    try { const s = await api("/api/voice/samples"); setSamples(s.samples || []); } catch { setSamples([]); }
  }, []);
  useEffect(() => { loadVoice(); }, [loadVoice, overview?.voice?.service?.state]);

  const run = async (name: string, fn: () => Promise<any>, okMsg: string) => {
    setBusy(name);
    try {
      const r = await fn();
      if (r?.ok === false || (["切换人脸", "选择模型"].includes(name) && r?.ok !== true)) throw new Error(r?.detail || "服务未确认操作");
      toast(okMsg + (r?.out ? `\n${String(r.out).slice(-200)}` : ""), r?.ok !== false);
    } catch (e: any) { toast(`${name}失败: ${e.message || e}`, false); }
    finally { setBusy(null); refreshLibrary(); }
  };

  const activateFace = (id: string) => window.confirm("切换人脸可能重启视频链路，确认继续？") && run("切换人脸", () => post("/api/video/face", { face_id: id }), "已切换人脸素材");
  const removeFace = (id: string) => {
    if (!window.confirm("确认删除该人脸素材？此操作会删除导入的文件（不可恢复）。")) return;
    run("删除人脸", () => del(`/api/models/faces?id=${encodeURIComponent(id)}&confirm=true`), "已删除");
  };
  async function checkIntegrity() {
    setBusy("完整性检查"); setCheckError(""); setIntegrity(null);
    try {
      const report = await api("/api/models/integrity");
      if (!report?.faces || !report?.voice) throw Error(report?.detail || "未返回检查结果");
      setIntegrity(report);
    } catch (error: any) { setCheckError(error.message); }
    finally { setBusy(null); }
  }

  return (
    <div className="library stack">
      <div className="library-head row">
        <h1>模型库</h1>
        <div className="library-tabs" role="group" aria-label="素材类别">
          <button aria-pressed={!voice} onClick={() => setVoice(false)}>人脸素材 <b>{overview?.faces ? faces.length : "—"}</b></button>
          <button aria-pressed={voice} onClick={() => setVoice(true)}>音色模型 <b>{available ? voiceModels.length : "—"}</b></button>
        </div>
        <div className="row library-actions">
          <button disabled={!!busy} onClick={checkIntegrity}>{busy === "完整性检查" ? "检查中…" : "完整性检查"}</button>
          <button disabled={!!busy} className="primary" onClick={() => setUpload([])}>+ 导入{voice ? "音色" : "人脸"}</button>
        </div>
      </div>
      {checkError && <div role="alert">完整性检查失败：{checkError}</div>}
      {integrity && <details className="card">
        <summary>检查结果　人脸：{result(integrity.faces)}　音色：{result(integrity.voice)}</summary>
        <pre className="logbox">{JSON.stringify(integrity, null, 2)}</pre>
      </details>}
      {upload && <ImportSheet initial={upload} voice={voice} close={() => setUpload(null)} complete={() => {
        setUpload(null); refreshLibrary(); toast(voice ? "音色模型已导入（未自动加载）" : "人脸素材已导入", true);
      }} />}
      {source && <dialog className="source-sheet stack" aria-label="来源与授权" ref={node => { if (node && !node.open) node.showModal(); }} onClose={() => setSource(null)}>
        <h2>{source.name} · 来源与授权</h2>
        <p>来源：{source.source || "—"}</p><p>许可：{source.license || source.license_note || "—"}</p>
        <p>授权：{source.authorization || "—"}</p><p>导入时间：{source.imported_at || "—"}</p>
        <p>文件大小：{source.size != null ? `${source.size} 字节` : "—"}</p>
        <form method="dialog"><button>关闭</button></form>
      </dialog>}
      {!voice ? <section className="face-grid" aria-label="人脸素材">
        <button className="face-drop" data-drag={drag} disabled={!!busy} onClick={() => setUpload([])}
          onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
          onDrop={e => { e.preventDefault(); setDrag(false); if (!busy) setUpload(Array.from(e.dataTransfer.files)); }}>
          <svg width="38" height="38" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" aria-hidden="true">
            <path d="M4 6h3l2-3h6l2 3h3a2 2 0 012 2v11a2 2 0 01-2 2H4a2 2 0 01-2-2V8a2 2 0 012-2Z"/><circle cx="12" cy="13" r="4"/>
          </svg>
          + 上传或拖拽人脸照片<small>JPG / PNG / WebP · ≤20MB</small>
        </button>
        {faces.map(f => <article key={f.id} className="face-tile" data-active={!!f.active}>
          <div className="face-picture">
            <img src={`/api/models/faces/thumb?id=${encodeURIComponent(f.id)}`} alt={f.name} loading="lazy" />
            {f.active && <span>使用中</span>}
          </div>
          <div className="face-info">
            <div><strong>{f.name || f.id}</strong><small>{f.kind === "builtin" ? "内置" : f.kind === "imported" ? "已导入" : "已登记"}
              {integrity && ` · ${result(integrity.faces, f.id)}`}</small></div>
            <div className="face-options" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setMenu(null); }}
              onKeyDown={e => { if (e.key === "Escape") { setMenu(null); e.currentTarget.querySelector("button")?.focus(); } }}>
              <button aria-label={`${f.name} 的操作`} aria-expanded={menu === f.id} onClick={() => setMenu(menu === f.id ? null : f.id)}>•••</button>
              {menu === f.id && <div className="face-pop" onClick={() => setMenu(null)}>
                <button disabled={!!busy || f.active} onClick={() => activateFace(f.id)}>设为当前</button>
                <button onClick={() => setSource(f)}>查看来源与授权</button>
                {f.kind === "imported" && <button className="danger" disabled={!!busy} onClick={() => removeFace(f.id)}>删除</button>}
              </div>}
            </div>
          </div>
        </article>)}
        {!overview?.faces && <p className="hint">人脸列表暂不可用</p>}
      </section> : <>
      <div className="card stack">
        <h2>RVC v2 音色模型</h2>
        <div className="table-scroll" tabIndex={0} role="region" aria-label="音色模型列表">
          <table>
            <thead><tr><th>名称</th><th>ID</th><th>格式</th><th>来源 / 许可 / 授权</th><th>完整性 / 大小</th><th>操作</th></tr></thead>
            <tbody>
              {voiceModels.map((m) => (
                <tr key={m.id}>
                  <td>{m.name}{selected === m.id ? <span className="ok-text"> · 当前</span> : ""}</td>
                  <td className="mono">{m.id}</td>
                  <td>{m.sample_rate ? `${m.sample_rate / 1000} kHz` : "—"} · {m.has_f0 ? "F0" : "无F0"} · {m.vocoder}<br />特征提取 {m.embedder}{m.has_index ? ` · index ${m.index_vectors} 向量` : ""}</td>
                  <td>来源：{m.source || "—"}<br />许可：{m.license || "—"}<br />授权：{m.authorization || "—"}{m.terms_url && <span className="terms"><br /><a href={m.terms_url} target="_blank" rel="noreferrer">使用条款</a></span>}</td>
                  <td>{integrity ? result(integrity.voice, m.id) : "未检查"}<br />{m.has_index ? "含 index" : "无 index"} · {m.file_bytes != null ? `${(m.file_bytes / 1048576).toFixed(1)} MB` : "—"}</td>
                  <td><div className="row">
                    <button className="small" disabled={busy !== null || selected === m.id} onClick={() => run("选择模型", () => post(`/api/voice/models/${encodeURIComponent(m.id)}/select`), "已加载音色模型")}>加载</button>
                    <button className="small danger" disabled={busy !== null} onClick={() => { if (window.confirm(`确认删除音色模型「${m.name}」？将同时删除其 index 与图标。`)) run("删除音色模型", () => del(`/api/voice/models/${encodeURIComponent(m.id)}?confirm=true`), "已删除"); }}>删除</button>
                  </div></td>
                </tr>
              ))}
              {!voiceModels.length && <tr><td colSpan={6} className="hint">{available ? "尚无音色模型，可下载示例或导入 .pth 文件。" : "音色模型列表暂不可用"}</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <div className="card stack">
        <div>
          <h3 style={{ marginBottom: 6 }}>示例音色模型（需遵守各模型使用条款）</h3>
          <div className="table-scroll" tabIndex={0} role="region" aria-label="示例模型列表">
            <table>
              <thead><tr><th>示例</th><th>状态</th><th>大小</th><th>条款</th><th>操作</th></tr></thead>
              <tbody>
                {samples.map((s) => (
                  <tr key={s.id}>
                    <td>{s.name} <span className="hint">({s.id})</span></td>
                    <td>{s.state}{s.state === "downloading" ? ` ${Math.round((s.progress?.bytes || 0) / 1048576)}/${Math.round((s.progress?.total || 1) / 1048576)} MB` : ""}</td>
                    <td>{(s.bytes / 1048576).toFixed(0)} MB</td>
                    <td><a href={s.terms_url} target="_blank" rel="noreferrer">使用条款</a></td>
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
      </>}
    </div>
  );
}
