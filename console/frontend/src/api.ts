export async function api<T = any>(path: string, opts: RequestInit = {}): Promise<T> {
  const init: RequestInit = { credentials: "same-origin", ...opts };
  if (opts.body && !(opts.body instanceof FormData)) {
    init.headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
  }
  const r = await fetch(path, init);
  if (r.status === 401) {
    window.dispatchEvent(new CustomEvent("dl-unauthorized"));
    throw new Error("未登录或登录已过期");
  }
  let data: any = null;
  try {
    data = await r.json();
  } catch {
    data = null;
  }
  if (!r.ok) {
    throw Object.assign(new Error((data && (data.detail || data.message)) || `HTTP ${r.status}`),{status:r.status});
  }
  return data as T;
}

export const post = <T = any>(path: string, body: any = {}) =>
  api<T>(path, { method: "POST", body: JSON.stringify(body) });

export const patch = <T = any>(path: string, body: any = {}) =>
  api<T>(path, { method: "PATCH", body: JSON.stringify(body) });

export const del = <T = any>(path: string) => api<T>(path, { method: "DELETE" });

export function fmt(v: any, digits = 0, unit = ""): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return "不可用";
  return Number(v).toFixed(digits) + unit;
}

export function fmtUptime(sec: number | null | undefined): string {
  if (!sec && sec !== 0) return "—";
  const s = Math.floor(sec);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const r = s % 60;
  return h > 0 ? `${h}小时${m}分${r}秒` : `${m}分${r}秒`;
}
