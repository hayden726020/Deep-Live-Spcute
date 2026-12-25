import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import { api } from "../api";
import "./importSheet.css";

type ImportSheetProps = {
  voice: boolean;
  initial: File[];
  close: () => void;
  complete: () => void;
};

function validate(files: File[], voice: boolean) {
  if (voice && files.length > 1) return "一次只能导入一个 .pth 音色模型。";
  for (const file of files) {
    if (!file.size) return `${file.name} 是空文件，请重新选择。`;
    if (voice) {
      if (!/\.pth$/i.test(file.name)) return "请选择 RVC v2 的 .pth 文件。";
    } else {
      if (!/\.(jpe?g|png|webp|bmp)$/i.test(file.name)) return `${file.name} 格式不支持，请选择 JPG、PNG、WebP 或 BMP 图片。`;
      if (file.size > 20 * 1024 * 1024) return `${file.name} 超过 20 MB，请选择更小的图片。`;
    }
  }
  return "";
}

export default function ImportSheet({ voice, initial, close, complete }: ImportSheetProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState(initial);
  const [authorized, setAuthorized] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const invalid = validate(files, voice);
  const canSubmit = files.length > 0 && !invalid && authorized && !busy;
  const defaultName = files[0]?.name.replace(/\.pth$/i, "");

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  function select(next: File[]) {
    setFiles(next);
    setAuthorized(false);
    setError("");
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canSubmit) return;
    const body = new FormData(event.currentTarget);
    if (voice && !body.get("name")) body.set("name", defaultName);
    body.append("authorization", voice
      ? "导入者声明：本人或已获得明确授权的音色模型"
      : "导入者声明：本人或已获得明确授权（肖像权/著作权）");
    files.forEach(file => body.append(voice ? "file" : "files", file));
    setBusy(true);
    setError("");
    try {
      const result = await api(voice ? "/api/voice/models/upload" : "/api/models/faces", { method: "POST", body });
      if (!result || result.ok === false) throw new Error(result?.detail || result?.message || "服务未确认导入");
    } catch (err) {
      setError(`导入失败：${err instanceof Error ? err.message : String(err)}`);
      setBusy(false);
      return;
    }
    complete();
  }

  return (
    <dialog className="import-sheet" ref={dialog} aria-labelledby="import-title"
      onCancel={event => { event.preventDefault(); if (!busy) close(); }}
      onDragOver={event => event.preventDefault()} onDrop={event => event.preventDefault()}>
      <form className="stack" onSubmit={submit} aria-busy={busy}>
        <header className="card-head">
          <h2 id="import-title">{voice ? "导入音色模型" : "导入人脸素材"}</h2>
          <button type="button" className="import-close" aria-label="关闭" disabled={busy} onClick={close}>×</button>
        </header>
        <input ref={picker} hidden type="file" multiple={!voice} disabled={busy}
          aria-label={voice ? "音色模型文件" : "人脸图片"}
          accept={voice ? ".pth" : "image/jpeg,image/png,image/webp,image/bmp"}
          onChange={event => {
            if (event.target.files?.length) select(Array.from(event.target.files));
            event.target.value = "";
          }} />
        <button type="button" className="import-drop" disabled={busy} data-drag={dragging}
          onClick={() => picker.current?.click()}
          onDragOver={event => { event.preventDefault(); if (!busy) setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={event => {
            event.preventDefault();
            setDragging(false);
            if (!busy && event.dataTransfer.files.length) select(Array.from(event.dataTransfer.files));
          }}>
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 16V3m-5 5 5-5 5 5M3 15v4a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-4" />
          </svg>
          {dragging ? "松开以选择文件" : files.length ? "点击或拖拽替换文件" : "点击选择或拖拽文件至此"}
          <span className="hint">{voice ? "RVC v2 · 单个 .pth 文件 · 32 / 40 / 48 kHz" : "JPG / PNG / WebP / BMP · 每张 ≤20 MB · 可多选"}</span>
        </button>
        {files.length > 0 && <ul className="import-files" aria-label="已选文件">
          {files.map((file, index) => <li key={index}>
            <span>{file.name}</span>
            <small>{file.size >= 1048576 ? `${(file.size / 1048576).toFixed(1)} MB` : `${Math.ceil(file.size / 1024)} KB`}</small>
            <button type="button" disabled={busy} aria-label={`移除 ${file.name}`}
              onClick={() => select(files.filter((_, i) => i !== index))}>移除</button>
          </li>)}
        </ul>}
        {invalid && <p role="alert" className="err-text">{invalid}</p>}
        <div className="import-fields">
          {voice && <>
            <label>显示名称<input type="text" name="name" placeholder={defaultName || "默认使用文件名"} disabled={busy} /></label>
            <label>特征提取模型
              <select name="embedder" disabled={busy} title="Applio 训练模型才需要指定">
                <option value="">自动</option>
                <option value="contentvec">contentvec</option>
                <option value="chinese-hubert-base">chinese-hubert-base</option>
                <option value="japanese-hubert-base">japanese-hubert-base</option>
                <option value="korean-hubert-base">korean-hubert-base</option>
              </select>
            </label>
          </>}
          {!voice && <label>素材名称<input type="text" placeholder="选填，仅在本次弹窗显示" disabled={busy} /></label>}
        </div>
        <details><summary>高级选项（来源、许可证与备注）</summary><div className="import-fields">
          <label>来源<input type="text" name="source" placeholder={voice ? "自录训练 / 项目主页" : "本人自拍 / 授权图库"} disabled={busy} /></label>
          <label>{voice ? "许可证/条款" : "许可证/备注"}<input type="text" name="license_note" placeholder="选填" disabled={busy} /></label>
        </div></details>
        <label className="import-auth">
          <input type="checkbox" checked={authorized} disabled={busy} onChange={event => setAuthorized(event.target.checked)} />
          {voice ? "我确认拥有该音色模型的授权（本人声音、虚构角色或明确授权），仅用于娱乐创作等已授权用途"
            : "我确认拥有该人脸照片的使用权，仅用于个人创作或已获授权场景"}
        </label>
        <p className="hint">{voice ? "导入时会检查 RVC v2 格式，支持有或无 F0。导入后不会自动加载。" : "导入后自动计算 SHA-256 并登记来源与授权信息。"}</p>
        {error && <p role="alert" className="err-text">{error}</p>}
        <footer className="row">
          <button type="button" disabled={busy} onClick={close}>取消</button>
          <button className="primary" type="submit" disabled={!canSubmit}>{busy ? "导入中…" : "确认导入"}</button>
        </footer>
      </form>
    </dialog>
  );
}
