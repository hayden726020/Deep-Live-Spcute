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

  const loadModels = useCallback(async () => {
    try {
      const r = await api("/api/voice/models");
      setAvailable(Array.isArray(r.models)); setVoiceModels(r.models || []); setSelected(r.selected || "");
    } catch { setAvailable(false); setVoiceModels([]); }
  }, []);
  const loadVoice = useCallback(async () => {
    await loadModels();
    try { const s = await api("/api/voice/samples"); setSamples(s.samples || []); } catch { setSamples([]); }
  }, [loadModels]);
  useEffect(() => { loadVoice(); }, [loadVoice, overview?.voice?.service?.state]);

  useEffect(() => {
    if (!voice || !samples.some(s => s.state === "downloading")) return;
    const controller = new AbortController();
    const { signal } = controller;
    const poll = async () => {
      try {
        const { samples: next } = await api("/api/voice/samples", { signal });
        if (signal.aborted) return;
        if (!Array.isArray(next)) return;
        setSamples(next);
        if (next.some((s: any) => s.state === "installed" &&
          samples.some(prev => prev.id === s.id && prev.state === "downloading"))) {
          loadModels();
        }
      } catch {
        if (!signal.aborted) timer = window.setTimeout(poll, 3000);
      }
    };
    let timer = window.setTimeout(poll, 1500);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [voice, samples, loadModels]);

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
        <p>授权：{source.authorization || "—"}</p>
        {source.imported_at && <p>导入时间：{source.imported_at}</p>}
        <p>文件大小：{source.file_bytes != null ? `${(source.file_bytes / 1048576).toFixed(1)} MB` : source.size != null ? `${source.size} 字节` : "—"}</p>
        {source.terms_url && <p><a href={source.terms_url} target="_blank" rel="noreferrer">查看使用条款</a></p>}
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
      </section> : <div className="voice-view stack">
        <section className="voice-grid" aria-label="RVC v2 音色模型">
          <button
            className="voice-drop"
            data-drag={drag}
            disabled={!!busy}
            onClick={() => setUpload([])}
            onDragOver={e => { e.preventDefault(); setDrag(true); }}
            onDragLeave={() => setDrag(false)}
            onDrop={e => { e.preventDefault(); setDrag(false); if (!busy) setUpload(Array.from(e.dataTransfer.files)); }}
          >
            <svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3z" />
              <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
            </svg>
            + 上传或拖拽音色模型
            <small>RVC v2 (.pth) · 安全加载校验</small>
          </button>

          {voiceModels.map((m) => {
            const active = selected === m.id;
            return (
              <article key={m.id} className="voice-tile" data-active={active}>
                <div className="voice-tile-head">
                  <div className="voice-icon" aria-hidden="true">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4" />
                    </svg>
                  </div>
                  <div className="voice-title-block">
                    <strong>{m.name || m.id}</strong>
                    <span className="mono">{m.id}</span>
                  </div>
                  {active && <span className="voice-active-pill">使用中</span>}
                </div>

                <div className="voice-tags">
                  {m.sample_rate != null && <span className="voice-tag">{m.sample_rate / 1000} kHz</span>}
                  <span className="voice-tag">{m.has_f0 ? "F0" : "无F0"}</span>
                  {m.vocoder && <span className="voice-tag">{m.vocoder}</span>}
                  {m.embedder && <span className="voice-tag">{m.embedder}</span>}
                  {m.has_index && <span className="voice-tag">index · {m.index_vectors ?? 0}</span>}
                  {m.file_bytes != null && <span className="voice-tag">{(m.file_bytes / 1048576).toFixed(1)} MB</span>}
                </div>

                <div className="voice-tile-foot">
                  <small className="voice-integrity">
                    {integrity ? result(integrity.voice, m.id) : (m.has_index ? "含 index" : "无 index")}
                  </small>
                  <div className="voice-actions">
                    <button
                      className={active ? "small" : "small primary"}
                      disabled={busy !== null || active}
                      onClick={() => run("选择模型", () => post(`/api/voice/models/${encodeURIComponent(m.id)}/select`), "已加载音色模型")}
                    >
                      {active ? "已加载" : "加载"}
                    </button>
                    <div
                      className="face-options"
                      onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setMenu(null); }}
                      onKeyDown={e => { if (e.key === "Escape") { setMenu(null); e.currentTarget.querySelector("button")?.focus(); } }}
                    >
                      <button aria-label={`${m.name} 的操作`} aria-expanded={menu === `v:${m.id}`} onClick={() => setMenu(menu === `v:${m.id}` ? null : `v:${m.id}`)}>•••</button>
                      {menu === `v:${m.id}` && (
                        <div className="face-pop" onClick={() => setMenu(null)}>
                          <button onClick={() => setSource(m)}>查看来源与授权</button>
                          {m.terms_url && <a className="voice-pop-link" href={m.terms_url} target="_blank" rel="noreferrer">使用条款</a>}
                          <button className="danger" disabled={busy !== null} onClick={() => { if (window.confirm(`确认删除音色模型「${m.name}」？将同时删除其 index 与图标。`)) run("删除音色模型", () => del(`/api/voice/models/${encodeURIComponent(m.id)}?confirm=true`), "已删除"); }}>删除</button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </article>
            );
          })}

          {!voiceModels.length && (
            <div className="voice-empty">
              <strong>{available ? "尚无音色模型" : "音色模型列表暂不可用"}</strong>
              <span className="hint">{available ? "可拖拽导入 .pth 文件，或从下方下载示例音色模型。" : "请先在「系统设置 → 服务与引擎」启动变声服务后重试。"}</span>
            </div>
          )}
        </section>

        <section className="card sample-card stack" aria-label="示例音色模型">
          <div className="sample-head">
            <div>
              <h2>示例音色模型</h2>
              <span className="hint">一键下载并自动校验，需遵守各模型使用条款</span>
            </div>
            <span className="voice-tag">{samples.length} 项</span>
          </div>

          {samples.length ? (
            <div className="sample-list">
              {samples.map((s) => {
                const downloading = s.state === "downloading";
                const received = s.progress?.bytes ?? 0;
                const total = s.progress?.total || s.bytes;
                const installed = s.state === "installed";
                const canDownload = s.state === "available" || s.state === "error";
                return (
                  <div className="sample-row" key={s.id}>
                    <div className="sample-meta">
                      <div className="sample-name">
                        <strong>{s.name}</strong>
                        <span className="mono">{s.id}</span>
                      </div>
                      <div className="sample-sub">
                        {s.bytes > 0 && <span className="voice-tag">{(s.bytes / 1048576).toFixed(0)} MB</span>}
                        {s.terms_url && <a href={s.terms_url} target="_blank" rel="noreferrer">使用条款</a>}
                        {downloading && (
                          <span className="hint">
                            下载中 {Math.round(received / 1048576)}{total > 0 && `/${Math.round(total / 1048576)}`} MB
                          </span>
                        )}
                        {s.state === "error" && <span className="err-text">下载异常，可重试</span>}
                      </div>
                      {downloading && (
                        <progress
                          className="sample-progress"
                          aria-label={`${s.name} 下载进度`}
                          max={total > 0 ? total : undefined}
                          value={total > 0 ? received : undefined}
                        />
                      )}
                    </div>
                    <div className="sample-action">
                      {canDownload ? (
                        <button
                          className="small primary"
                          disabled={busy !== null}
                          onClick={() => run("下载示例模型", () => post(`/api/voice/samples/${s.id}/download`), "已开始下载示例模型")}
                        >
                          {s.state === "error" ? "重试下载" : "下载"}
                        </button>
                      ) : installed ? (
                        <span className="sample-installed">已安装</span>
                      ) : (
                        <span className="voice-tag">处理中…</span>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="sample-empty hint">变声服务未运行或不可达，启动服务后将显示可下载的示例音色模型。</div>
          )}
        </section>
      </div>}
    </div>
  );
}
