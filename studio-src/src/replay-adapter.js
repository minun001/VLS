export const list = value => Array.isArray(value) ? value : [];
export const isRecord = value => value !== null && typeof value === 'object' && !Array.isArray(value);
export const point = value => Array.isArray(value) && value.length === 2 && value.every(Number.isFinite);

export function sameOriginMedia(value) {
  if (typeof value !== 'string' || !value) return undefined;
  const base = new URL(import.meta.env.BASE_URL, location.origin);
  try {
    const url = new URL(value, base);
    return url.origin === base.origin && url.pathname.startsWith(base.pathname + 'data/replay/') &&
      !url.search && !url.hash && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

export function elapsedTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const totalTenths = Math.floor(seconds * 10 + 0.000001);
  const minutes = Math.floor(totalTenths / 600);
  return minutes + ':' + (totalTenths % 600 / 10).toFixed(1).padStart(4, '0');
}

const internalText = /(?<![A-Za-z0-9])(?:[A-Z]\d{2,}|E\d|r\d+d\d+)(?![A-Za-z0-9])|(?:[a-z]-[a-z]{1,2}\d+-v\d+|ego action lo(?:ra)|context v\d+|reconstruction v\d+|phase\d+|check(?:point)|adapter(?: id)|run(?: id)|traceback|server[- ]\d+)|(?:[A-Za-z]:\\|\/home\/|\/mnt\/|\/prototype\?|127\.0\.0\.1)/i;

export function publicText(value) {
  if (typeof value !== 'string') return undefined;
  const text = value.trim();
  if (!text || text.length > 1200 || /^(?:\[|\{|```)|"[^"]+"\s*:/.test(text) || internalText.test(text)) return undefined;
  return text;
}

export function vehicleKey(value) {
  const id = Number.isSafeInteger(value) ? String(value) : publicText(value);
  if (id && /^[A-Za-z가-힣0-9][A-Za-z가-힣0-9 _-]{0,23}$/.test(id)) {
    return /^ego$/i.test(id) ? 'ego' : id;
  }
  return undefined;
}

export const vehicleLabel = id => id === 'ego' ? '자차' : '차량 ' + id;

export function verifiedTimeline(timeline, videoPath, runtime) {
  if (!videoPath || !Number.isFinite(runtime) || runtime <= 0 ||
      timeline?.version !== 1 || timeline.alignment !== 'VERIFIED' ||
      timeline.video_time_basis !== 'observation_video_seconds' || timeline.video !== videoPath ||
      !Array.isArray(timeline.records) || !timeline.records.length) return null;
  let previousEnd = 0;
  for (const record of timeline.records) {
    if (!isRecord(record)) return null;
    const start = record.start_seconds, end = record.end_seconds;
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < previousEnd ||
        end <= start || end > runtime + 0.05) return null;
    if (![record.tracks, record.observation_tkg, record.prediction_tkg,
      record.future_prediction, record.vlm_results].some(isRecordOrResults)) return null;
    previousEnd = end;
  }
  return timeline.records;
}

function isRecordOrResults(value) {
  return isRecord(value) || (Array.isArray(value) && value.length > 0 && value.every(isRecord));
}

export function currentRecord(records, seconds) {
  if (!records || !Number.isFinite(seconds) || seconds < 0) return undefined;
  let start = 0, end = records.length - 1;
  while (start <= end) {
    const index = Math.floor((start + end) / 2);
    const item = records[index];
    if (seconds < item.start_seconds) end = index - 1;
    else if (seconds >= item.end_seconds) start = index + 1;
    else return item;
  }
  return undefined;
}

function snapshot(value) {
  if (!isRecord(value)) return undefined;
  return isRecord(value.snapshot) ? value.snapshot : value;
}

function sameCoordinates(base, other) {
  const axes = value => Array.isArray(value?.coordinate_axes) && value.coordinate_axes.join(',') === 'forward,left';
  return axes(base) && axes(other) && base.coordinate_unit === 'model-m' && other.coordinate_unit === 'model-m' &&
    typeof base.coordinate_system === 'string' && base.coordinate_system.length > 0 &&
    base.coordinate_system === other.coordinate_system;
}

function sameMoment(base, other, synchronized) {
  const left = base?.observation_timestamp, right = other?.observation_timestamp;
  if (!Number.isFinite(left) || !Number.isFinite(right)) return synchronized;
  return left === right && ['us', 'ms', 's'].includes(base.timestamp_unit) && base.timestamp_unit === other.timestamp_unit;
}

export function spatialRecord(tracks, future, synchronized = false) {
  const observation = snapshot(tracks);
  const prediction = snapshot(future);
  if (!observation || !sameCoordinates(observation, observation)) return null;
  const linked = prediction && sameCoordinates(observation, prediction) && sameMoment(observation, prediction, synchronized);
  return {
    observation,
    prediction: linked ? prediction : null,
  };
}

const lateralLabels = {
  KEEP_LANE: '현재 차로 유지',
  CONSIDER_LEFT_LANE_CHANGE: '좌측 차로 변경 검토',
  CONSIDER_RIGHT_LANE_CHANGE: '우측 차로 변경 검토',
  ABSTAIN: '판단 보류',
};
const longitudinalLabels = {
  ABSTAIN: '판단 보류',
  MAINTAIN_SPEED: '속도 유지 검토',
  CONSIDER_DECELERATION: '감속 검토',
};

function inputVerification(row) {
  return row.technical_status === 'PASS' || row.technical_status === 'VERIFIED';
}

export function advisoryRecord(source) {
  const entries = Array.isArray(source) ? source : [source];
  const record = entries.find(row => isRecord(row) && row.actual_run_verified === true);
  if (!record) return null;
  const output = isRecord(record.output) ? record.output : record;
  const status = output.status;
  const audited = inputVerification(record);
  const evidence = audited ? list(record.evidence_ids).filter(value => typeof value === 'string' && value.trim()) : [];
  const verifiedEvidence = audited ? list(record.verified_evidence)
    .filter(item => isRecord(item) && item.verified === true)
    .map(item => publicText(item.description)).filter(Boolean) : [];
  const conditions = list(output.conditions).map(publicText).filter(Boolean);
  const conditional = audited && status === 'CONDITIONAL' && record.presentation_eligible === true &&
    (evidence.length || verifiedEvidence.length) && conditions.length > 0;
  const supportedLateral = conditional && Object.hasOwn(lateralLabels, output.action?.lateral);
  const supportedLongitudinal = conditional && Object.hasOwn(longitudinalLabels, output.action?.longitudinal);
  const direction = supportedLateral && output.action.lateral !== 'ABSTAIN' ? output.action.lateral : null;
  const longitudinal = supportedLongitudinal ? longitudinalLabels[output.action.longitudinal] : undefined;
  const shown = direction || (longitudinal && longitudinal !== longitudinalLabels.ABSTAIN);
  return {
    state: shown ? 'conditional' : 'held',
    direction,
    lateral: supportedLateral ? lateralLabels[output.action.lateral] : undefined,
    longitudinal,
    vehicle: audited ? vehicleKey(output.target_vehicle_id) : undefined,
    explanation: audited ? publicText(output.public_explanation ?? output.explanation) : undefined,
    future: audited ? publicText(output.future_situation) : undefined,
    conditions: shown ? conditions : [],
    heldReason: publicText(output.public_held_reason),
    evidence,
    verifiedEvidence,
  };
}
