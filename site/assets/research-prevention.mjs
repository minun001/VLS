import { publicMedia, publicStudyScenes } from './site.js?v=3';

export const predictionTimes = [1, 3, 5];
export const layerColors = {
  roi: '#59d9ad', lead: '#76c7ff', ego: '#b1c7d6', vehicle: '#62dfd1', forecast: '#d6b6ff', evidence: '#ffcf82',
};
const roadLegend = [['fill', layerColors.roi, '도로 ROI']];
const edgeLegend = [
  ['line', layerColors.lead, 'Ego–동일 차로 선행차'],
  ['dash', layerColors.ego, '그 외 Ego 관측'],
  ['line', layerColors.vehicle, '주변 차량쌍 관측'],
];
const distanceLegend = ['range', '', '저장 전방 거리 · 가까움 → 멂'];
export const cameraStages = [
  { key: 'roi', name: '도로 ROI', detail: '저장된 도로 영역과 ROI 차량의 하단 접점입니다.',
    legend: [...roadLegend, ['dot', layerColors.roi, 'ROI 차량']], showRoiCount: true },
  { key: 'distance', name: '차량 깊이', detail: 'ROI 차량의 저장 전방 거리(model-m)를 표시합니다.',
    legend: [...roadLegend, distanceLegend] },
  { key: 'topview', name: '탑뷰', detail: 'Road뷰의 ROI 차량을 관측 TKG에 저장된 좌표로 배치합니다.',
    legend: [...roadLegend, ['dot', layerColors.roi, '같은 색은 같은 프레임의 차량']] },
  { key: 'observed', name: '관측 TKG', detail: '같은 프레임의 Ego 기준점과 차량 하단 접점을 연결합니다.',
    legend: [...roadLegend, ...edgeLegend] },
  { key: 'dtgca', name: 'DTGCA 통합', detail: '궤적은 저장된 +1·+3·+5초 좌표를 잇습니다. LK·LLC·RLC는 +5초 기동 결과입니다.',
    legend: [...roadLegend, ...edgeLegend, ['dot', '#8ed4ff', '현재 위치'], ['ring', layerColors.forecast, '선택 시점의 미래 위치'],
      ['line', '#f3bf82', '차량별 궤적'], ['dash', layerColors.forecast, '같은 시각의 예측 차량쌍']] },
];

export async function loadPreventionReplay(id) {
  const catalogue = await publicStudyScenes;
  const scene = catalogue.find(item => item.id === id);
  const video = scene?.assets.find(asset => asset.scope === 'frame_comparison_video');
  const source = publicMedia(video, 'video');
  const analysis = publicMedia(scene?.assets.find(asset => asset.scope === 'frame_analysis'), 'analysis');
  if (!source || !analysis) throw new Error('공개 PREVENTION 영상과 분석 자료를 찾을 수 없습니다.');
  const response = await fetch(analysis, { credentials: 'omit' });
  if (!response.ok) throw new Error('PREVENTION 분석 자료를 불러올 수 없습니다.');
  const data = await response.json();
  if (data.version !== 1 || data.source.sha256 !== video.sha256 ||
      data.source.fps !== scene.fps || data.reference.frame / scene.fps !== scene.reference_seconds ||
      !['HOLD', 'LK'].includes(data.reference.decision)) {
    throw new Error('영상과 검증된 기준 결과가 일치하지 않습니다.');
  }
  const { source: layout, frames, reference } = data;
  const timeline = [];
  const masks = new Map();
  for (const record of frames) {
    if (record.first !== timeline.length || !Number.isSafeInteger(record.count) || record.count < 1 ||
        !record.roiMask.startsWith('data:image/webp;base64,') || record.actors.length !== record.topview?.actors.length ||
        timeline.length + record.count > layout.frameCount) {
      throw new Error('확인된 ROI와 영상 프레임이 일치하지 않습니다.');
    }
    timeline.push(...Array(record.count).fill(record));
    const mask = new Image();
    mask.src = record.roiMask;
    masks.set(record.first, mask);
  }
  const anchor = timeline[reference.frame];
  if (timeline.length !== layout.frameCount || anchor?.first !== reference.frame ||
      (reference.decision === 'LK' && !reference.corridor?.mask.startsWith('data:image/webp;base64,'))) {
    throw new Error('같은 프레임의 차량과 예측 결과가 일치하지 않습니다.');
  }
  return { scene, source, layout, timeline, anchor, reference, masks };
}

export function hasSourceLayout(video, layout) {
  return video.videoWidth === layout.width && video.videoHeight === layout.height * layout.rows &&
    Math.round(video.duration * layout.fps) === layout.frameCount;
}

export function drawSourceFrame(video, canvas, context, layout) {
  context.drawImage(video, 0, 0, layout.width, layout.height, 0, 0, canvas.width, canvas.height);
}

export function createTopview(canvas, records, { integrated = false } = {}) {
  const context = canvas.getContext('2d');
  const { width, height } = canvas;
  const bounds = { forward: 0, left: 0 };
  for (const record of new Set(records)) {
    for (const actor of record.topview.actors) {
      for (const point of [actor.xy, ...actor.past.flat(), ...actor.forecast.map(sample => sample.xy)]) {
        if (!point) continue;
        bounds.forward = Math.max(bounds.forward, point[0]);
        bounds.left = Math.max(bounds.left, Math.abs(point[1]));
      }
    }
  }
  const far = Math.ceil((bounds.forward + 4) / 20) * 20;
  const side = Math.max(5, 1 + Math.ceil(bounds.left));
  const originY = height - 31;
  const project = ([forward, left]) => [width * .5 - left * width * .38 / side, originY - forward * (height - 62) / far];
  const ego = project([0, 0]);
  const ink = '#101821';
  function line(points, color, weight = 1, dash = []) {
    if (points.length < 2) return;
    context.beginPath();
    context.moveTo(...points[0]);
    for (const point of points.slice(1)) context.lineTo(...point);
    context.lineWidth = weight;
    context.strokeStyle = color;
    context.setLineDash(dash);
    context.stroke();
    context.setLineDash([]);
  }
  function dot([x, y], color, future = false) {
    context.beginPath();
    context.arc(x, y, future ? 5.5 : 4.6, 0, Math.PI * 2);
    context.fillStyle = future ? ink : color;
    context.strokeStyle = future ? color : ink;
    context.lineWidth = 1.5;
    context.fill();
    context.stroke();
  }
  return function draw(record, stage, horizon) {
    const { actors, prediction } = record.topview;
    const future = stage === 'trajectory' || stage === 'dtgca';
    const observed = stage === 'observed';
    const positions = actors.map(actor => actor.xy ? project(actor.xy) : null);
    const endpoints = actors.map(actor => actor.forecast.find(sample => sample.time === horizon));
    context.fillStyle = ink;
    context.fillRect(0, 0, width, height);
    context.font = '600 16px system-ui, sans-serif';
    context.fillStyle = '#c4d2dc';
    context.fillText('전방 ↑ · model-m', 16, 22);
    if (future) context.fillText('+' + horizon + '초', width - 64, 22);
    for (let distance = 0; distance <= far; distance += 20) {
      const y = project([distance, 0])[1];
      line([[width * .11, y], [width * .89, y]], '#334452');
      context.fillText(String(distance), 22, y + 5);
    }
    for (const fraction of [-1, -.5, 0, .5, 1]) {
      line([project([0, fraction * side]), project([far, fraction * side])], '#334452');
    }
    context.fillText('좌측', width * .12, height - 10);
    context.fillText('우측', width * .85, height - 10);
    if (observed) {
      for (const actor of actors) {
        for (const segment of actor.past) line(segment.map(project), actor.color + '7d', 1.15);
      }
    }
    if (observed || (integrated && stage === 'dtgca')) {
      context.save();
      for (const [source, target, kind] of record.observation) {
        const a = source === -1 ? ego : positions[source];
        const b = positions[target];
        context.globalAlpha = integrated && stage === 'dtgca' && kind !== 'lead' ? .46 : 1;
        if (a && b) line([a, b], layerColors[kind], kind === 'lead' ? 2.6 : 1.2, kind === 'ego' ? [3, 4] : []);
      }
      context.restore();
    }
    if (future) {
      for (const [index, actor] of actors.entries()) {
        if (!positions[index] || !endpoints[index]) continue;
        const path = actor.forecast.filter(sample => sample.time <= horizon).map(sample => project(sample.xy));
        line([positions[index], ...path], actor.color, 2.3);
      }
      if (stage === 'dtgca') {
        for (const [source, target, time] of prediction) {
          if (time !== horizon || !endpoints[source] || !endpoints[target]) continue;
          line([project(endpoints[source].xy), project(endpoints[target].xy)], layerColors.forecast, 1.7, [5, 4]);
        }
      }
    }
    for (const [index, actor] of actors.entries()) {
      if (positions[index]) dot(positions[index], actor.color);
      if (future && endpoints[index]) dot(project(endpoints[index].xy), actor.color, true);
    }
    if (integrated && stage === 'dtgca' && horizon === 5) {
      const labels = [];
      const scale = Math.max(1, width / (canvas.clientWidth || width));
      for (const [index, sample] of endpoints.entries()) {
        const move = record.actors[index].move;
        if (move && sample) {
          badge(context, labels, move, project(sample.xy), actors[index].color, scale);
        }
      }
      context.font = '600 16px system-ui, sans-serif';
      context.textBaseline = 'alphabetic';
    }
    dot(ego, '#f4f8fb');
    context.fillStyle = '#f4f8fb';
    context.fillText('Ego', ego[0] + 9, ego[1] + 5);
  };
}

function badge(context, labels, text, [x, y], color, scale, side = 1) {
  const { width, height } = context.canvas;
  context.font = '600 ' + 10 * scale + 'px system-ui, sans-serif';
  context.textBaseline = 'middle';
  const padding = 4 * scale;
  const w = context.measureText(text).width + 2 * padding;
  const h = 13 * scale;
  for (const [direction, vertical] of [[side, -h - padding], [-side, -h - padding], [side, padding], [-side, padding]]) {
    const left = Math.max(0, Math.min(width - w, x + (direction > 0 ? padding : -w - padding)));
    const top = Math.max(0, Math.min(height - h, y + vertical));
    if (labels.some(box => left < box.left + box.w + scale && left + w + scale > box.left &&
        top < box.top + box.h + scale && top + h + scale > box.top)) continue;
    labels.push({ left, top, w, h });
    context.fillStyle = '#112333ef';
    context.fillRect(left, top, w, h);
    context.fillStyle = color;
    context.fillText(text, left + padding, top + h / 2);
    return;
  }
}

export function drawVerifiedLayers(canvas, context, record, layer, horizon, roi, evidence = []) {
  const { width, height } = canvas;
  const scale = Math.max(1, width / (canvas.clientWidth || width));
  const project = ([x, y]) => [x * width, y * height];
  const ego = project(record.ego);
  const actorPoints = record.actors.map(actor => project(actor.point));
  const hasEdges = layer === 'observed' || layer === 'dtgca';
  const hasDistances = layer === 'distance' || layer === 'dtgca';
  const ink = '#132432';
  const rangeColors = ['#ffc377', '#78d3ba', '#91bafa', '#c6abf4'];
  const labels = [];
  function line(points, color, weight = 1.6, dashed = false) {
    if (points.length < 2) return;
    context.beginPath();
    context.moveTo(...points[0]);
    for (const point of points.slice(1)) context.lineTo(...point);
    context.lineWidth = weight * scale;
    context.strokeStyle = color;
    context.setLineDash(dashed ? [4 * scale, 3 * scale] : []);
    context.stroke();
    context.setLineDash([]);
  }
  function marker([x, y], color, radius = 3, open = false) {
    context.beginPath();
    context.arc(x, y, radius * scale, 0, Math.PI * 2);
    context.fillStyle = open ? ink : color;
    context.strokeStyle = open ? color : ink;
    context.lineWidth = 1.25 * scale;
    context.fill();
    context.stroke();
  }
  const annotate = (text, point, color, side) => badge(context, labels, text, point, color, scale, side);

  context.save();
  if (layer === 'ar') {
    for (const actor of evidence) {
      marker(actorPoints[actor], layerColors.evidence, 5.8, true);
      annotate('판단 근거', actorPoints[actor], layerColors.evidence);
    }
    context.restore();
    return;
  }
  context.lineCap = 'round';
  context.lineJoin = 'round';
  if (roi?.complete && roi.naturalWidth) context.drawImage(roi, 0, 0, width, height);
  if (hasEdges) {
    for (const [source, target, kind] of record.observation) {
      const endpoints = [source === -1 ? ego : actorPoints[source], actorPoints[target]];
      const lead = kind === 'lead';
      line(endpoints, '#132432ba', lead ? 4 : 2.4, kind === 'ego');
      line(endpoints, layerColors[kind], lead ? 2.4 : 1.25, kind === 'ego');
    }
  }
  const futureEndpoints = [];
  if (layer === 'dtgca' || layer === 'trajectory') {
    for (const [index, actor] of record.actors.entries()) {
      const color = record.topview.actors[index].color;
      let segment = [];
      for (const point of actor.path) {
        if (!point) {
          line(segment, color, 1.7, true);
          segment = [];
        } else if (point.time <= horizon) {
          segment.push(project(point.point));
        }
      }
      line(segment, color, 1.7, true);
      futureEndpoints.push(actor.path.find(point => point?.time === horizon));
    }
    for (const [source, target, time] of layer === 'dtgca' ? record.prediction : []) {
      if (time !== horizon) continue;
      const a = futureEndpoints[source];
      const b = futureEndpoints[target];
      if (a && b) line([project(a.point), project(b.point)], '#d6b6ffcf', 1.2, true);
    }
  }
  for (const [index, actor] of record.actors.entries()) {
    const point = actorPoints[index];
    const forward = actor.forward;
    const range = Number.isFinite(forward);
    const tint = range ? rangeColors[Math.min(3, Math.floor(forward / 20))] : '#b8c9cf';
    const actorColor = record.topview.actors[index].color;
    marker(point, layer === 'distance' ? tint : actorColor);
    if (futureEndpoints[index]) {
      const endpoint = project(futureEndpoints[index].point);
      marker(endpoint, actorColor, 4, true);
      if (actor.move && horizon === 5) annotate(actor.move, endpoint, actorColor);
    }
  }
  if (hasEdges) {
    marker(ego, '#e1f4ff', 4);
    annotate('Ego', ego, '#e1f4ff');
  }
  if (hasDistances) {
    for (const [index, { forward }] of record.actors.entries()) {
      if (!Number.isFinite(forward)) continue;
      const tint = rangeColors[Math.min(3, Math.floor(forward / 20))];
      annotate(forward.toFixed(forward < 1 ? 2 : 1), actorPoints[index], layer === 'distance' ? tint : '#eef6fa', -1);
    }
  }
  context.restore();
}
