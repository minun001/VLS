import { depthColor, maxDepth } from './research-depth.mjs?v=1';

const colors = {
  ego: '#8ed4ff', observed: '#61d4c6', forecast: '#c6a5ee', advisory: '#f6cb77',
  ink: '#f3f5f7', muted: '#b9c6d2',
};
const W = 1280;
const H = 540;
const egoLaneBoundary = 1.72;
const roadBoundary = 5.35;
const roadFar = 123;
const roiColor = '#8df4c6';
const replayActorColors = ['#e6abfc', '#ffc985', '#75e2c7'];

export const egoObservationLegend = [
  ['Ego–동일 차로 선행차', colors.ego, 'solid'],
  ['그 외 Ego 관측 관계', '#aab9c8', 'dashed'],
  ['주변 차량쌍 관측 관계', colors.observed, 'dashed'],
];

export const integratedLegend = [
  ['도로 ROI', roiColor, 'solid'],
  ...egoObservationLegend,
  ['차량별 미래 궤적', '#d6afed', 'solid'],
  ['미래 차량쌍 관계', colors.forecast, 'dashed'],
];

export const comparisonStages = [
  { id: 'original', label: 'Original', description: '설명용 전방 영상' },
  { id: 'prediction', label: 'Prediction', description: '차량 추적, 교통 관계와 미래 예측' },
  { id: 'intelligence', label: 'Full VLS', description: '교통 예측에 더해진 자차 대응과 조건' },
];

export const layerOptions = [
  comparisonStages[0],
  { id: 'perception', label: 'Vehicle & Road', description: '차량 추적, 도로 영역과 차로' },
  { id: 'spatial', label: 'Traffic Graph', description: '같은 시점의 차량 위치 및 관측 관계' },
  ...comparisonStages.slice(1),
];

export const graphModes = [
  { id: 'all', label: '전체 유효 관계' },
  { id: 'ego', label: '자차 중심' },
  { id: 'observation', label: '관측 관계' },
  { id: 'prediction', label: '미래 관계' },
  { id: 'evidence', label: '대응 근거' },
];

export const actionLabels = {
  ABSTAIN: '판단 보류',
  KEEP_LANE: '조건부 차로 유지',
  CONSIDER_LEFT_LANE_CHANGE: '좌측 차로 변경 고려',
  CONSIDER_RIGHT_LANE_CHANGE: '우측 차로 변경 고려',
  CONSIDER_ACCELERATION: '가속 고려',
  CONSIDER_DECELERATION: '감속 고려',
};

export function illustrationScenes(source) {
  if (source?.version !== 1 || source.source !== 'SELF_PRODUCED_ILLUSTRATION') throw new Error('지원되지 않는 시각화 자료');
  const { alternatives, ...primary } = source;
  const scenes = [primary, ...(alternatives ?? [])];
  if (scenes.some(scene => !/^[a-z0-9-]+$/.test(scene.id) || !scene.actors?.length ||
    !scene.events?.length || scene.events[0].t !== 0 || !(scene.fps > 0 && scene.duration > 0))) {
    throw new Error('설명용 장면의 필수 자료가 없습니다.');
  }
  return scenes;
}

export function scenarioManeuver(actor) {
  const lane = x => x <= -egoLaneBoundary ? -1 : x >= egoLaneBoundary ? 1 : 0;
  const change = lane(actor.path.at(-1).x) - lane(actor.x);
  return change < 0 ? 'LLC' : change > 0 ? 'RLC' : 'LK';
}

export function egoObservationSummary(record) {
  return record.leadVehicle
    ? '동일 차로 선행차까지 종방향 ' + record.leadVehicle.z.toFixed(1) + ' model-m'
    : '동일 차로 선행차 관측 없음';
}

export function insideForwardRoi({ x, z }) {
  return Number.isFinite(x) && Math.abs(x) <= roadBoundary && Number.isFinite(z) && z > 0 && z <= roadFar;
}

function position(actor, time) {
  const points = actor.history;
  const next = points.findIndex(point => point.t >= time);
  if (next === 0) return points[0];
  const end = next < 0 ? points.at(-1) : points[next];
  const start = next < 0 ? points.at(-2) : points[next - 1];
  const weight = (time - start.t) / (end.t - start.t);
  return { x: start.x + (end.x - start.x) * weight, z: start.z + (end.z - start.z) * weight };
}

export function frameAt(scene, index, { trackHistory = false } = {}) {
  const time = index / scene.fps;
  const event = scene.events.findLast(item => item.t <= time) ?? scene.events[0];
  const relations = scene.relations ?? { ego: scene.actors.map(actor => actor.id), vehiclePairs: [] };
  const actors = scene.actors.map((actor, index) => ({
    id: actor.id, name: actor.name, color: replayActorColors[index % replayActorColors.length], ...position(actor, time),
    path: Array.from({ length: 51 }, (_, sample) => position(actor, time + sample / 10)),
    ...(trackHistory && { history: samplePoints(Math.max(0, time - 1.2), time, 10)
      .map(at => position(actor, at)) }),
  }));
  // The illustration measures lateral offset from the Ego lane centerline.
  const leadVehicle = actors
    .filter(actor => relations.ego.includes(actor.id) && insideForwardRoi(actor) && Math.abs(actor.x) < egoLaneBoundary)
    .sort((a, b) => a.z - b.z)[0] ?? null;
  const pair = (relations.vehiclePairs[0] ?? scene.actors.slice(0, 2).map(actor => actor.id))
    .map(id => scene.actors.find(actor => actor.id === id));
  function distance(offset) {
    const [a, b] = pair.map(actor => position(actor, time + offset));
    return { offset, value: Math.hypot(a.x - b.x, a.z - b.z) };
  }
  const interaction = {
    pair: pair.map(actor => actor.id),
    observation: [-2, -1.5, -1, -.5, 0].filter(offset => time + offset >= 0).map(distance),
    forecast: [0, 1, 2, 3, 4, 5].map(distance),
  };
  return { time, index, event, actors, leadVehicle, relations, interaction, curve: scene.curve ?? 145, environment: scene.environment ?? 'twilight' };
}

function label(ctx, text, x, y, color, size = 14) {
  ctx.fillStyle = color;
  ctx.font = '600 ' + size + 'px "Segoe UI", sans-serif';
  ctx.fillText(text, x, y);
}

function line(ctx, points, color, width = 1, dash = []) {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.setLineDash([]);
}

function tracePolygon(ctx, points) {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
}

function polygon(ctx, points, fill) {
  tracePolygon(ctx, points);
  ctx.fillStyle = fill;
  ctx.fill();
}

function circle(ctx, point, radius, fill, border) {
  ctx.beginPath();
  ctx.arc(...point, radius, 0, Math.PI * 2);
  ctx.fillStyle = fill;
  ctx.fill();
  if (border) {
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
}

function projection(record, x, z) {
  const scale = 110 / (z + 11);
  const turn = Math.pow(Math.min(120, z) / 120, 1.5) * record.curve;
  return [W * .51 + x * 17 * scale + turn, H * .32 + scale * 41];
}

function samplePoints(near, far, count = 54) {
  return Array.from({ length: count }, (_, index) => near + (far - near) * index / (count - 1));
}

function roadEdge(record, x, near = 0, far = roadFar) {
  return samplePoints(near, far).map(z => projection(record, x, z));
}

function skyAndTerrain(ctx, environment) {
  const sky = ctx.createLinearGradient(0, 0, 0, H * .53);
  const skies = {
    day: ['#617883', '#adbbc0', '#e1d8c8'],
    overcast: ['#384453', '#73818b', '#a7a59d'],
    tunnel: ['#141920', '#3c4551', '#777b76'],
    twilight: ['#172737', '#536775', '#af9a88'],
  };
  const [high, middle, low] = skies[environment] ?? skies.twilight;
  sky.addColorStop(0, high);
  sky.addColorStop(.68, middle);
  sky.addColorStop(1, low);
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, H);
  polygon(ctx, [[0, 212], [110, 185], [218, 194], [318, 170], [426, 198], [610, 187], [754, 163],
    [853, 174], [982, 191], [1080, 172], [W, 197], [W, H], [0, H]], '#293743');
  polygon(ctx, [[0, 224], [175, 209], [344, 208], [522, 203], [752, 190], [969, 207], [W, 200], [W, H], [0, H]], '#1f2930');
  if (environment === 'tunnel') {
    ctx.fillStyle = '#111820';
    ctx.fillRect(0, 0, W, 111);
    polygon(ctx, [[0, 105], [165, 114], [462, 212], [0, 266]], '#1b252b');
    polygon(ctx, [[W, 104], [1130, 116], [855, 216], [W, 268]], '#1b252b');
    line(ctx, [[0, 113], [756, 188], [W, 110]], '#616764', 1.4);
  }
}

function chevron(ctx, point, next, width, color, stroke) {
  const [x, y] = point;
  const length = Math.hypot(next[0] - x, next[1] - y);
  if (length < .1) return;
  const ux = (next[0] - x) / length;
  const uy = (next[1] - y) / length;
  const back = width * .25;
  line(ctx, [
    [x - ux * back - uy * width, y - uy * back + ux * width],
    [x + ux * back, y + uy * back],
    [x - ux * back + uy * width, y - uy * back - ux * width],
  ], color, stroke);
}

function lateralDirection(action) {
  if (action === 'CONSIDER_LEFT_LANE_CHANGE') return -1;
  if (action === 'CONSIDER_RIGHT_LANE_CHANGE') return 1;
  return 0;
}

function paintAdvisory(ctx, record) {
  if (record.event.lateral === 'ABSTAIN') {
    line(ctx, roadEdge(record, 0, 4, 36), '#b5c3cf50', 2);
    return;
  }
  const direction = lateralDirection(record.event.lateral);
  function offset(z) {
    const transition = Math.max(0, Math.min(1, (z - 5) / 27));
    return direction * 3.52 * transition ** 2 * (3 - 2 * transition);
  }
  const depth = samplePoints(0, direction ? 52 : 42);
  const extent = direction ? 52 : 42;
  const width = z => .82 * Math.pow(1 - z / extent, .59);
  const left = depth.map(z => projection(record, offset(z) - width(z), z));
  const right = depth.map(z => projection(record, offset(z) + width(z), z));
  const tint = ctx.createLinearGradient(0, 230, 0, H);
  tint.addColorStop(0, '#f1cb7900');
  tint.addColorStop(.56, '#f1cb7955');
  tint.addColorStop(1, '#f1cb797d');
  polygon(ctx, [...left, ...right.toReversed()], tint);
  line(ctx, left, '#f1cb796c', .8);
  line(ctx, right, '#f1cb796c', .8);
  for (const z of [3.5, 7.5, 12, 17.5, 24, 32]) {
    chevron(ctx, projection(record, offset(z), z), projection(record, offset(z + .8), z + .8),
      165 / (z + 4), '#ffe3a5ed', Math.max(1.2, 3.1 - z * .067));
  }
}

function egoRouteGeometry({ action, progress, example }) {
  const direction = lateralDirection(action);
  if (!direction && action !== 'KEEP_LANE') return null;
  const near = 2.7;
  const far = 33;
  const lateral = direction * (egoLaneBoundary + roadBoundary) / 2;
  const laneLeft = direction < 0 ? -roadBoundary : direction > 0 ? egoLaneBoundary : -egoLaneBoundary;
  const laneRight = direction < 0 ? -egoLaneBoundary : direction > 0 ? roadBoundary : egoLaneBoundary;
  const point = z => {
    const phase = Math.max(0, Math.min(1, (z - 4) / 23));
    return { x: lateral * phase ** 2 * (3 - 2 * phase), z };
  };
  return { direction, near, far, laneLeft, laneRight, point, arrived: example && progress === 1 };
}

function paintEgoRoute(ctx, record, route) {
  const geometry = egoRouteGeometry(route);
  if (!geometry) return;
  const { example, progress } = route;
  const { direction, near, far, laneLeft, laneRight, arrived } = geometry;
  const laneEdges = [
    roadEdge(record, laneLeft + .1, 27, 47),
    roadEdge(record, laneRight - .1, 27, 47),
  ];
  polygon(ctx, [...laneEdges[0], ...laneEdges[1].toReversed()], arrived ? '#58ccf068' : '#58ccf042');
  for (const edge of laneEdges) line(ctx, edge, '#8fe8ffb3', 2.2);
  line(ctx, [laneEdges[0].at(-1), laneEdges[1].at(-1)], '#8fe8ffb3', 2.2);

  const point = z => {
    const { x, z: distance } = geometry.point(z);
    return projection(record, x, distance);
  };
  const path = samplePoints(near, far).map(point);
  const position = point(near + (far - near) * progress);
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  line(ctx, path, '#132330', 13);
  line(ctx, path, '#87dcf480', 4);
  if (progress > 0) {
    const completed = progress === 1 ? path : [...path.slice(0, Math.floor(progress * (path.length - 1)) + 1), position];
    line(ctx, completed, '#87dcf4', 5.8);
  }
  for (const [z, size] of [[11, 13], [21, 11]]) {
    const marker = point(z);
    const forward = point(z + .6);
    chevron(ctx, marker, forward, size, '#132330', 9);
    chevron(ctx, marker, forward, size, '#e0f9ff', 4.8);
  }
  const tip = path.at(-1);
  const approach = direction ? point(15) : path.at(-3);
  ctx.save();
  ctx.translate(...tip);
  ctx.rotate(Math.atan2(tip[1] - approach[1], tip[0] - approach[0]));
  tracePolygon(ctx, [[0, 0], [-29, -16], [-29, 16]]);
  ctx.fillStyle = '#e0f9ff';
  ctx.strokeStyle = '#132330';
  ctx.lineWidth = 2.8;
  ctx.fill();
  ctx.stroke();
  ctx.restore();
  circle(ctx, path[0], 9, '#132330', '#b1eeff');
  ctx.restore();
  return example ? { position, arrived } : undefined;
}

function paintEgoRouteMarker(ctx, { position, arrived }) {
  circle(ctx, position, arrived ? 19 : 13, '#132330', '#b1eeff');
  circle(ctx, position, arrived ? 8 : 5.5, '#e0f9ff');
}

function futureTraffic(ctx, record, actor, focused, showHorizon, sourceOnly) {
  const points = actor.path;
  const thickness = i => (focused ? .51 : .33) * Math.pow(1 - i / (points.length - 1), .72);
  const left = points.map((point, i) => projection(record, point.x - thickness(i), point.z));
  const right = points.map((point, i) => projection(record, point.x + thickness(i), point.z));
  const origin = projection(record, actor.x, actor.z);
  const end = projection(record, points.at(-1).x, points.at(-1).z);
  if (Math.hypot(end[0] - origin[0], end[1] - origin[1]) < 2) return;
  const fade = ctx.createLinearGradient(...origin, ...end);
  fade.addColorStop(0, focused ? '#c6a5eebf' : '#c6a5ee8a');
  fade.addColorStop(1, '#c6a5ee20');
  polygon(ctx, [...left, ...right.toReversed()], fade);
  line(ctx, points.map(p => projection(record, p.x, p.z)), focused ? '#e2cdffdc' : '#be9ae6aa', focused ? 1.55 : .9);
  for (const horizon of [1, 3, 5]) {
    if (!showHorizon || sourceOnly && !focused) continue;
    const point = points[horizon * 10];
    const [x, y] = projection(record, point.x, point.z);
    circle(ctx, [x, y], 2.3, colors.forecast);
    if (focused || horizon === 5) label(ctx, '+' + horizon + 's', x + 6, y - 1, '#ebd8ff', 11);
  }
}

const depthBands = [...Array.from({ length: 21 }, (_, i) => i * maxDepth / 20), roadFar];
const depthTicks = [25, 50, 75, 100];

function paintDepthBands(ctx, strip, alpha, limit = roadFar) {
  for (let index = depthBands.length - 2; index >= 0; index--) {
    const near = depthBands[index];
    if (near >= limit) continue;
    const far = Math.min(limit, depthBands[index + 1]);
    polygon(ctx, strip(near, far), depthColor((near + far) / 2) + alpha);
  }
}

function roadStrip(record, near, far) {
  return [...roadEdge(record, -roadBoundary, near, far),
    ...roadEdge(record, roadBoundary, near, far).reverse()];
}

function vehicleShape(record, actor) {
  const [x, y] = projection(record, actor.x, actor.z);
  const w = 1540 / (actor.z + 9);
  return { x, y, w, h: w * .54 };
}

function paintVehicle(ctx, record, actor, tracking, focused, representation, showActorLabels, inspected) {
  const { x, y, w, h } = vehicleShape(record, actor);
  ctx.fillStyle = '#080b12';
  ctx.beginPath();
  ctx.ellipse(x, y + 3, w * .65, h * .25, 0, 0, Math.PI * 2);
  ctx.fill();
  const shell = ctx.createLinearGradient(0, y - h, 0, y);
  const body = actor.id === 'B' ? '#576470' : actor.id === 'C' ? '#a69f94' : '#687c8b';
  shell.addColorStop(0, body);
  shell.addColorStop(1, '#24323e');
  const bodyShape = [[x - w * .53, y], [x - w * .54, y - h * .66], [x - w * .36, y - h],
    [x + w * .36, y - h], [x + w * .55, y - h * .64], [x + w * .55, y]];
  polygon(ctx, bodyShape, shell);
  polygon(ctx, [[x - w * .32, y - h * .9], [x + w * .34, y - h * .9], [x + w * .41, y - h * .61],
    [x - w * .39, y - h * .61]], '#25313b');
  ctx.fillStyle = '#db8179';
  ctx.fillRect(x - w * .50, y - h * .47, w * .20, 2.4);
  ctx.fillRect(x + w * .28, y - h * .47, w * .20, 2.4);
  if (representation === 'segmentation') polygon(ctx, bodyShape, '#d094ffa9');
  if (representation === 'depth') polygon(ctx, bodyShape, depthColor(actor.z) + 'ef');
  if (!tracking) return;
  const color = inspected ? actor.color : focused ? colors.advisory : colors.ego;
  ctx.strokeStyle = color;
  ctx.lineWidth = inspected ? 3.6 : focused ? 2 : 1;
  ctx.strokeRect(x - w * .64, y - h - 6, w * 1.28, h + 10);
  if (showActorLabels) label(ctx, actor.id, x + 4, y - h - 11, color, focused ? 17 : 14);
}

function egoEdgePoints(ego, target, lead, scale) {
  if (!lead) return [ego, target];
  const dx = target[0] - ego[0];
  const dy = target[1] - ego[1];
  const lx = lead[0] - ego[0];
  const ly = lead[1] - ego[1];
  const side = lx * dy - ly * dx;
  const along = lx * dx + ly * dy;
  if (along <= 0 || Math.abs(side) > along * .09) return [ego, target];
  // Fan out nearly collinear Ego edges without shifting either vehicle anchor.
  const length = Math.hypot(dx, dy);
  const bend = (side < 0 ? -1 : 1) * Math.max(14 * scale, length * .07);
  return samplePoints(0, 1, 9).map(t => {
    const offset = Math.sin(t * Math.PI) * bend / length;
    return [ego[0] + dx * t - dy * offset, ego[1] + dy * t + dx * offset];
  });
}

function trafficEdges(ctx, record, point, ego, options) {
  const {
    future, focus, graphMode, horizon, widthScale = 1, distinguishLead = false,
    actors = record.actors, limitToRoi = false, integrated = false, selected = null,
  } = options;
  const actorById = new Map(actors.map(actor => [actor.id, actor]));
  const observation = graphMode === 'all' || graphMode === 'observation';
  const evidence = graphMode === 'evidence';
  const lead = distinguishLead && observation ? actorById.get(record.leadVehicle?.id) : null;
  const leadPoint = lead ? point(lead) : null;
  const paths = (includeFuture, ids) => ids.flatMap(id => {
    const actor = actorById.get(id);
    const position = includeFuture ? actor?.path[Math.round(horizon * 10)] : actor;
    return position && (!limitToRoi || insideForwardRoi(position)) ? [point(position)] : [];
  });
  const edge = (endpoints, color, width, dash, ids) => {
    const pattern = dash.map(length => length * widthScale);
    const active = selected !== null && ids.includes(selected);
    const weight = (width + (active ? .85 : 0)) * widthScale;
    ctx.save();
    if (selected !== null && !active) ctx.globalAlpha = .22;
    if (integrated) line(ctx, endpoints, '#101820dc', weight + 1.6 * widthScale, pattern);
    line(ctx, endpoints, color, weight, pattern);
    ctx.restore();
  };
  if (observation || graphMode === 'ego' || evidence) {
    for (const id of record.relations.ego) {
      if (id === lead?.id || (evidence && id !== focus)) continue;
      const target = paths(false, [id]);
      if (target.length !== 1) continue;
      const color = evidence ? colors.advisory : integrated ? '#aab9c8' : distinguishLead ? '#aab9c899' : '#8ed4ff8a';
      const endpoints = integrated ? egoEdgePoints(ego, target[0], leadPoint, widthScale) : [ego, target[0]];
      edge(endpoints, color, evidence ? 2.2 : integrated ? 1.45 : 1.15, distinguishLead ? [4, 4] : [], [id]);
    }
  }
  if (observation || evidence) {
    for (const pair of record.relations.vehiclePairs) {
      if (evidence && !pair.includes(focus)) continue;
      const endpoints = paths(false, pair);
      if (endpoints.length === 2) edge(endpoints, evidence ? '#f6cb77b9' : integrated ? colors.observed : '#61d4c6b0',
        evidence || integrated ? 1.6 : 1.1, [4, 3], pair);
    }
  }
  if (future && (graphMode === 'all' || graphMode === 'prediction' || evidence)) {
    for (const pair of record.relations.vehiclePairs) {
      if (evidence && !pair.includes(focus)) continue;
      const endpoints = paths(true, pair);
      if (endpoints.length === 2) edge(endpoints, evidence ? '#f6cb77b9' : integrated ? colors.forecast : '#8ed4ffcf',
        evidence || integrated ? 1.7 : 1.35, integrated ? [3.5, 4.5] : [6, 4], pair);
    }
  }
  if (leadPoint) edge([ego, leadPoint], colors.ego, 2.4, [], [lead.id]);
}

function paintForecastPaths(ctx, actors, point, sample, scale, integrated = false, selected = null) {
  for (const actor of actors) {
    ctx.save();
    if (selected !== null && selected !== actor.id) ctx.globalAlpha = .22;
    let segment = [];
    const paint = () => {
      const width = selected === actor.id ? 3.8 : integrated ? 2.2 : 1.45;
      if (integrated) line(ctx, segment, '#101820dc', (width + 2.3) * scale);
      line(ctx, segment, integrated ? actor.color : actor.color + 'bd', width * scale);
      segment = [];
    };
    for (const position of actor.path.slice(0, sample + 1)) {
      if (insideForwardRoi(position)) segment.push(point(position));
      else paint();
    }
    paint();
    ctx.restore();
  }
}

function paintCombinedGraph(ctx, record, point, ego, {
  horizon, scale, showForecast, egoLabel, graphMode = 'all', selected = null, showDepth = false,
}) {
  const actors = record.actors.filter(insideForwardRoi);
  const sample = Math.round(horizon * 10);
  if (showForecast) paintForecastPaths(ctx, actors, point, sample, scale, true, selected);
  trafficEdges(ctx, record, point, ego, {
    graphMode, future: showForecast, horizon, widthScale: scale, distinguishLead: true,
    actors, limitToRoi: true, integrated: true, selected, focus: record.event.target,
  });
  const connected = new Set(record.relations.vehiclePairs.filter(pair => pair.includes(selected)).flat());
  for (const actor of actors) {
    const position = actor.path[sample];
    ctx.save();
    const focused = selected === actor.id;
    if (selected !== null && !focused) ctx.globalAlpha = connected.has(actor.id) ? .75 : .24;
    if (showForecast && insideForwardRoi(position)) {
      circle(ctx, point(position), (focused ? 7.2 : 5.9) * scale, '#101820', actor.color);
    }
    const current = point(actor);
    if (showDepth) circle(ctx, current, 5.8 * scale, depthColor(actor.z), '#e9eef5');
    if (focused) circle(ctx, current, 9 * scale, 'transparent', '#f4f8fb');
    circle(ctx, current, 3.2 * scale, actor.color, '#101820');
    ctx.restore();
  }
  circle(ctx, ego, 4.7 * scale, '#f5f8fa', colors.ego);
  ctx.font = '600 ' + 13 * scale + 'px "Segoe UI", sans-serif';
  const width = ctx.measureText(egoLabel).width + 12 * scale;
  ctx.fillStyle = '#101820e6';
  ctx.fillRect(ego[0] + 8 * scale, ego[1] - 10 * scale, width, 20 * scale);
  label(ctx, egoLabel, ego[0] + 14 * scale, ego[1] + 4.5 * scale, colors.ink, 13 * scale);
}

function paintSpatialLayer(ctx, record, layer, roi) {
  if (layer === 'segmentation') {
    ctx.fillStyle = '#88bdeb48';
    ctx.fillRect(0, 0, W, H * .32);
    ctx.fillStyle = '#b582584d';
    ctx.fillRect(0, H * .32, W, H * .68);
    polygon(ctx, roi, '#34b9a9d0');
  }
  if (layer === 'roi') {
    ctx.fillStyle = '#0b141a8c';
    ctx.beginPath();
    ctx.rect(0, 0, W, H);
    ctx.moveTo(...roi[0]);
    for (const point of roi.slice(1)) ctx.lineTo(...point);
    ctx.closePath();
    ctx.fill('evenodd');
    polygon(ctx, roi, '#3cdaa06e');
    line(ctx, [...roi, roi[0]], '#94f5c6', 2.2);
  }
  if (layer === 'lanes') {
    const boundaries = [-roadBoundary, -egoLaneBoundary, egoLaneBoundary, roadBoundary];
    for (const [index, left] of boundaries.slice(0, -1).entries()) {
      const right = boundaries[index + 1];
      const near = roadEdge(record, left);
      const far = roadEdge(record, right);
      polygon(ctx, [...near, ...far.toReversed()], left === -egoLaneBoundary ? '#f1c55d6b' : '#f1c55d28');
      line(ctx, near, '#ffdf94ef', 1.8);
    }
    line(ctx, roadEdge(record, roadBoundary), '#ffdf94ef', 1.8);
  }
  if (layer === 'depth') {
    paintDepthBands(ctx, (near, far) => roadStrip(record, near, far), 'e6');
  }
}

export function drawRoad(canvas, record, {
  layer = 'intelligence', graphMode = 'all', horizon = 3, showHorizons = false,
  showActorLabels = true, cameraEvidenceOnly = false, egoRoute, paired = false, selected = null, forecastForSelection = true,
} = {}) {
  const ctx = canvas.getContext('2d');
  const integrated = layer === 'fusion';
  const selectedForecast = forecastForSelection && selected !== null;
  const pairedForecast = paired && (['forecast', 'prediction', 'fusion'].includes(layer) || selectedForecast);
  const sharedAnchors = integrated || pairedForecast || layer === 'spatial' && graphMode === 'observation';
  const tracking = !egoRoute && !sharedAnchors && !['original', 'segmentation', 'roi', 'lanes', 'depth'].includes(layer);
  const relations = !sharedAnchors && ['spatial', 'prediction', 'evidence', 'intelligence'].includes(layer) &&
    (!cameraEvidenceOnly || layer !== 'intelligence');
  const future = !cameraEvidenceOnly && ['forecast', 'prediction', 'evidence', 'intelligence'].includes(layer);
  const focus = ['forecast', 'evidence', 'intelligence'].includes(layer) ? record.event.target : null;
  let routeMarker;
  function drawRelations() {
    const actors = cameraEvidenceOnly ? record.actors.filter(insideForwardRoi) : record.actors;
    if (cameraEvidenceOnly && !actors.some(actor => actor.id === focus)) return;
    const ego = projection(record, 0, 2.65);
    const point = ({ x, z }) => projection(record, x, z);
    trafficEdges(ctx, record, point, ego, { future, focus, graphMode, horizon, actors });
    for (const actor of actors) {
      const highlighted = actor.id === focus || (cameraEvidenceOnly &&
        record.relations.vehiclePairs.some(pair => pair.includes(focus) && pair.includes(actor.id)));
      if (cameraEvidenceOnly && !highlighted) continue;
      circle(ctx, point(actor), cameraEvidenceOnly ? 4 : 2.7, highlighted ? colors.advisory : colors.ego);
    }
    if (!cameraEvidenceOnly || record.relations.ego.includes(focus)) {
      circle(ctx, ego, cameraEvidenceOnly ? 5 : 4, '#152635', cameraEvidenceOnly ? colors.advisory : colors.ego);
      label(ctx, cameraEvidenceOnly ? 'Ego 기준점' : 'Ego', ego[0] + 11, ego[1] + 4,
        cameraEvidenceOnly ? colors.ink : colors.ego, cameraEvidenceOnly ? 16 : 12);
    }
  }
  ctx.save();
  ctx.scale(canvas.width / W, canvas.height / H);
  skyAndTerrain(ctx, record.environment);
  const left = roadEdge(record, -roadBoundary);
  const right = roadEdge(record, roadBoundary);
  const roi = [...left, ...right.toReversed()];
  const asphalt = ctx.createLinearGradient(0, 180, 0, H);
  asphalt.addColorStop(0, '#465057');
  asphalt.addColorStop(1, '#192127');
  polygon(ctx, roi, asphalt);
  if (integrated) paintDepthBands(ctx, (near, far) => roadStrip(record, near, far), '8a');
  if (tracking) polygon(ctx, roi, '#75cada0c');
  line(ctx, left, tracking ? '#8ebac9bd' : '#d2d1c8b0', 1.5);
  line(ctx, right, tracking ? '#8ebac9bd' : '#d2d1c8b0', 1.5);
  for (const boundary of [-egoLaneBoundary, egoLaneBoundary]) {
    const offset = record.time * 4 % 7;
    for (let z = -offset; z < 106; z += 7) {
      if (z + 3 < 0) continue;
      line(ctx, [projection(record, boundary, Math.max(0, z)), projection(record, boundary, z + 3)],
        '#e1e1d9af', Math.max(1, 3.4 - z * .041));
    }
  }
  if (integrated) line(ctx, [...roi, roi[0]], roiColor, 1.8);
  paintSpatialLayer(ctx, record, layer, roi);
  ctx.save();
  tracePolygon(ctx, roi);
  ctx.clip();
  if (layer === 'tracking') {
    for (const actor of record.actors) {
      const history = actor.history?.map(({ x, z }) => projection(record, x, z)) ?? [];
      line(ctx, history, colors.observed, 2.7);
      for (const point of history) circle(ctx, point, 1.4, colors.observed);
    }
  }
  if (future) {
    for (const actor of record.actors) futureTraffic(ctx, record, actor, actor.id === focus, showHorizons, false);
  }
  if (relations && !cameraEvidenceOnly) drawRelations();
  if (layer === 'intelligence') {
    if (egoRoute) routeMarker = paintEgoRoute(ctx, record, egoRoute);
    else if (!cameraEvidenceOnly || record.event.lateral !== 'ABSTAIN') paintAdvisory(ctx, record);
  }
  ctx.restore();
  for (const actor of [...record.actors].sort((a, b) => b.z - a.z)) {
    const inspected = paired && actor.id === selected;
    paintVehicle(ctx, record, actor, tracking || inspected, actor.id === focus, layer, showActorLabels, inspected);
  }
  if (routeMarker) paintEgoRouteMarker(ctx, routeMarker);
  if (sharedAnchors) {
    const point = ({ x, z }) => projection(record, x, z);
    // The actual ground-plane origin projects below the viewport.
    const ego = projection(record, 0, 2.65);
    ctx.save();
    tracePolygon(ctx, roi);
    ctx.clip();
    paintCombinedGraph(ctx, record, point, ego, {
      horizon, scale: 1.22, showForecast: integrated || pairedForecast, egoLabel: 'Ego 기준점', selected,
      graphMode: selectedForecast || integrated ? 'all' : graphMode,
    });
    ctx.restore();
    if (integrated) {
      label(ctx, '+' + horizon + '초', W - 92, 38, colors.ink, 17);
      for (const z of depthTicks) {
        const [x, y] = point({ x: -roadBoundary, z });
        label(ctx, String(z), x - 30, y + 5, colors.ink, 13);
      }
    }
  }
  if (relations && cameraEvidenceOnly) {
    ctx.save();
    tracePolygon(ctx, roi);
    ctx.clip();
    drawRelations();
    ctx.restore();
  }
  if (!egoRoute) label(ctx, 'ILLUSTRATIVE SCENARIO', 32, 38, '#f2f5f7', 14);
  ctx.restore();
  if (paired) return record.actors.filter(insideForwardRoi).map(actor => {
    const { x, y, w, h } = vehicleShape(record, actor);
    return [Math.max(0, x - w * .64) / W, Math.max(0, y - h - 6) / H,
      Math.min(W, x + w * .64) / W, Math.min(H, y + 4) / H];
  });
}

export function drawPairedMap(canvas, record, { layer, graphMode, horizon, maxForward, selected, egoRoute, forecastForSelection = true }) {
  const ctx = canvas.getContext('2d');
  const { width, height } = canvas;
  const point = ({ x, z }) => [width * .5 + x * width * .38 / roadBoundary, height - 38 - z * (height - 90) / maxForward];
  const strip = (near, far, left = -roadBoundary, right = roadBoundary) => [
    point({ x: left, z: near }), point({ x: left, z: far }),
    point({ x: right, z: far }), point({ x: right, z: near }),
  ];
  const range = Math.min(maxForward, roadFar);
  const showDepth = layer === 'depth' || layer === 'fusion';
  const selectedForecast = forecastForSelection && selected !== null;
  const showForecast = ['forecast', 'prediction', 'fusion'].includes(layer) || selectedForecast;
  ctx.fillStyle = '#101820';
  ctx.fillRect(0, 0, width, height);
  const roi = strip(0, range);
  polygon(ctx, roi, '#67dcb22a');
  if (showDepth) paintDepthBands(ctx, strip, '95', range);
  for (let z = 0; z <= maxForward; z += 20) {
    const y = point({ x: 0, z })[1];
    line(ctx, [[width * .12, y], [width * .88, y]], '#354655');
    label(ctx, String(z), 16, y + 4, colors.muted, 14);
  }
  line(ctx, [...roi, roi[0]], roiColor, 1.35);
  for (const x of [-egoLaneBoundary, egoLaneBoundary]) {
    line(ctx, [point({ x, z: 0 }), point({ x, z: range })], '#f2d88e', 1.7);
  }
  label(ctx, '전방 ↑ · model-m', 16, 26, colors.muted, 15);
  if (showForecast) label(ctx, '+' + horizon + '초', width - 61, 26, colors.ink, 15);
  label(ctx, '좌측', width * .12, height - 13, colors.muted, 14);
  label(ctx, '우측', width * .82, height - 13, colors.muted, 14);
  if (egoRoute) {
    const route = egoRouteGeometry(egoRoute);
    if (route) {
      const { point: at, near, far, laneLeft, laneRight, arrived } = route;
      polygon(ctx, strip(27, 47, laneLeft + .1, laneRight - .1), arrived ? '#58ccf068' : '#58ccf042');
      line(ctx, samplePoints(near, far).map(z => point(at(z))), '#8fe8ff99', 2.6, [5, 4]);
      if (egoRoute.example) {
        const reached = near + (far - near) * egoRoute.progress;
        line(ctx, samplePoints(near, reached).map(z => point(at(z))), '#87dcf4', 3.5);
        circle(ctx, point(at(reached)), arrived ? 9 : 6, '#b1eeff', '#101820');
      }
    }
  }
  paintCombinedGraph(ctx, record, point, point({ x: 0, z: 0 }), {
    horizon, scale: 1.1, showForecast, showDepth, egoLabel: 'Ego', selected,
    graphMode: layer === 'fusion' || selectedForecast ? 'all' : graphMode ?? 'none',
  });
  const actors = record.actors.filter(insideForwardRoi);
  return {
    positions: actors.map(point),
    futurePositions: actors.map(actor => {
      const future = actor.path[horizon * 10];
      return showForecast && insideForwardRoi(future) ? point(future) : null;
    }),
  };
}

export function drawGraph(canvas, record, { layer = 'intelligence', graphMode = 'all', horizon = 3, showActorLabels = true, focusHorizon = false, maxForward = 90 } = {}) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const integrated = layer === 'fusion';
  const future = ['forecast', 'prediction', 'intelligence'].includes(layer);
  const distinguishLead = focusHorizon && graphMode === 'observation';
  const outer = focusHorizon || integrated ? roadBoundary : 5;
  const inner = focusHorizon || integrated ? egoLaneBoundary : 1.75;
  const range = integrated ? Math.min(maxForward, roadFar) : maxForward;
  const point = ({ x, z }) => [w * .5 + x * w * .075, h * .84 - z / maxForward * h * .7425];
  ctx.fillStyle = '#101820';
  ctx.fillRect(0, 0, w, h);
  const strip = (near, far) => [
    point({ x: -outer, z: near }), point({ x: -outer, z: far }),
    point({ x: outer, z: far }), point({ x: outer, z: near }),
  ];
  if (integrated) paintDepthBands(ctx, strip, '6b', range);
  if (distinguishLead) {
    polygon(ctx, [
      point({ x: -inner, z: 0 }), point({ x: -inner, z: maxForward }),
      point({ x: inner, z: maxForward }), point({ x: inner, z: 0 }),
    ], '#8ed4ff12');
  }
  for (let z = 0; z <= range; z += 10) line(ctx, [point({ x: -outer, z }), point({ x: outer, z })], '#2d3944');
  for (const x of [-outer, -inner, inner, outer]) {
    const boundary = Math.abs(x) === outer;
    line(ctx, [point({ x, z: 0 }), point({ x, z: range })], integrated ? '#d9e3e8a0' : '#596775',
      1, boundary ? [] : [4, 6]);
  }
  const ego = point({ x: 0, z: 0 });
  if (integrated) {
    const scale = Math.max(1, w / 780);
    const roi = strip(0, range);
    line(ctx, [...roi, roi[0]], roiColor, 1.6 * scale);
    label(ctx, '전방 ↑', w * .11, h * .066, colors.muted, 13 * scale);
    label(ctx, '+' + horizon + '초', w * .83, h * .066, colors.ink, 13 * scale);
    for (const z of depthTicks) {
      if (z <= range) label(ctx, String(z), w * .055, point({ x: -outer, z })[1] + 4 * scale, colors.muted, 11 * scale);
    }
    paintCombinedGraph(ctx, record, point, ego, { horizon, scale, showForecast: true, egoLabel: 'Ego' });
    return;
  }
  const focus = layer === 'intelligence' ? record.event.target : null;
  if (focusHorizon) {
    const scale = Math.max(1, w / 480);
    const sample = Math.round(horizon * 10);
    const actors = record.actors.filter(insideForwardRoi);
    label(ctx, '전방 ↑', w * .125, h * .068, colors.muted, 12 * scale);
    if (future) label(ctx, '+' + horizon + '초', w * .81, h * .068, colors.ink, 12 * scale);
    if (future) paintForecastPaths(ctx, actors, point, sample, scale);
    trafficEdges(ctx, record, point, ego, { future, focus, graphMode, horizon, widthScale: scale, distinguishLead, actors, limitToRoi: true });
    for (const actor of actors) {
      const position = future ? actor.path[sample] : actor;
      if (!insideForwardRoi(position)) continue;
      const leader = distinguishLead && actor.id === record.leadVehicle?.id;
      circle(ctx, point(position), (leader ? 4.5 : 3.8) * scale, actor.color, leader ? colors.ego : '#101820');
    }
    if (!future) {
      circle(ctx, ego, 3.8 * scale, '#f5f8fa', colors.ego);
      label(ctx, 'Ego', ego[0] + 8 * scale, ego[1] + 3 * scale, colors.ink, 12 * scale);
    }
    return;
  }
  if (layer !== 'original' && layer !== 'perception') trafficEdges(ctx, record, point, ego, { future, focus, graphMode, horizon });
  for (const actor of record.actors) {
    const current = point(actor);
    const focused = actor.id === focus;
    if (future) {
      line(ctx, actor.path.map(point), '#c6a5eecc', focused ? 2.8 : 1.8);
      for (const offset of [1, 3, 5]) {
        const at = point(actor.path[offset * 10]);
        circle(ctx, at, focused ? 3.5 : 2.3, colors.forecast, offset === horizon ? colors.ink : null);
      }
    }
    ctx.beginPath();
    ctx.roundRect(current[0] - 7, current[1] - 10, 14, 20, 3);
    ctx.fillStyle = focused ? '#e8bf72' : '#73b6d6';
    ctx.fill();
    if (showActorLabels) label(ctx, actor.id, current[0] + 12, current[1] + 5, focused ? colors.advisory : colors.ego, 15);
  }
  circle(ctx, ego, 7, '#eaf1f6', colors.ego);
  label(ctx, 'EGO', ego[0] + 14, ego[1] + 4, colors.ink, 13);
  label(ctx, 'TRAFFIC GRAPH', 22, 34, colors.ink, 17);
  label(ctx, 'ILLUSTRATIVE SCENARIO', 22, h - 19, colors.muted, 12);
}

export function drawInteraction(canvas, record, { showActorLabels = true, horizon = null } = {}) {
  const ctx = canvas.getContext('2d');
  const w = canvas.width;
  const h = canvas.height;
  const { observation, forecast } = record.interaction;
  const values = [...observation, ...forecast].map(point => point.value);
  const top = Math.max(6, Math.ceil(Math.max(...values) / 3) * 3);
  const x = t => 65 + (t + 2) * (w - 92) / 7;
  const y = v => 42 + (1 - v / top) * (h - 90);
  ctx.fillStyle = '#151d26';
  ctx.fillRect(0, 0, w, h);
  for (let i = 0; i <= 3; i++) {
    const v = top * i / 3;
    line(ctx, [[x(-2), y(v)], [x(5), y(v)]], '#3c4853');
    label(ctx, String(v), 23, y(v) + 4, colors.muted, 13);
  }
  line(ctx, [[x(0), y(0)], [x(0), y(top)]], '#8a96a2', 1.2, [4, 4]);
  const coord = p => [x(p.offset), y(p.value)];
  for (const [series, color, dash] of [[observation, colors.observed, []], [forecast, colors.forecast, [6, 4]]]) {
    line(ctx, series.map(coord), color, 2.6, dash);
    for (const p of series) circle(ctx, coord(p), 3.4, color);
  }
  const selected = forecast.find(sample => sample.offset === horizon);
  if (selected) circle(ctx, coord(selected), 5.5, colors.forecast, colors.ink);
  for (const i of [-2, 0, 1, 3, 5]) label(ctx, (i > 0 ? '+' : '') + i + ' s', x(i) - 10, h - 17, colors.muted, 13);
  const title = showActorLabels ? record.interaction.pair.join(' – ') + '  /  RELATIVE GAP' : '주변 차량쌍 간격';
  label(ctx, title, 24, 24, colors.ink, 15);
}
