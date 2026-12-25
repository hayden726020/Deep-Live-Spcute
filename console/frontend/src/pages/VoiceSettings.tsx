const decodedChunk = [60, 80, 120, 160].map((ms) => ({
  v: ms / 1000,
  t: ms + " ms",
}));
import { useState, useEffect } from "react";
import { fmt, patch } from "../api";
export default function VoiceSettings({ overview }: any) {
  const st = overview?.state,
    vc = st?.voice || {};
  const [msg, set] = useState("");
  const [voiceParams, setVoiceParams] = useState<any>({});
  useEffect(() => {
    if (!st?.voice || Object.keys(voiceParams).length) return;
    setVoiceParams({
      pitch_shift: Number(vc.pitch_shift ?? 0),
      input_gain_db: Number(vc.input_gain_db ?? 0),
      output_gain_db: Number(vc.output_gain_db ?? 0),
      chunk_sec: Number(vc.chunk_sec ?? 0.12),
      context_sec: Number(vc.context_sec ?? 0.4),
      index_ratio: Number(vc.index_ratio ?? 0),
      protect: Number(vc.protect ?? 0.5),
      backend: vc.backend || "directml",
    });
  }, [vc, voiceParams]);
  const setParam = (k: string, v: any) =>
    setVoiceParams((p: any) => ({ ...p, [k]: v }));
  return (
    <section className="card stack">
      <h2>变声设置</h2>{" "}
      <div className="row">
        <label className="field">
          <span>
            音高（半音）<b>{fmt(voiceParams.pitch_shift, 1)}</b>
          </span>
          <input
            type="range"
            min={-12}
            max={12}
            step={0.5}
            value={voiceParams.pitch_shift ?? 0}
            onChange={(e) => setParam("pitch_shift", Number(e.target.value))}
          />
        </label>
        <label className="field">
          <span>
            输入增益 (dB)<b>{fmt(voiceParams.input_gain_db, 1)}</b>
          </span>
          <input
            type="range"
            min={-24}
            max={24}
            step={1}
            value={voiceParams.input_gain_db ?? 0}
            onChange={(e) => setParam("input_gain_db", Number(e.target.value))}
          />
        </label>
        <label className="field">
          <span>
            输出音量 (dB)<b>{fmt(voiceParams.output_gain_db, 1)}</b>
          </span>
          <input
            type="range"
            min={-24}
            max={24}
            step={1}
            value={voiceParams.output_gain_db ?? 0}
            onChange={(e) => setParam("output_gain_db", Number(e.target.value))}
          />
        </label>
      </div>
      <details>
        <summary>高级设置</summary>
        <div className="row">
          <label className="field">
            <span>音频块长</span>
            <select
              value={voiceParams.chunk_sec ?? 0.12}
              onChange={(e) => setParam("chunk_sec", Number(e.target.value))}
            >
              {decodedChunk.map((c) => (
                <option key={c.v} value={c.v}>
                  {c.t}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>上下文长度</span>
            <select
              value={voiceParams.context_sec ?? 0.4}
              onChange={(e) => setParam("context_sec", Number(e.target.value))}
            >
              <option value={0.2}>0.20s</option>
              <option value={0.3}>0.30s</option>
              <option value={0.4}>0.40s</option>
              <option value={0.5}>0.50s</option>
              <option value={0.56}>0.56s</option>
              <option value={0.64}>0.64s</option>
            </select>
          </label>
          <label className="field">
            <span>推理后端</span>
            <select
              value={voiceParams.backend ?? "directml"}
              onChange={(e) => setParam("backend", e.target.value)}
            >
              <option value="directml">DirectML（RX 6900 XT）</option>
              <option value="cpu">CPU（Ryzen 5 5600）</option>
            </select>
          </label>
        </div>
        <div className="row">
          <label className="field">
            <span>
              Index 混合率<b>{fmt(voiceParams.index_ratio, 2)}</b>
            </span>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={voiceParams.index_ratio ?? 0}
              onChange={(e) => setParam("index_ratio", Number(e.target.value))}
            />
          </label>
          <label className="field">
            <span>
              无声音保护<b>{fmt(voiceParams.protect, 2)}</b>
            </span>
            <input
              type="range"
              min={0}
              max={0.5}
              step={0.01}
              value={voiceParams.protect ?? 0.5}
              onChange={(e) => setParam("protect", Number(e.target.value))}
            />
          </label>
        </div>
      </details>
      <div>
        <div className="row" style={{ alignItems: "flex-end" }}>
          <button
            disabled={!Object.keys(voiceParams).length}
            onClick={() =>
              patch("/api/voice/settings", voiceParams)
                .then((r) => set(r?.ok === true ? "已保存" : "未确认保存"))
                .catch(() => set("保存失败"))
            }
          >
            保存音频参数
          </button>
          <span role="status">{msg}</span>
        </div>
      </div>
    </section>
  );
}
