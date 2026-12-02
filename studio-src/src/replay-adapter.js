// Browser helpers reused from the private Studio with a static-media transport.
export function sameOriginMedia(value) {
  if (typeof value !== 'string' || !value) return undefined;
  const base = new URL(import.meta.env.BASE_URL, location.origin);
  const url = new URL(value, base);
  return url.origin === base.origin && url.pathname.startsWith(base.pathname + 'data/replay/')
    ? url.href : undefined;
}
export const read = (value, ...keys) => keys.map(key => value?.[key]).find(item => item != null);
export const display = value => value == null || value === '' ? '—'
  : typeof value === 'object' ? JSON.stringify(value) : String(value);
export const clock = snap => {
  const stamp = snap?.observation_timestamp;
  return Number.isFinite(stamp) ? (snap.timestamp_unit === 'us' ? stamp / 1e6 : stamp).toFixed(6) + '초' : display(stamp);
};
export const ms = number => typeof number === 'number' ? Number(number.toFixed(1)) + ' ms' : display(number);
