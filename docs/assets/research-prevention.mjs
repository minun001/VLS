import { publicMedia, publicStudyScenes } from './site.js?v=4';
import { depthColor, depthTextColor, roadDepthMask, topDepthMask } from './research-depth.mjs?v=3';

export const predictionTimes = [1, 3, 5];
export const layerColors = {
  roi: '#59d9ad', lead: '#76c7ff', ego: '#b1c7d6', vehicle: '#62dfd1', forecast: '#d6b6ff', evidence: '#ffcf82',
};
const laneColor = '#f2d88e';
const depthRoadOpacity = .24;
const depthTopOpacity = .40;
const roadLegend = [['fill', layerColors.roi, '도로 ROI 복원 영역'], ['line', laneColor, 'Ego 차로 경계']];
const roiContact = ['ring', layerColors.roi, '확인된 ROI 차량 접점'];
const edgeLegend = [
  ['line', layerColors.lead, 'Ego–동일 차로 선행차'],
  ['dash', layerColors.ego, '그 외 Ego 관측'],
  ['line', layerColors.vehicle, '주변 차량쌍 관측'],
];
export const cameraStages = [
  { key: 'roi', name: '도로 ROI', detail: '도로 영역은 보관 영상에서 복원했습니다. 녹색 원은 원자료로 확인된 ROI 차량의 하단 접점입니다.',
    legend: [...roadLegend, roiContact], showRoiCount: true },
  { key: 'distance', name: '차량 깊이', detail: 'ROI 차량의 윤곽과 거리 표식에 현재 전방 거리 색을 표시합니다.',
    legend: roadLegend },
  { key: 'topview', name: '좌표 투영', detail: 'Road View의 ROI 차량과 Ego 차로 경계를 같은 좌표계로 맞춥니다.',
    legend: [...roadLegend, roiContact] },
  { key: 'observed', name: '관측 TKG', detail: '같은 프레임의 Ego 기준점과 차량 하단 접점을 연결합니다.',
    legend: [...roadLegend, ...edgeLegend] },
  { key: 'dtgca', name: 'DTGCA 통합', detail: '궤적은 저장된 +1·+3·+5초 좌표를 잇습니다. LK·LLC·RLC는 +5초 기동 결과입니다.',
    legend: [...roadLegend, ...edgeLegend, ['dot', '#8ed4ff', '현재 위치'], ['ring', layerColors.forecast, '선택 시점의 미래 위치'],
      ['line', '#f3bf82', 'DTGCA 궤적 (차량 색)'], ['dash', layerColors.forecast, '예측 엣지']] },
];

export async function loadPreventionReplay(id, preloadSource) {
  const catalogue = await publicStudyScenes;
  const scene = catalogue.find(item => item.id === id);
  const video = scene?.assets.find(asset => asset.scope === 'frame_comparison_video');
  const source = publicMedia(video, 'video');
  const asset = scene?.assets.find(asset => asset.scope === 'frame_analysis');
  const analysis = publicMedia(asset, 'analysis');
  if (!source || !analysis) throw new Error('공개 PREVENTION 영상과 분석 자료를 찾을 수 없습니다.');
  const videoUrl = new URL(source);
  videoUrl.searchParams.set('v', video.sha256.slice(0, 12));
  preloadSource?.(videoUrl.href);
  const analysisUrl = new URL(analysis);
  analysisUrl.searchParams.set('v', asset.sha256.slice(0, 12));
  const response = await fetch(analysisUrl, { credentials: 'omit' });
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
  const groundMasks = new Map();
  for (const record of frames) {
    if (record.first !== timeline.length || !Number.isSafeInteger(record.count) || record.count < 1 ||
        !record.roiMask.startsWith('data:image/webp;base64,') || record.actors.length !== record.topview?.actors.length ||
        record.depthPlane?.length !== 2 || !record.depthPlane.every(row => row.length === 3 && row.every(Number.isFinite)) ||
        timeline.length + record.count > layout.frameCount) {
      throw new Error('확인된 ROI와 영상 프레임이 일치하지 않습니다.');
    }
    timeline.push(...Array(record.count).fill(record));
    const mask = new Image();
    mask.src = record.roiMask;
    masks.set(record.first, mask);
    if (record.topview.ground) {
      const groundMask = new Image();
      groundMask.src = record.topview.ground.roiMask;
      groundMasks.set(record.first, groundMask);
    }
  }
  const anchor = timeline[reference.frame];
  if (timeline.length !== layout.frameCount || anchor?.first !== reference.frame ||
      groundMasks.size !== frames.length ||
      (reference.decision === 'LK' && !reference.corridor?.mask.startsWith('data:image/webp;base64,'))) {
    throw new Error('같은 프레임의 차량과 예측 결과가 일치하지 않습니다.');
  }
  return { scene, source: videoUrl.href, layout, timeline, anchor, reference, masks, groundMasks };
}

export function describePredictionEdges(record, horizon) {
  const key = ([source, target]) => [Math.min(source, target), Math.max(source, target)].join('/');
  const road = record.prediction.filter(edge => edge[2] === horizon);
  const top = record.topview.prediction.filter(edge => edge[2] === horizon);
  const roadKeys = new Set(road.map(key));
  const topKeys = new Set(top.map(key));
  const shared = top.filter(edge => roadKeys.has(key(edge))).length;
  const fromPlane = new Set(record.actors.map((actor, index) =>
    actor.path.some(point => point?.time === horizon && point.fromRoadPlane) ? index : null));
  const projected = road.filter(([source, target]) => fromPlane.has(source) || fromPlane.has(target)).length;
  const labels = ['공통 예측 엣지 ' + shared + '개'];
  if (projected) labels.push('도로 평면 재투영 ' + projected + '개');
  if (top.length > shared) labels.push('Top View에만 ' + (top.length - shared) + '개');
  const roadOnly = road.filter(edge => !topKeys.has(key(edge))).length;
  if (roadOnly) labels.push('Road View에만 ' + roadOnly + '개');
  return labels.join(' · ');
}

export function hasSourceLayout(video, layout) {
  return video.videoWidth === layout.width && video.videoHeight === layout.height * layout.rows &&
    Math.round(video.duration * layout.fps) === layout.frameCount;
}

export function drawSourceFrame(video, canvas, context, layout) {
  context.drawImage(video, 0, 0, layout.width, layout.height, 0, 0, canvas.width, canvas.height);
}

export function createVehiclePicker(road, map, choices, onSelect) {
  let record = null;
  let mapPoints = null;
  let choiceKey = '';

  function pointer(event, canvas) {
    const { left, top, width, height } = canvas.getBoundingClientRect();
    return [(event.clientX - left) / width, (event.clientY - top) / height];
  }

  road.addEventListener('click', event => {
    if (!record) return;
    const [x, y] = pointer(event, road);
    let target = null;
    let area = Infinity;
    for (const [index, actor] of record.actors.entries()) {
      if (!actor.box || !record.topview.actors[index].xy) continue;
      const [left, top, right, bottom] = actor.box;
      const size = (right - left) * (bottom - top);
      if (x >= left && x <= right && y >= top && y <= bottom && size < area) {
        target = index;
        area = size;
      }
    }
    onSelect(target);
  });

  map.addEventListener('click', event => {
    if (!mapPoints) return;
    const [x, y] = pointer(event, map);
    let distance = 14;
    let target = null;
    for (const points of [mapPoints.positions, mapPoints.futurePositions]) {
      for (const [index, point] of points.entries()) {
        if (!point) continue;
        const offset = Math.hypot((point[0] / map.width - x) * map.clientWidth,
          (point[1] / map.height - y) * map.clientHeight);
        if (offset < distance) {
          target = index;
          distance = offset;
        }
      }
    }
    onSelect(target);
  });

  return function update(next, points, focused = null) {
    record = next;
    mapPoints = record ? points : null;
    const actors = record?.topview.actors ?? [];
    const key = JSON.stringify(actors.map(actor => actor.xy ? [actor.name, actor.color] : null));
    if (key !== choiceKey) {
      choiceKey = key;
      choices.hidden = !actors.some(actor => actor.xy);
      choices.replaceChildren(...actors.flatMap((actor, index) => {
        if (!actor.xy) return [];
        const control = document.createElement('button');
        control.type = 'button';
        control.dataset.vehicle = String(index);
        control.style.setProperty('--vehicle-color', actor.color);
        control.addEventListener('click', () => onSelect(index));
        return [control];
      }));
    }
    for (const choice of choices.children) {
      const index = Number(choice.dataset.vehicle);
      const actor = actors[index];
      const distance = actor.xy[0].toFixed(1);
      const title = actor.name + ' · ' + distance;
      if (choice.textContent !== title) choice.textContent = title;
      choice.title = '전방 거리 ' + distance + ' model-m';
      choice.setAttribute('aria-pressed', String(index === focused));
    }
  };
}

function focusOpacity(focused, ...actors) {
  return focused === null || actors.includes(focused) ? 1 : .22;
}

function focusedNeighbors(focused, edges) {
  const neighbors = new Set();
  if (focused === null) return neighbors;
  for (const [source, target] of edges) {
    if (source === focused) neighbors.add(target);
    if (target === focused) neighbors.add(source);
  }
  return neighbors;
}

export function createTopview(canvas, records, { integrated = false, groundMasks } = {}) {
  const context = canvas.getContext('2d');
  const { width, height } = canvas;
  const bounds = { forward: 0, left: 0, road: 0 };
  for (const record of new Set(records)) {
    bounds.road = Math.max(bounds.road, record.topview.ground?.side ?? 0);
    for (const actor of record.topview.actors) {
      for (const point of [actor.xy, ...actor.past.flat(), ...actor.forecast.map(sample => sample.xy)]) {
        if (!point) continue;
        bounds.forward = Math.max(bounds.forward, point[0]);
        bounds.left = Math.max(bounds.left, Math.abs(point[1]));
      }
    }
  }
  const far = Math.ceil((bounds.forward + 4) / 20) * 20;
  const side = Math.max(5, bounds.road, 1 + Math.ceil(bounds.left));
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
  return function draw(record, stage, horizon, focused = null, showDepth = false) {
    const { actors, prediction, ground } = record.topview;
    const future = stage === 'trajectory' || stage === 'dtgca';
    const observed = stage === 'observed';
    const showRoiContacts = stage === 'roi' || stage === 'topview';
    const positions = actors.map(actor => actor.xy ? project(actor.xy) : null);
    const endpoints = actors.map(actor => actor.forecast.find(sample => sample.time === horizon));
    const futurePositions = endpoints.map(sample => future && sample ? project(sample.xy) : null);
    const futureEdges = stage === 'dtgca' ? prediction.filter(([source, target, time]) =>
      time === horizon && futurePositions[source] && futurePositions[target]) : [];
    const forecastNeighbors = focusedNeighbors(focused, futureEdges);
    const observationNeighbors = focusedNeighbors(focused,
      observed || (integrated && stage === 'dtgca') ? record.observation : []);
    context.fillStyle = ink;
    context.fillRect(0, 0, width, height);
    const groundMask = groundMasks?.get(record.first);
    if (ground && groundMask?.complete && groundMask.naturalWidth) {
      const [left, top] = project([ground.forward, ground.side]);
      const [right, bottom] = project([0, -ground.side]);
      context.save();
      if (showDepth) context.globalAlpha = depthTopOpacity;
      context.drawImage(showDepth ? topDepthMask(record, groundMask) : groundMask,
        left, top, right - left, bottom - top);
      context.restore();
    }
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
    for (const lane of ground?.lanes ?? []) line(lane.points.map(project), laneColor, 1.65);
    if (observed) {
      for (const [index, actor] of actors.entries()) {
        context.globalAlpha = focusOpacity(focused, index);
        for (const segment of actor.past) line(segment.map(project), actor.color + '7d', 1.15);
      }
      context.globalAlpha = 1;
    }
    if (observed || (integrated && stage === 'dtgca')) {
      context.save();
      for (const [source, target, kind] of record.observation) {
        const a = source === -1 ? ego : positions[source];
        const b = positions[target];
        let layerOpacity = 1;
        if (stage === 'dtgca' && showDepth) layerOpacity = kind === 'lead' ? .62 : .42;
        else if (focused === null && integrated && stage === 'dtgca' && kind !== 'lead') layerOpacity = .46;
        context.globalAlpha = layerOpacity * focusOpacity(focused, source, target);
        if (a && b) line([a, b], layerColors[kind], kind === 'lead' ? 2.6 : 1.2, kind === 'ego' ? [3, 4] : []);
      }
      context.restore();
    }
    if (future) {
      for (const [index, actor] of actors.entries()) {
        if (!positions[index] || !endpoints[index]) continue;
        const path = actor.forecast.filter(sample => sample.time <= horizon).map(sample => project(sample.xy));
        context.globalAlpha = focusOpacity(focused, index);
        const points = [positions[index], ...path];
        const weight = focused === index ? 3.6 : 2.4;
        line(points, '#101821ef', weight + 1.8);
        line(points, actor.color, weight);
      }
      for (const [source, target] of futureEdges) {
        context.globalAlpha = focusOpacity(focused, source, target);
        const selected = focused === source || focused === target;
        const points = [futurePositions[source], futurePositions[target]];
        const weight = selected ? 2.6 : 1.9;
        line(points, '#101821ef', weight + 2, [5, 4]);
        line(points, layerColors.forecast, weight, [5, 4]);
      }
    }
    for (const [index, actor] of actors.entries()) {
      context.globalAlpha = observationNeighbors.has(index) ? .73 : focusOpacity(focused, index);
      const distance = record.actors[index].forward;
      const depth = showDepth && Number.isFinite(distance);
      if (positions[index]) {
        if (depth) {
          context.globalAlpha = focused === null || focused === index ? 1 : .64;
          context.beginPath();
          context.arc(...positions[index], 8.7, 0, Math.PI * 2);
          context.fillStyle = depthColor(distance);
          context.fill();
          context.strokeStyle = '#eef4f9';
          context.lineWidth = 1.25;
          context.stroke();
        }
        dot(positions[index], actor.color);
        if (showRoiContacts && !depth) {
          context.beginPath();
          context.arc(...positions[index], 6.8, 0, Math.PI * 2);
          context.strokeStyle = layerColors.roi;
          context.lineWidth = 1.75;
          context.stroke();
        }
        if (focused === index) {
          context.beginPath();
          context.arc(...positions[index], depth ? 11.6 : 9, 0, Math.PI * 2);
          context.strokeStyle = '#f4f8fb';
          context.lineWidth = 1.6;
          context.stroke();
        }
      }
      if (futurePositions[index]) {
        context.globalAlpha = forecastNeighbors.has(index) ? .92 : focusOpacity(focused, index);
        dot(futurePositions[index], actor.color, true);
      }
    }
    context.globalAlpha = 1;
    if (integrated && future && horizon === 5) {
      const labels = [];
      const scale = Math.max(1, width / (canvas.clientWidth || width));
      for (const [index, sample] of endpoints.entries()) {
        const move = record.actors[index].move;
        if (move && sample && (focused === null || focused === index)) {
          badge(context, labels, move, project(sample.xy), actors[index].color, scale);
        }
      }
      context.font = '600 16px system-ui, sans-serif';
      context.textBaseline = 'alphabetic';
    }
    dot(ego, '#f4f8fb');
    context.fillStyle = '#f4f8fb';
    context.fillText('Ego', ego[0] + 9, ego[1] + 5);
    return { positions, futurePositions };
  };
}

function badge(context, labels, text, [x, y], color, scale, side = 1, depth = null) {
  const { width, height } = context.canvas;
  context.font = (depth ? '700 ' + 12 * scale : '600 ' + 10 * scale) + 'px system-ui, sans-serif';
  context.textBaseline = 'middle';
  const padding = 4 * scale;
  const swatchWidth = depth?.previous ? 10 * scale : 0;
  const w = context.measureText(text).width + 2 * padding + swatchWidth;
  const h = (depth ? 16 : 13) * scale;
  const offsets = [[side, -h - padding], [-side, -h - padding], [side, padding], [-side, padding]];
  if (depth) offsets.push([side, -2 * h - padding], [-side, -2 * h - padding]);
  for (const [direction, vertical] of offsets) {
    const left = Math.max(0, Math.min(width - w, x + (direction > 0 ? padding : -w - padding)));
    const top = Math.max(0, Math.min(height - h, y + vertical));
    if (labels.some(box => left < box.left + box.w + scale && left + w + scale > box.left &&
        top < box.top + box.h + scale && top + h + scale > box.top)) continue;
    labels.push({ left, top, w, h });
    if (depth) {
      // Anchor the badge to the roof edge when nearby vehicles force it to move.
      const tip = [Math.max(left, Math.min(x, left + w)), Math.max(top, Math.min(y, top + h))];
      context.beginPath();
      context.moveTo(x, y);
      context.lineTo(...tip);
      context.strokeStyle = '#f3f7fb';
      context.lineWidth = 1.2 * scale;
      context.stroke();
      context.fillStyle = '#101821';
      context.fillRect(left - scale, top - scale, w + 2 * scale, h + 2 * scale);
    }
    context.fillStyle = depth?.current ?? '#112333ef';
    context.fillRect(left, top, w, h);
    if (depth?.previous) {
      context.fillStyle = '#f4f8fb';
      context.fillRect(left + 2 * scale, top + 3 * scale, 9 * scale, h - 6 * scale);
      context.fillStyle = depth.previous;
      context.fillRect(left + 3 * scale, top + 4 * scale, 7 * scale, h - 8 * scale);
    }
    context.fillStyle = color;
    context.fillText(text, left + padding + swatchWidth, top + h / 2);
    return;
  }
}

export function drawVerifiedLayers(canvas, context, record, layer, horizon, roi, evidence = [], focused = null,
  showDepth = layer === 'distance') {
  const { width, height } = canvas;
  const scale = Math.max(1, width / (canvas.clientWidth || width));
  const project = ([x, y]) => [x * width, y * height];
  const ego = project(record.ego);
  const actorPoints = record.actors.map(actor => project(actor.point));
  const hasEdges = layer === 'observed' || layer === 'dtgca';
  const showRoiContacts = layer === 'roi' || layer === 'topview';
  const hasDistances = showDepth || layer === 'distance' || layer === 'dtgca';
  const ink = '#132432';
  const depthActors = showDepth ? record.actors.flatMap((actor, index) => {
    if (!Number.isFinite(actor.forward) || !actor.box) return [];
    const [left, top, right, bottom] = actor.box;
    return [{ index, left: left * width, top: top * height, w: (right - left) * width, h: (bottom - top) * height }];
  }) : [];
  const depthBoxes = new Map(depthActors.map(box => [box.index, box]));
  const labels = [...depthActors];
  function line(points, color, weight = 1.6, dash = []) {
    if (points.length < 2) return;
    context.beginPath();
    context.moveTo(...points[0]);
    for (const point of points.slice(1)) context.lineTo(...point);
    context.lineWidth = weight * scale;
    context.strokeStyle = color;
    context.setLineDash(dash.map(length => length * scale));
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
  const depthLayer = showDepth ? roadDepthMask(record, roi) : null;
  if (depthLayer) {
    context.save();
    context.globalAlpha = depthRoadOpacity;
    context.drawImage(depthLayer, 0, 0, width, height);
    context.restore();
  } else if (roi?.complete && roi.naturalWidth) {
    context.drawImage(roi, 0, 0, width, height);
  }
  for (const lane of record.topview.ground?.lanes ?? []) {
    const points = lane.camera.map(project);
    line(points, '#132432d9', 3.2);
    line(points, laneColor, 1.45);
  }
  for (const { index, left, top, w, h } of depthActors) {
    const tint = depthColor(record.actors[index].forward);
    const emphasis = focused === null || focused === index ? 1 : .64;
    const weight = Math.min(2.4 * scale, Math.min(w, h) * .30);
    context.save();
    context.fillStyle = tint;
    context.globalAlpha = emphasis * .30;
    context.fillRect(left, top, w, h);
    context.globalAlpha = emphasis;
    context.strokeStyle = '#f2f6fa';
    context.lineWidth = weight + 1.4 * scale;
    context.strokeRect(left, top, w, h);
    context.strokeStyle = tint;
    context.lineWidth = weight;
    context.strokeRect(left, top, w, h);
    context.restore();
  }
  if (hasEdges) {
    for (const [source, target, kind] of record.observation) {
      const endpoints = [source === -1 ? ego : actorPoints[source], actorPoints[target]];
      const lead = kind === 'lead';
      const layerOpacity = showDepth && layer === 'dtgca' ? (lead ? .62 : .42) : 1;
      context.globalAlpha = layerOpacity * focusOpacity(focused, source, target);
      const dash = kind === 'ego' ? [3, 4] : [];
      line(endpoints, '#132432ba', lead ? 4 : 2.4, dash);
      line(endpoints, layerColors[kind], lead ? 2.4 : 1.25, dash);
    }
  }
  const futureEndpoints = [];
  const futureEdges = [];
  if (layer === 'dtgca' || layer === 'trajectory') {
    for (const [index, actor] of record.actors.entries()) {
      const color = record.topview.actors[index].color;
      context.globalAlpha = focusOpacity(focused, index);
      const weight = index === focused ? 3.1 : 1.9;
      let segment = [];
      const paintPath = () => {
        line(segment, '#101821ef', weight + 1.6);
        line(segment, color, weight);
        segment = [];
      };
      for (const point of actor.path) {
        if (!point) paintPath();
        else if (point.time <= horizon) segment.push(project(point.point));
      }
      paintPath();
      futureEndpoints.push(actor.path.find(point => point?.time === horizon));
    }
    for (const [source, target, time] of layer === 'dtgca' ? record.prediction : []) {
      if (time !== horizon) continue;
      const a = futureEndpoints[source];
      const b = futureEndpoints[target];
      context.globalAlpha = focusOpacity(focused, source, target);
      if (a && b) {
        futureEdges.push([source, target]);
        const points = [project(a.point), project(b.point)];
        const weight = focused === source || focused === target ? 2.4 : 1.55;
        line(points, '#101821ef', weight + 1.8, [5, 4]);
        line(points, '#d6b6ffef', weight, [5, 4]);
      }
    }
  }
  const forecastNeighbors = focusedNeighbors(focused, futureEdges);
  const observationNeighbors = focusedNeighbors(focused, hasEdges ? record.observation : []);
  for (const [index, actor] of record.actors.entries()) {
    const point = actorPoints[index];
    const actorColor = record.topview.actors[index].color;
    context.globalAlpha = observationNeighbors.has(index) ? .73 : focusOpacity(focused, index);
    if (showRoiContacts && !showDepth) marker(point, layerColors.roi, 5.8, true);
    marker(point, actorColor);
    if (futureEndpoints[index]) {
      const endpoint = project(futureEndpoints[index].point);
      context.globalAlpha = forecastNeighbors.has(index) ? .92 : focusOpacity(focused, index);
      marker(endpoint, actorColor, 4, true);
      if (actor.move && horizon === 5) annotate(actor.move, endpoint, actorColor);
    }
  }
  context.globalAlpha = 1;
  const box = record.actors[focused]?.box;
  if (box) {
    const inset = depthBoxes.has(focused) ? 3 * scale : 0;
    const [left, top] = project(box.slice(0, 2)).map(value => value - inset);
    const [right, bottom] = project(box.slice(2)).map(value => value + inset);
    const color = depthBoxes.has(focused) ? '#f2f6fa' : record.topview.actors[focused].color;
    const size = Math.min(10 * scale, (right - left) * .45, (bottom - top) * .45);
    for (const [x, y, dx, dy] of [[left, top, 1, 1], [right, top, -1, 1], [left, bottom, 1, -1], [right, bottom, -1, -1]]) {
      const corner = [[x + dx * size, y], [x, y], [x, y + dy * size]];
      line(corner, ink, 4.2);
      line(corner, color, 2.3);
    }
  }
  if (hasEdges) {
    marker(ego, '#e1f4ff', 4);
    annotate('Ego', ego, '#e1f4ff');
  }
  if (hasDistances) {
    const byDistance = record.actors.flatMap((actor, index) => Number.isFinite(actor.forward) ? [{ actor, index }] : [])
      .sort((a, b) => (b.index === focused) - (a.index === focused) || a.actor.forward - b.actor.forward);
    for (const { actor: { forward, depthDelta }, index } of byDistance) {
      const box = depthBoxes.get(index);
      context.globalAlpha = focused === null || focused === index ? 1 : box ? .78 : .22;
      const change = box && Number.isFinite(depthDelta) && Math.abs(depthDelta) >= .05;
      const text = forward.toFixed(1) + (change ? ' ' + (depthDelta < 0 ? '↓' : '↑') + Math.abs(depthDelta).toFixed(1) : '');
      const point = box ? [box.left + box.w * .5, box.top] : actorPoints[index];
      const depth = box ? { current: depthColor(forward), previous: change ? depthColor(forward - depthDelta) : null } : null;
      badge(context, labels, text, point, depth ? depthTextColor(forward) : '#eef6fa', scale, -1, depth);
    }
  }
  context.restore();
}
