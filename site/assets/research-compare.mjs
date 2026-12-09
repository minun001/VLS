import { publicMedia, publicStudyScenes } from './site.js';

// All panels share one decoded frame. Panel 0 always contains the source image.
const legacy = { columns: 1, rows: 6, stages: [
  { name: '차량 관측', detail: '같은 프레임에서 검출된 차량 위치를 표시합니다.' },
  { name: '관측 TKG', detail: '같은 시각에 관측한 Ego와 주변 차량의 관계를 표시합니다.' },
  { name: 'DTGCA 궤적', detail: '검증된 미래 위치를 표시합니다. 전방 투영은 좌표가 있는 구간에 표시합니다.' },
  { name: '예측 TKG', detail: '같은 미래 시각에 예측한 두 차량의 위치와 관계를 연결합니다.' },
  { name: 'Ego 대응', detail: '저장된 대응과 관련 차량을 표시합니다.' },
] };
const roiLegend = [['dot', '#d5f681', 'ROI 포함 차량'], ['selected', '#d5f681', '선택 차량']];
const perceptionGrid = { columns: 2, rows: 3, graph: 5, stages: [
  { name: '도로 분할', detail: '같은 프레임의 Mask2Former 저장 결과입니다.',
    legend: [['fill', '#2b9a81', '도로'], ['fill', '#d39a4b', '주변 시설']] },
  { name: '차선·도로 ROI', detail: '하단 중심의 도로 ROI와 차로 소속 근거가 확인된 차량만 점으로 표시합니다.',
    legend: [['line', '#d0f3ff', '차선 경계'], ['fill', '#39b39c', '도로 ROI'], ...roiLegend], showRoiCount: true },
  { name: '깊이 지도', detail: 'MetricAnything으로 추정한 가시 표면의 상대 깊이입니다.',
    legend: [['scale', '', '가까운 표면 → 먼 표면'], ['fill', '#929ba4', '깊이 표시 없음']] },
  { name: '엣지 구조화', detail: '근거가 확인된 선택 차량의 차로 경계, 도로 지지, 과거·현재 관계를 표시합니다.',
    legend: roiLegend, showRoiCount: true, showGraph: true },
] };
const comparisonScene = 'prevention-gap-change';
const predictionTimes = [1, 3, 5];
const layerColors = {
  roi: '#59d9ad', lead: '#76c7ff', ego: '#b1c7d6', vehicle: '#62dfd1', forecast: '#d6b6ff',
};
const roadLegend = [['fill', layerColors.roi, '도로 ROI']];
const edgeLegend = [
  ['line', layerColors.lead, 'Ego–동일 차로 선행차'],
  ['dash', layerColors.ego, '그 외 Ego 관측'],
  ['line', layerColors.vehicle, '전방 차량쌍'],
];
const distanceLegend = ['range', '', 'S0 전방 거리 · 가까움 → 멀어짐'];
const verifiedStages = [
  { key: 'roi', name: '도로 ROI', detail: '저장 영상에서 대조한 도로 영역과 차량 하단 중심입니다.',
    legend: [...roadLegend, ['dot', layerColors.roi, 'ROI 포함 관측점']], showRoiCount: true },
  { key: 'distance', name: '깊이·거리', detail: '표면 깊이 지도는 등록되어 있지 않습니다. 숫자는 ROI 차량의 S0 전방 거리(model-m)입니다.',
    legend: [...roadLegend, distanceLegend] },
  { key: 'observed', name: '관측 TKG', detail: '현재 프레임의 차량 하단 중심과 Ego 기준점을 연결합니다.',
    legend: [...roadLegend, ...edgeLegend] },
  { key: 'dtgca', name: 'DTGCA 통합', detail: '도로 ROI와 관측 관계 위에 DTGCA의 저장 투영을 표시합니다. 숫자는 S0 전방 거리(model-m)입니다.',
    legend: [...roadLegend, ...edgeLegend, ['dash', layerColors.forecast, 'DTGCA 투영·미래 관계']] },
];
const rangeColors = ['#ffc377', '#78d3ba', '#91bafa', '#c6abf4'];
const stageSeconds = 1.8;
const motion = matchMedia('(prefers-reduced-motion: reduce)');

function drawVerifiedLayers(canvas, context, record, layer, horizon, roi) {
  const { width, height } = canvas;
  const scale = Math.max(1, width / (canvas.clientWidth || width));
  const project = ([x, y]) => [x * width, y * height];
  const ego = project(record.ego);
  const actorPoints = record.actors.map(actor => project(actor.point));
  const hasEdges = layer === 'observed' || layer === 'dtgca';
  const hasDistances = layer === 'distance' || layer === 'dtgca';
  const ink = '#132432';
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
  function badge(text, [x, y], color, side = 1) {
    context.font = '600 ' + 10 * scale + 'px system-ui, sans-serif';
    context.textBaseline = 'middle';
    const padding = 4 * scale;
    const w = context.measureText(text).width + 2 * padding;
    const left = Math.max(0, Math.min(width - w, x + (side > 0 ? padding : -w - padding)));
    const top = Math.max(0, y - 15 * scale);
    context.fillStyle = '#112333ef';
    context.fillRect(left, top, w, 13 * scale);
    context.fillStyle = color;
    context.fillText(text, left + padding, top + 6.5 * scale);
  }

  context.save();
  context.lineCap = 'round';
  context.lineJoin = 'round';
  if (roi?.complete && roi.naturalWidth) context.drawImage(roi, 0, 0, width, height);
  if (hasEdges) {
    for (const [source, target, kind] of record.observation) {
      const endpoints = [source === -1 ? ego : actorPoints[source], actorPoints[target]];
      const lead = kind === 'lead';
      if (lead) line(endpoints, '#132432bb', 4);
      line(endpoints, layerColors[kind], lead ? 2.4 : 1.2, kind === 'ego');
    }
  }
  const futureEndpoints = [];
  if (layer === 'dtgca') {
    for (const actor of record.actors) {
      let segment = [];
      for (const point of actor.path) {
        if (!point) {
          line(segment, layerColors.forecast, 1.7, true);
          segment = [];
        } else if (point.time <= horizon) {
          segment.push(project(point.point));
        }
      }
      line(segment, layerColors.forecast, 1.7, true);
      futureEndpoints.push(actor.path.find(point => point?.time === horizon));
    }
    for (const [source, target, time] of record.prediction) {
      if (time !== horizon) continue;
      const a = futureEndpoints[source];
      const b = futureEndpoints[target];
      if (a && b) line([project(a.point), project(b.point)], '#d6b6ffab', 1, true);
    }
  }
  for (const [index, actor] of record.actors.entries()) {
    const point = actorPoints[index];
    const forward = actor.forward;
    const range = Number.isFinite(forward);
    const tint = range ? rangeColors[Math.min(3, Math.floor(forward / 20))] : '#b8c9cf';
    marker(point, layer === 'distance' ? tint : layerColors.roi);
    if (hasDistances && range) badge(forward.toFixed(1), point, layer === 'distance' ? tint : '#eef6fa', -1);
    if (futureEndpoints[index]) {
      const endpoint = project(futureEndpoints[index].point);
      marker(endpoint, layerColors.forecast, 4, true);
      if (actor.move) badge(actor.move, endpoint, '#e6d0ff');
    }
  }
  if (hasEdges) {
    marker(ego, '#e1f4ff', 4);
    badge('Ego', ego, '#e1f4ff');
  }
  context.restore();
}

function mount(root, catalogue) {
  const scene = catalogue.find(item => item.id === comparisonScene);
  const source = publicMedia(scene?.assets.find(asset => asset.scope === 'frame_comparison_video'), 'video');
  if (!source || !Number.isFinite(scene.fps) || scene.fps <= 0) return;
  const analysis = scene.comparison_analysis;
  const layout = scene.comparison_layout === 'perception_grid' ? perceptionGrid : legacy;
  const stages = analysis ? verifiedStages : layout.stages;

  const get = name => root.querySelector('[data-compare-' + name + ']');
  const video = get('video');
  const canvas = get('canvas');
  const context = canvas.getContext('2d');
  const toggle = get('switch');
  const auto = get('auto');
  const play = get('play');
  const slider = get('time');
  const loading = get('loading');
  const readout = get('readout');
  const indicator = get('indicator');
  const legend = get('legend');
  const roiCount = get('roi-count');
  const description = get('description');
  const time = get('time-label');
  const credit = get('credit');
  const structure = get('structure');
  const graphCanvas = get('graph');
  const graphContext = graphCanvas.getContext('2d');
  const horizons = get('horizons');
  const keepsDecodedClock = 'requestVideoFrameCallback' in video;

  let stageIndex = analysis ? verifiedStages.length - 1 : 0;
  let horizon = 5;
  let stageTime = 0;
  let original = false;
  let automatic = !analysis && !motion.matches;
  let ready = false;
  let visible = false;
  let pendingPlay = !motion.matches;
  let panelWidth = 0;
  let panelHeight = 0;
  let lastTick = null;
  let animation = null;
  let lastRender = '';
  let stageButtons = [];
  let lastDecoded = 0;
  let submitted = null;
  let encodedFrames = 0;
  const maskImages = new Map();

  function button(text, listener) {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = text;
    item.addEventListener('click', listener);
    return item;
  }

  const horizonButtons = predictionTimes.map(time => button('+' + time + '초', () => {
    horizon = time;
    updateStage();
    draw();
  }));
  if (analysis) horizons.append(...horizonButtons);

  function setStageButtons() {
    stageButtons = stages.map(({ name }, index) => button(name, () => {
      automatic = false;
      original = false;
      video.pause();
      stageIndex = index;
      updateStage();
      updatePlayback();
      draw();
    }));
    get('stages').replaceChildren(...stageButtons);
  }

  function updateStage() {
    const { key, name, detail, legend: entries = [] } = stages[stageIndex];
    const label = original ? '원본 영상' : name;
    description.textContent = detail;
    description.hidden = original;
    indicator.hidden = !original;
    readout.hidden = !original && !entries.length;
    canvas.setAttribute('aria-label', '동일 시각의 PREVENTION 장면 · ' + label);
    legend.hidden = original || !entries.length;
    horizons.hidden = original || key !== 'dtgca';
    horizonButtons.forEach((control, index) => control.setAttribute('aria-pressed', String(horizon === predictionTimes[index])));
    legend.replaceChildren(...(original ? [] : entries).map(([shape, color, label]) => {
      const entry = document.createElement('li');
      const swatch = document.createElement('i');
      swatch.className = 'research-compare-swatch';
      swatch.dataset.shape = shape;
      swatch.style.setProperty('--swatch', color);
      swatch.setAttribute('aria-hidden', 'true');
      entry.append(swatch, label);
      return entry;
    }));
    toggle.setAttribute('aria-checked', String(original));
    stageButtons.forEach((item, index) => item.setAttribute('aria-pressed', String(index === stageIndex)));
    root.dataset.compareView = original ? 'original' : 'method';
    root.dataset.compareStage = String(stageIndex);
  }

  function drawPanel(target, context, panel) {
    const { columns } = layout;
    const x = panel % columns * panelWidth;
    const y = Math.floor(panel / columns) * panelHeight;
    context.drawImage(video, x, y, panelWidth, panelHeight, 0, 0, target.width, target.height);
  }

  function showFrame(frame) {
    slider.value = String(frame);
    time.value = (frame / scene.fps).toFixed(1) + '초';
    root.dataset.compareFrame = String(frame);
  }

  function storedMask(record) {
    if (!record?.roiMask) return undefined;
    if (!maskImages.has(record.first)) {
      const image = new Image();
      image.addEventListener('load', () => {
        if (lastDecoded >= record.first && lastDecoded < record.first + record.count) {
          lastRender = '';
          draw();
        }
      });
      image.src = record.roiMask;
      maskImages.set(record.first, image);
    }
    return maskImages.get(record.first);
  }

  function draw() {
    if (!ready || video.readyState < 2 || video.seeking) return;
    if (submitted !== null && lastDecoded !== submitted && keepsDecodedClock) return;
    const { fps, comparison_roi_frames: roiFrames } = scene;
    const panel = original || analysis ? 0 : stageIndex + 1;
    const frame = keepsDecodedClock ? lastDecoded : Math.min(encodedFrames - 1, Math.floor(video.currentTime * fps + .025));
    if (!keepsDecodedClock) lastDecoded = frame;
    const key = [frame, panel, stageIndex, original, horizon].join('/');
    if (key === lastRender) return;
    lastRender = key;
    const record = analysis?.findLast(item => item.first <= frame);
    const evidence = record ? { vehicle_count: record.actors.length } : roiFrames?.[frame];
    const showCount = !original && stages[stageIndex].showRoiCount && Number.isSafeInteger(evidence?.vehicle_count);
    roiCount.hidden = !showCount;
    roiCount.textContent = showCount ? 'ROI 포함 ' + evidence.vehicle_count + '대' : '';
    structure.hidden = original || !stages[stageIndex].showGraph || evidence?.selected_graph !== true;
    drawPanel(canvas, context, panel);
    if (!structure.hidden) drawPanel(graphCanvas, graphContext, layout.graph);
    if (!original && record && (keepsDecodedClock || video.paused)) {
      drawVerifiedLayers(canvas, context, record, stages[stageIndex].key, horizon, storedMask(record));
    }
    showFrame(frame);
  }

  function tick(now) {
    animation = null;
    const elapsed = lastTick === null ? 0 : Math.min((now - lastTick) / 1000, .1);
    lastTick = now;
    if (automatic) {
      stageTime += elapsed;
      if (stageTime >= stageSeconds) {
        stageTime -= stageSeconds;
        stageIndex = (stageIndex + 1) % stages.length;
        updateStage();
        draw();
      }
    }
    if (!video.paused && !keepsDecodedClock) draw();
    schedule();
  }

  function schedule() {
    if (animation === null && visible && ready && (automatic || (!video.paused && !keepsDecodedClock))) {
      animation = requestAnimationFrame(tick);
    }
  }

  function updatePlayback() {
    play.textContent = video.paused ? '영상 재생' : '영상 일시정지';
    auto.setAttribute('aria-pressed', String(automatic));
    if (animation !== null) cancelAnimationFrame(animation);
    animation = null;
    lastTick = null;
    schedule();
  }

  function playWhenVisible() {
    if (ready && visible && pendingPlay) {
      pendingPlay = false;
      video.play().catch(updatePlayback);
    }
  }

  function loadScene() {
    setStageButtons();
    credit.hidden = layout !== legacy;
    root.dataset.compareScene = scene.id;
    updateStage();
    updatePlayback();
    video.src = source;
    video.load();
  }

  toggle.addEventListener('click', () => {
    pendingPlay = false;
    video.pause();
    original = !original;
    updateStage();
    updatePlayback();
    draw();
  });
  auto.addEventListener('click', () => {
    automatic = !automatic;
    if (automatic) stageTime = 0;
    updatePlayback();
  });
  play.addEventListener('click', () => {
    if (video.paused) {
      submitted = null;
      video.play().catch(updatePlayback);
    }
    else video.pause();
  });
  slider.addEventListener('input', () => {
    video.pause();
    submitted = Number(slider.value);
    video.currentTime = (submitted + .2) / scene.fps;
  });
  video.addEventListener('loadedmetadata', () => {
    const { columns, rows } = layout;
    const { fps, comparison_roi_frames: roiFrames } = scene;
    const frames = Math.round(video.duration * fps);
    panelWidth = video.videoWidth / columns;
    panelHeight = video.videoHeight / rows;
    if (!Number.isInteger(panelWidth) || !Number.isInteger(panelHeight) || panelWidth * 5 !== panelHeight * 16 ||
        !Number.isFinite(frames) || frames < 1 || (roiFrames && roiFrames.length !== frames) ||
        (analysis && analysis.at(-1).first + analysis.at(-1).count !== frames)) {
      loading.textContent = '비교 영상의 프레임 형식을 확인할 수 없습니다.';
      return;
    }
    for (const target of [canvas, graphCanvas]) {
      target.width = panelWidth;
      target.height = panelHeight;
      target.getContext('2d').imageSmoothingQuality = 'high';
    }
    encodedFrames = frames;
    ready = true;
    analysis?.forEach(storedMask);
    if (keepsDecodedClock) {
      const onFrame = (_now, metadata) => {
        lastDecoded = Math.min(encodedFrames - 1, Math.round(metadata.mediaTime * scene.fps));
        draw();
        if (ready) video.requestVideoFrameCallback(onFrame);
      };
      video.requestVideoFrameCallback(onFrame);
    }
    play.disabled = false;
    slider.disabled = false;
    slider.max = String(frames - 1);
    updatePlayback();
    playWhenVisible();
  });
  video.addEventListener('loadeddata', () => {
    if (!ready) return;
    loading.hidden = true;
    toggle.disabled = false;
    draw();
  });
  for (const event of ['play', 'pause']) video.addEventListener(event, updatePlayback);
  video.addEventListener('seeked', draw);
  video.addEventListener('error', () => {
    ready = false;
    pendingPlay = false;
    toggle.disabled = true;
    play.disabled = true;
    slider.disabled = true;
    loading.textContent = '비교 영상을 열 수 없습니다.';
    loading.hidden = false;
    updatePlayback();
  });
  motion.addEventListener('change', () => {
    if (motion.matches) {
      pendingPlay = false;
      automatic = false;
      video.pause();
      updatePlayback();
    }
  });

  root.hidden = false;
  loadScene();
  new ResizeObserver(() => {
    lastRender = '';
    draw();
  }).observe(canvas);
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible && !video.paused) {
      pendingPlay = true;
      video.pause();
    }
    updatePlayback();
    playWhenVisible();
  }, { threshold: .12 });
  observer.observe(canvas);
  if (location.hash === '#prevention-compare') root.scrollIntoView();
}

const comparison = document.querySelector('[data-prevention-compare]');
if (comparison) publicStudyScenes.then(scenes => mount(comparison, scenes));
