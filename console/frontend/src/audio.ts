import { BreathControl } from './BreathControl';
// 浏览器音频客户端：麦克风采集 -> WSS -> 控制台后端 -> vcclient-server(DirectML) -> 回传 -> 播放。
// 全部为真实音频流；所有指标来自实际收发帧（客户端侧按 input_end 样本号测往返延迟）。

const WORKLET_CODE = `
class DLPlaybackProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.micGain = 1;
    this.ring = [];            // 待播放 Float32Array 块
    this.ringOffset = 0;       // 当前块已播放偏移
    this.queuedSamples = 0;    // 缓冲中的样本总数
    this.delaySamples = 0;
    this.targetDelay = 0;
    this.statusTicks = 0;
    this.underruns = 0;
    this.playing = false;
    this.chunk = new Float32Array(480); // 每 10ms 上报一次输入
    this.chunkFill = 0;
    this.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'play') {
        this.ring.push(new Float32Array(m.buf));
        this.queuedSamples += m.buf.byteLength / 4;
        if (m.delaySamples !== undefined) this.delaySamples = m.delaySamples;
      } else if (m.type === 'delay') {
        this.delaySamples = Math.max(0, this.delaySamples + m.delaySamples - this.targetDelay);
        this.targetDelay = m.delaySamples;
      } else if (m.type === 'reset') {
        this.targetDelay = m.delaySamples ?? 0;
        this.delaySamples = this.targetDelay;
        this.underruns = 0;
        this.ring = []; this.ringOffset = 0; this.queuedSamples = 0; this.playing = false;
      }
    };
  }
  process(inputs, outputs) {
    const inp = inputs[0];
    const out = outputs[0];
    if (inp && inp[0]) {
      // Soft expansion below -42 dBFS, no extra buffering or hard mute.
      const raw = inp[0];
      let power = 0;
      for (let j = 0; j < raw.length; j++) power += raw[j] * raw[j];
      const db = 10 * Math.log10(power / raw.length + 1e-12);
      const target = 0.25 + 0.75 * Math.min(1, Math.max(0, (db + 58) / 16));
      const coeff = 1 - Math.exp(-1 / (sampleRate * (target > this.micGain ? 0.002 : 0.16)));
      const ch = this.filtered || (this.filtered = new Float32Array(raw.length));
      for (let j = 0; j < raw.length; j++) {
        this.micGain += coeff * (target - this.micGain);
        ch[j] = raw[j] * this.micGain;
      }
      let i = 0;
      while (i < ch.length) {
        const n = Math.min(ch.length - i, this.chunk.length - this.chunkFill);
        this.chunk.set(ch.subarray(i, i + n), this.chunkFill);
        this.chunkFill += n; i += n;
        if (this.chunkFill >= this.chunk.length) {
          const copy = this.chunk.slice();
          this.port.postMessage({ type: 'capture', buf: copy.buffer }, [copy.buffer]);
          this.chunkFill = 0;
        }
      }
    }
    const o = out[0];
    // 额外延迟：还没达到目标延迟时先不播
    if (!this.queuedSamples && !this.playing) { o.fill(0); return true; }
    let skip = Math.max(0, this.delaySamples);
    let produced = 0;
    while (produced < o.length) {
      if (skip > 0) {
        const take = Math.min(skip, o.length - produced);
        for (let k = 0; k < take; k++) o[produced + k] = 0;
        produced += take; skip -= take; this.delaySamples -= take;
        continue;
      }
      if (this.ring.length === 0) {
        for (let k = produced; k < o.length; k++) o[k] = 0;
        if (this.playing) { this.underruns++; this.playing = false; this.delaySamples = this.targetDelay; }
        break;
      }
      const cur = this.ring[0];
      const avail = cur.length - this.ringOffset;
      const take = Math.min(avail, o.length - produced);
      o.set(cur.subarray(this.ringOffset, this.ringOffset + take), produced);
      this.ringOffset += take; produced += take; this.queuedSamples -= take;
      this.playing = true;
      if (this.ringOffset >= cur.length) { this.ring.shift(); this.ringOffset = 0; }
    }
    if (++this.statusTicks % 32 === 0) this.port.postMessage({ type: 'status', queuedMs: (this.queuedSamples / sampleRate) * 1000, underruns: this.underruns });
    return true;
  }
}
registerProcessor('dl-playback', DLPlaybackProcessor);
`;

export interface AudioClientStats {
  connected: boolean;
  mode: "ai" | "passthrough" | null;
  ready: boolean;
  error: string | null;
  rttP50: number | null;
  rttP95: number | null;
  playoutMs: number;
  underruns: number;
  framesReceived: number;
  inputLevel: number | null;
  outputLevel: number | null;
  voiceEnabled: boolean;
}

function levelDb(buf: Float32Array): number | null {
  if (!buf.length) return null;
  let sum = 0;
  for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
  const rms = Math.sqrt(sum / buf.length);
  return Math.round(20 * Math.log10(Math.max(rms, 1e-6)) * 10) / 10;
}

export class AudioClient {
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private stream: MediaStream | null = null;
  private ws: WebSocket | null = null;
  private playout: number[] = [];
  private queuedMs = 0;
  private underruns = 0;
  private sentTimes = new Map<number, number>();
  private cumSent = 0;
  private lastInputDb: number | null = null;
  private lastOutputDb: number | null = null;
  private seq = 0;
  private inputBytes = 4;
  private outputBytes = 4;
  private extraDelayMs = 0;
  private statsTimer: number | null = null;
  private reconnectTimer: number | null = null;
  private manualStop = false;
  private voiceEnabled = true;
  private breath = new BreathControl();
  reduceBreath = true;
  private bright = false;
  gentleTone = false;
  softTone = false;
  private highShelf?: BiquadFilterNode;
  private rumble?: BiquadFilterNode;
  previewGain = 1;
  lowShelfDb = 0;
  private bodyShelf?: BiquadFilterNode;
  private presence?: BiquadFilterNode;
  private trim?: GainNode;

  setBright(on: boolean) {
    this.bright = on;
    const active = on && this.voiceEnabled;
    const now = this.ctx?.currentTime ?? 0;
    this.bodyShelf?.gain.setTargetAtTime(this.voiceEnabled ? (active && this.gentleTone ? -1.5 : this.lowShelfDb) : 0, now, 0.012);
    const soft = this.voiceEnabled && this.softTone;
    this.rumble?.frequency.setTargetAtTime(soft ? 125 : 5, now, 0.012);
    this.highShelf?.gain.setTargetAtTime(soft ? -9 : 0, now, 0.012);
    this.presence?.Q.setTargetAtTime(soft ? 0.88 : 1.05, now, 0.012);
    this.presence?.frequency.setTargetAtTime(soft ? 1750 : 1500, now, 0.012);
    this.presence?.gain.setTargetAtTime(active ? (soft ? 2.6 : this.gentleTone ? 2 : 4) : 0, now, 0.012);
    this.trim?.gain.setTargetAtTime((this.voiceEnabled ? this.previewGain : 1) * (active ? (this.softTone ? 0.95 : this.gentleTone ? 0.90 : 0.79) : 1), now, 0.012);
  }
  private audioCtxRate = 48000;

  public onStats: (s: Partial<AudioClientStats>) => void = () => {};
  public onStatus: (s: Partial<AudioClientStats>) => void = () => {};

  constructor(private opts: { deviceId?: string; sinkId?: string; playoutMs?: number }) {}

  setPlayout(ms: number) {
    this.underruns = 0;
  }

  async start(voiceEnabled: boolean) {
    this.manualStop = false;
    this.voiceEnabled = voiceEnabled;
    const constraints: MediaStreamConstraints = {
      audio: this.opts.deviceId
        ? { deviceId: { exact: this.opts.deviceId }, echoCancellation: false, noiseSuppression: true, autoGainControl: false }
        : { echoCancellation: false, noiseSuppression: true, autoGainControl: false },
      video: false,
    };
    this.stream = await navigator.mediaDevices.getUserMedia(constraints);
    this.ctx = new AudioContext({ sampleRate: 48000, latencyHint: "interactive" });
    this.audioCtxRate = this.ctx.sampleRate;
    // 输出设备选择（Chromium 支持 setSinkId）
    try {
      const anyCtx = this.ctx as any;
      if (this.opts.sinkId && typeof anyCtx.setSinkId === "function") {
        await anyCtx.setSinkId(this.opts.sinkId);
      }
    } catch (e) {
      // 设备不支持时忽略，使用系统默认输出
    }
    const blob = new Blob([WORKLET_CODE], { type: "application/javascript" });
    const url = URL.createObjectURL(blob);
    await this.ctx.audioWorklet.addModule(url);
    URL.revokeObjectURL(url);
    const src = this.ctx.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.ctx, "dl-playback", {
      numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1],
    });
    // Reduce low-frequency air blasts before the voice model.
    const highpass = this.ctx.createBiquadFilter();
    highpass.type = "highpass";
    highpass.frequency.value = 90;
    highpass.Q.value = 0.707;
    src.connect(highpass).connect(this.node);
    this.bodyShelf = this.ctx.createBiquadFilter();
    this.bodyShelf.type = "lowshelf";
    this.bodyShelf.frequency.value = 360;
    this.presence = this.ctx.createBiquadFilter();
    this.presence.type = "peaking";
    this.presence.frequency.value = 1500;
    this.presence.Q.value = 1.05;
    this.trim = this.ctx.createGain();
    this.rumble = this.ctx.createBiquadFilter();
    this.rumble.type = "highpass";
    this.rumble.frequency.value = 5;
    this.rumble.Q.value = -3;
    this.highShelf = this.ctx.createBiquadFilter();
    this.highShelf.type = "highshelf";
    this.highShelf.frequency.value = 7400;
    this.node.connect(this.rumble).connect(this.bodyShelf).connect(this.presence).connect(this.highShelf).connect(this.trim).connect(this.ctx.destination);
    this.node.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === "capture") {
        const f32 = new Float32Array(m.buf);
        this.lastInputDb = levelDb(f32);
        this.sendPcm(f32);
      } else if (m.type === "status") {
        this.queuedMs = m.queuedMs;
        this.underruns = m.underruns;
        this.onStats({ playoutMs: Math.round(m.queuedMs), underruns: m.underruns });
      }
    };
    this.connectWs();
  }

  private connectWs() {
    if (this.manualStop) return;
    const proto = location.protocol === "https:" ? "wss:" : "ws:";
    const ws = new WebSocket(`${proto}//${location.host}/api/audio`);
    ws.binaryType = "arraybuffer";
    this.ws = ws;
    ws.onopen = () => {
      ws.send(JSON.stringify({
        type: "hello", sample_rate: this.audioCtxRate, format: "f32", channels: 1,
        out_sample_rate: this.audioCtxRate, out_format: "f32",
      }));
    };
    ws.onmessage = (ev) => {
      if (typeof ev.data === "string") {
        let m: any;
        try { m = JSON.parse(ev.data); } catch { return; }
        if (m.type === "ready") {
          this.voiceEnabled = m.state !== "passthrough";
          this.setBright(this.bright);
          this.seq = 0;
          this.playout = [];
          this.queuedMs = 0;
          this.underruns = 0;
          this.node?.port.postMessage({ type: "reset", delaySamples: Math.round(Math.max(0, (this.opts.playoutMs ?? 80) + this.extraDelayMs) * this.audioCtxRate / 1000) });
          this.onStatus({ connected: true, ready: true, mode: this.voiceEnabled ? "ai" : "passthrough", error: null });
          this.onStats({ voiceEnabled: this.voiceEnabled });
        } else if (m.type === "control") {
          // 换脸/变声开关变化 → 重新握手
          if (!!m.voice_enabled !== this.voiceEnabled) this.reconnect();
        } else if (m.type === "sync") {
          this.applySync(m);
        } else if (m.type === "error") {
          this.onStatus({ error: m.message || "音频服务错误", connected: false });
          this.ws?.close();
        }
      } else {
        this.onBinary(ev.data as ArrayBuffer);
      }
    };
    ws.onclose = () => {
      this.onStatus({ connected: false, ready: false });
      if (!this.manualStop) {
        this.reconnectTimer = window.setTimeout(() => this.connectWs(), 1500);
      }
    };
    ws.onerror = () => { /* onclose 会处理重连 */ };
  }

  private applySync(m: any) {
    const delay = Number(m.audio_delay_ms || 0) + Number(m.manual_offset_ms || 0);
    this.extraDelayMs = delay;
    this.node?.port.postMessage({ type: "delay", delaySamples: Math.round(Math.max(0, (this.opts.playoutMs ?? 80) + delay) * this.audioCtxRate / 1000) });
  }

  private reconnect() {
    if (this.manualStop) return;
    try { this.ws?.close(); } catch { /* ignore */ }
    this.node?.port.postMessage({ type: "reset" });
    this.sentTimes.clear();
    this.cumSent = 0;
  }

  private sendPcm(f32: Float32Array) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.cumSent += f32.length;
    this.sentTimes.set(this.cumSent, performance.now());
    if (this.sentTimes.size > 400) {
      const first = this.sentTimes.keys().next().value;
      if (first !== undefined) this.sentTimes.delete(first);
    }
    const bytes = new Uint8Array(f32.buffer, f32.byteOffset, f32.byteLength);
    try {
      this.ws.send(bytes);
    } catch { /* ignore */ }
  }

  private onBinary(buf: ArrayBuffer) {
    if (buf.byteLength < 24) return;
    const dv = new DataView(buf);
    const seq = dv.getUint32(0, true);
    const n = dv.getUint32(4, true);
    const inputEnd = Number(dv.getBigUint64(8, true));
    const dropped = Number(dv.getBigUint64(16, true));
    this.seq = seq;
    const now = performance.now();
    // 找 input_end 对应样本的发送时刻（包含它的那个 10ms 块）
    let t = this.sentTimes.get(inputEnd);
    if (t === undefined) {
      for (const [k, v] of this.sentTimes) {
        if (k >= inputEnd) { t = v; break; }
      }
    }
    if (t !== undefined) {
      this.playout.push(now - t);
      if (this.playout.length > 120) this.playout.shift();
    }
    for (const k of Array.from(this.sentTimes.keys())) {
      if (k < inputEnd) this.sentTimes.delete(k);
    }
    const pcmBytes = buf.slice(24, 24 + n * this.outputBytes);
    const f32 = new Float32Array(pcmBytes);
    if (this.voiceEnabled) this.breath.process(f32, this.audioCtxRate, this.reduceBreath, this.softTone);
    this.lastOutputDb = levelDb(f32);
    this.node?.port.postMessage({ type: "play", buf: pcmBytes }, [pcmBytes]);
    this.framesReceived++;
  }

  private framesReceived = 0;

  async stop() {
    this.manualStop = true;
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer);
    if (this.statsTimer) window.clearInterval(this.statsTimer);
    try { this.ws?.close(); } catch { /* ignore */ }
    try { this.node?.disconnect(); } catch { /* ignore */ }
    try { this.stream?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
    try { await this.ctx?.close(); } catch { /* ignore */ }
    this.ctx = null; this.node = null; this.stream = null; this.ws = null;
    this.onStatus({ connected: false, ready: false, mode: null });
  }

  startStatsLoop() {
    if (this.statsTimer) return;
    this.statsTimer = window.setInterval(() => {
      if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
      const arr = [...this.playout].slice(-60);
      let rttP50: number | null = null;
      let rttP95: number | null = null;
      if (arr.length >= 3) {
        const sorted = [...arr].sort((a, b) => a - b);
        rttP50 = Math.round(sorted[Math.floor(sorted.length * 0.5)] * 10) / 10;
        rttP95 = Math.round(sorted[Math.floor(sorted.length * 0.95)] * 10) / 10;
      }
      const queued = this.queuedMs;
      this.onStats({
        rttP50, rttP95, playoutMs: Math.round(queued), underruns: this.underruns,
        framesReceived: this.framesReceived, inputLevel: this.lastInputDb, outputLevel: this.lastOutputDb,
      });
      try {
        this.ws.send(JSON.stringify({
          type: "stats", rtt_p50_ms: rttP50, playout_ms: this.opts.playoutMs ?? 80,
          underruns: this.underruns, frames: this.framesReceived,
        }));
      } catch { /* ignore */ }
    }, 1000);
  }
}

export async function listDevices(): Promise<{ mics: MediaDeviceInfo[]; speakers: MediaDeviceInfo[] }> {
  try {
    await navigator.mediaDevices.getUserMedia({ audio: true });
  } catch {
    // 用户可能拒绝授权；仍返回已有设备列表
  }
  const devs = await navigator.mediaDevices.enumerateDevices();
  return {
    mics: devs.filter((d) => d.kind === "audioinput"),
    speakers: devs.filter((d) => d.kind === "audiooutput"),
  };
}
