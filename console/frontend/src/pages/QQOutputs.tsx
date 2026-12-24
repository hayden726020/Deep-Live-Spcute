export function QQOutputs({ session: s }: { session: any }) {
  const video = s?.video.active && s.video.fresh,
    audio = s?.audio.active && s.audio.fresh;
  return (
    <section className="card stack">
      <h2>QQ 通话输出</h2>
      <div className="preview-wrap">
        {video ? (
          <img
            alt="通话预览"
            src={
              "/api/video/preview/" +
              (s.video.face_enabled ? "swapped" : "original")
            }
          />
        ) : (
          <div className="preview-empty">等待有效画面</div>
        )}
      </div>
      <div role="status">
        OBS2MF ·{" "}
        {video
          ? s.video.face_enabled
            ? "换脸画面输出中"
            : "原始画面输出中"
          : "画面未确认"}
        <br />
        CABLE Output ·{" "}
        {audio
          ? s.audio.muted
            ? "已静音"
            : s.audio.actual === "raw"
              ? "原声输出中"
              : s.audio.actual === "ai"
                ? "变声输出中"
                : "声音未确认"
          : "声音未确认"}
      </div>
      <small>在 QQ 中分别选择以上摄像头和麦克风。</small>
    </section>
  );
}
