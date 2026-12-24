export function QQOutputs({data}: {data: any}) {
  const rows = [
    ["低延迟画面", data?.camera, data?.camera?.mode ? `${data.camera.mode} · ${data.camera.fps} fps` : "等待新帧"],
    ["OBS2MF", data?.broker, data?.broker?.ok ? "设备已识别" : "未识别设备"],
    ["音频补偿", data?.audio, data?.audio?.extra_ms ? `+${data.audio.extra_ms} ms · ${data.audio.warnings} 次警告` : "等待音频流"]
  ];
  return <section className="card stack">
    <div className="row between"><h2>QQ 通话输出</h2><span className="hint">一键启动会开启耳麦转发 · QQ 请选择 OBS2MF 和 CABLE Output</span></div>
    <div className="grid cols-3">{rows.map(([label, item, detail]) =>
      <div className="row" key={label}>
        <strong>{label}</strong>
        <span className={`chip ${item?.ok ? "ok" : item?.running ? "warn" : ""}`}>
          <span className="led" />{!item ? "检测中" : !item.running ? "已停止" : item.ok ? detail : "异常 · " + detail}
        </span>
      </div>)}</div>
  </section>;
}
