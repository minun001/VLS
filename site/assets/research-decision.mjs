import {
  cameraStages, createTopview, createVehiclePicker, describePredictionEdges, drawSourceFrame, drawVerifiedLayers, hasSourceLayout, loadPreventionReplay, predictionTimes,
} from './research-prevention.mjs?v=10';
import { createDepthReadout, fillDepthScale } from './research-depth.mjs?v=3';

const stages = [
  { key: 'source', label: '원본 영상' },
  { key: 'roi', label: '도로 ROI', duration: 2200, road: 'roi', map: 'roi', detail: cameraStages[0].detail },
  { key: 'distance', label: '차량 깊이', duration: 2000, road: 'distance', map: 'topview', detail: cameraStages[1].detail },
  { key: 'topview', label: '좌표 투영', duration: 2100, road: 'roi', map: 'topview', detail: '두 화면에서 같은 색은 같은 차량입니다. 차량을 선택하면 연결된 결과를 볼 수 있습니다.' },
  { key: 'observed', label: '관측 TKG', duration: 2600, road: 'observed', map: 'observed' },
  { key: 'trajectory', label: 'DTGCA 예측', duration: 3600, road: 'trajectory', map: 'trajectory', future: true,
    detail: '같은 미래 시점의 차량별 궤적과 5초 후 기동입니다.' },
  { key: 'prediction', label: '예측 TKG', duration: 3600, road: 'dtgca', map: 'dtgca', future: true,
    detail: '양쪽 화면에서 같은 미래 시각의 차량끼리 연결합니다.' },
  { key: 'ar', label: 'Ego AR', duration: 3200, road: 'ar', map: 'dtgca' },
];
const speedActions = {
  ABSTAIN: '가속·감속 보류',
  MAINTAIN_SPEED: '속도 유지',
  CONSIDER_ACCELERATION: '가속 고려',
  CONSIDER_DECELERATION: '감속 고려',
  CONSIDER_STOP: '정지 고려',
};
const motion = matchMedia('(prefers-reduced-motion: reduce)');

function button(text, action) {
  const item = document.createElement('button');
  item.type = 'button';
  item.textContent = text;
  item.addEventListener('click', action);
  return item;
}

function stroke(context, points, color, width = 1, pattern = []) {
  if (points.length < 2) return;
  context.beginPath();
  context.moveTo(...points[0]);
  for (const point of points.slice(1)) context.lineTo(...point);
  context.lineWidth = width;
  context.strokeStyle = color;
  context.setLineDash(pattern);
  context.stroke();
  context.setLineDash([]);
}

function mount(root, { layout, timeline, anchor, reference, masks, groundMasks }) {
  const get = name => root.querySelector('[data-decision-' + name + ']');
  const video = get('video');
  const canvas = get('view');
  const ctx = canvas.getContext('2d');
  const loading = get('loading');
  const play = get('play');
  const peek = get('peek');
  const stageList = get('stages');
  const horizons = get('horizons');
  const vehicles = get('vehicles');
  const detail = get('detail');
  const depthToggle = get('depth');
  const depthScale = get('depth-scale');
  fillDepthScale(depthScale, 'ROI 차량 전방 거리', true);
  const updateDepthReading = createDepthReadout(depthScale, index => selectVehicle(index, false));
  const edgeSummary = get('edge-summary');
  const mapGeometry = get('map-geometry');
  const progress = get('progress');
  const ar = get('ar');
  const firstSource = document.createElement('canvas');
  const cachedSource = document.createElement('canvas');
  firstSource.width = cachedSource.width = canvas.width = layout.width;
  firstSource.height = cachedSource.height = canvas.height = layout.height;
  const cachedCtx = cachedSource.getContext('2d');
  const mapCanvas = get('map');
  const drawMap = createTopview(mapCanvas, timeline, { integrated: true, groundMasks });
  const roiMask = masks.get(anchor.first);
  const corridor = reference.corridor;
  const corridorImage = corridor ? new Image() : null;
  const laneKeeping = reference.decision === 'LK';
  const mapCount = get('map-count');
  const predictionStage = stages.findIndex(stage => stage.key === 'prediction');
  const sourceSeconds = reference.frame / layout.fps;
  const sourceDuration = sourceSeconds * 1000;
  const sourceTime = sourceSeconds.toFixed(2) + '초';
  const durations = [sourceDuration, ...stages.slice(1).map(stage => stage.duration)];
  const total = durations.reduce((sum, duration) => sum + duration, 0);
  const useDecodedClock = 'requestVideoFrameCallback' in video;
  const lead = anchor.observation.find(edge => edge[2] === 'lead');

  let ready = false;
  let anchorReady = false;
  let visible = false;
  let autoStart = !motion.matches;
  let current = 0;
  let horizon = predictionTimes.at(-1);
  let elapsed = 0;
  let decoded = 0;
  let pendingStage = null;
  let playback = 'ready';
  let frameRequest = null;
  let previousTick = null;
  let original = false;
  let depthOverride = null;
  let focused = null;
  let lastMap = '';
  let mapPoints = null;
  const updateVehicles = createVehiclePicker(canvas, mapCanvas, vehicles, selectVehicle);

  const showDepth = () => depthOverride ?? stages[current].key === 'distance';

  function renderMap(record, stage, time, selection = null) {
    const colored = showDepth();
    const key = [record.first, stage, time, selection, colored, mapCanvas.clientWidth].join('/');
    if (key !== lastMap) {
      lastMap = key;
      mapPoints = drawMap(record, stage, time, selection, colored);
      const projected = record.topview.actors.filter(actor => actor.xy).length;
      mapCount.textContent = 'TKG 좌표 ' + projected + ' / ROI ' + record.actors.length + '대';
      const fromPlane = record.topview.actors.filter(actor => actor.fromRoadPlane).length;
      const missing = record.actors.length - projected;
      const coverage = [];
      if (fromPlane) coverage.push('도로 평면에서 복원한 차량 위치 ' + fromPlane + '대');
      if (missing) coverage.push('좌표 미확보 ' + missing + '대');
      mapGeometry.textContent = coverage.join(' · ');
      mapGeometry.hidden = !coverage.length;
    }
    return mapPoints;
  }

  function draw() {
    if (!ready) return;
    if (current === 0) {
      const record = timeline[decoded];
      if (video.readyState >= 2 && !video.seeking) {
        drawSourceFrame(video, canvas, ctx, layout);
        if (showDepth()) drawVerifiedLayers(canvas, ctx, record, 'distance', horizon, masks.get(record.first));
      }
      if (showDepth()) updateDepthReading(record, null, false);
      edgeSummary.hidden = true;
      renderMap(record, 'topview', horizon);
      return;
    }
    if (!anchorReady) return;
    const stage = stages[current];
    const showAr = stage.key === 'ar';
    const paired = focused !== null && (stage.future || showAr);
    const colored = showDepth();
    if (colored) updateDepthReading(anchor, focused);
    edgeSummary.hidden = original || !(stage.key === 'prediction' || paired);
    if (!edgeSummary.hidden) edgeSummary.textContent = describePredictionEdges(anchor, horizon);
    ctx.drawImage(cachedSource, 0, 0);
    if (!original) {
      if (paired || (showAr && colored)) {
        drawVerifiedLayers(canvas, ctx, anchor, paired ? 'dtgca' : 'distance', horizon, roiMask, [], focused, colored);
      }
      if (showAr && corridorImage?.complete && corridorImage.naturalWidth) {
        ctx.drawImage(corridorImage, 0, 0, canvas.width, canvas.height);
        for (const [x, y, half] of corridor.arrows) {
          const w = half * canvas.width;
          const cx = x * canvas.width;
          const cy = y * canvas.height;
          stroke(ctx, [[cx - w, cy + w * .22], [cx, cy - w * .27], [cx + w, cy + w * .22]], '#d8f8ff', 2);
        }
      }
      if (!paired || showAr) {
        drawVerifiedLayers(canvas, ctx, anchor, stage.road, horizon, roiMask, reference.evidence, focused, colored);
      }
    }
    const points = renderMap(anchor, paired ? 'dtgca' : stage.map, horizon, focused);
    updateVehicles(anchor, points, focused);
    root.dataset.decisionFrame = String(reference.frame);
  }

  function updateReadout() {
    const prior = durations.slice(0, current).reduce((sum, duration) => sum + duration, 0);
    const at = current === 0 ? Math.min(decoded, reference.frame) * 1000 / layout.fps : elapsed;
    progress.value = Math.min(100, (prior + at) * 100 / total);
    if (current === 0) {
      const text = (at / 1000).toFixed(1) + '초';
      if (get('position').textContent !== text) get('position').textContent = text;
    }
  }

  function updatePlayback(mode) {
    playback = mode;
    root.dataset.playback = mode;
    play.setAttribute('aria-pressed', String(mode === 'playing'));
    play.textContent = { ready: '전체 시연 재생', playing: '일시정지', paused: '이어서 재생' }[mode];
  }

  function stop(mode) {
    if (frameRequest !== null) cancelAnimationFrame(frameRequest);
    frameRequest = null;
    previousTick = null;
    video.pause();
    updatePlayback(mode);
  }

  function updateStage() {
    const stage = stages[current];
    const future = stage.future || stage.key === 'ar';
    root.dataset.stage = stage.key;
    root.dataset.decisionFocus = focused ?? '';
    if (current === 0) updateVehicles(null, null);
    root.dataset.activeHorizon = future ? String(horizon) : '';
    canvas.setAttribute('aria-label', 'PREVENTION · ' + (original ? '기준 원본 프레임' : stage.label) +
      (future ? ' · +' + horizon + '초' : ''));
    stageButtons.forEach((item, index) => item.setAttribute('aria-pressed', String(index === current)));
    timeButtons.forEach((item, index) => item.setAttribute('aria-pressed', String(predictionTimes[index] === horizon)));
    peek.hidden = current === 0;
    peek.textContent = original ? 'VLS 적용 보기' : '같은 프레임의 원본';
    peek.setAttribute('aria-pressed', String(original));
    ar.hidden = original || stage.key !== 'ar';
    horizons.hidden = !future;
    depthToggle.setAttribute('aria-pressed', String(showDepth()));
    depthScale.hidden = !showDepth();
    get('roi-key').hidden = showDepth();
    get('trajectory-key').hidden = !future;
    get('forecast-key').hidden = !(stage.key === 'prediction' || stage.key === 'ar' || (stage.future && focused !== null));
    get('source').textContent = current === 0 ? 'PREVENTION 전방 영상' : 'PREVENTION · 기준 ' + sourceTime;
    get('position').textContent = current ? stage.label : '';
    const observed = lead ? '하늘색 실선은 동일 차로 선행차, 청록색은 주변 차량쌍입니다.' : '청록색은 주변 차량쌍입니다.';
    const advisory = laneKeeping ? '차선 경계와 전방 여유 확인을 조건으로 한 연구용 LK입니다.' : '이 프레임의 VLM은 Ego 판단을 보류했습니다.';
    const review = reference.review === 'HOLD' ? ' 근거 검토 보류.' : '';
    mapCanvas.setAttribute('aria-label', 'Road View와 같은 프레임의 Top View · ' + stage.label +
      (future ? ' · +' + horizon + '초' : ''));
    const selected = anchor.topview.actors[focused];
    if (original) detail.textContent = 'Top View와 같은 기준 프레임의 전방 원본입니다.';
    else if (stage.key === 'ar') detail.textContent = advisory + review;
    else if (selected && !selected.forecast.length && stage.key !== 'distance') detail.textContent = '선택 차량의 저장된 DTGCA 예측이 없습니다.';
    else if (selected && stage.future) detail.textContent = '선택 차량의 DTGCA 궤적과 +' + horizon + '초 예측 엣지입니다.';
    else detail.textContent = stage.key === 'observed' ? observed : stage.detail ?? '';
    detail.hidden = !detail.textContent;
    draw();
    updateReadout();
  }

  function show(index) {
    current = index;
    if (current === 0) focused = null;
    original = false;
    elapsed = 0;
    horizon = playback === 'playing' && stages[current].future ? predictionTimes[0] : predictionTimes.at(-1);
    updateStage();
  }

  function selectVehicle(index, openPrediction = true) {
    if (current === 0 || !anchorReady || (index === null && focused === null)) return;
    autoStart = false;
    stop('ready');
    focused = focused === index ? null : index;
    const selected = anchor.topview.actors[focused];
    if (selected) {
      original = false;
      if (openPrediction && selected.forecast.length && !stages[current].future && stages[current].key !== 'ar') {
        show(predictionStage);
        return;
      }
    }
    updateStage();
  }

  function seek(frame) {
    video.currentTime = (frame + .2) / layout.fps;
  }

  function visit(index) {
    if (!ready) return;
    if (index === 0) {
      pendingStage = null;
      decoded = 0;
      seek(0);
      ctx.drawImage(firstSource, 0, 0);
      root.dataset.decisionFrame = '0';
      show(0);
    } else if (anchorReady) {
      pendingStage = null;
      show(index);
    } else {
      pendingStage = index;
      seek(reference.frame);
    }
  }

  function decodedFrame(frame) {
    if (!ready || video.seeking || video.readyState < 2) return;
    decoded = Math.min(layout.frameCount - 1, frame);
    if (decoded === reference.frame && !anchorReady) {
      drawSourceFrame(video, cachedSource, cachedCtx, layout);
      anchorReady = true;
    }
    if (pendingStage !== null && anchorReady) {
      const target = pendingStage;
      pendingStage = null;
      show(target);
    } else if (current === 0 && pendingStage === null) {
      if (playback === 'playing' && decoded >= reference.frame) {
        video.pause();
        visit(1);
      } else {
        draw();
        root.dataset.decisionFrame = String(decoded);
        updateReadout();
      }
    }
  }

  const frameAtPlayhead = () => Math.floor(video.currentTime * layout.fps + .025);

  function clock() {
    decodedFrame(frameAtPlayhead());
  }

  function playClip() {
    video.play().catch(error => {
      if (current !== 0 || playback !== 'playing' || !video.paused || pendingStage !== null) return;
      stop(ready ? 'paused' : 'ready');
      if (!ready && error.name === 'NotAllowedError') loading.textContent = '재생 버튼을 눌러 원본 영상을 시작하세요.';
    });
  }

  function tick(now) {
    frameRequest = null;
    if (playback !== 'playing') return;
    const delta = previousTick === null ? 0 : Math.min(now - previousTick, 100);
    previousTick = now;
    if (current === 0) {
      if (!useDecodedClock) clock();
    } else {
      const stage = stages[current];
      elapsed += delta;
      if (elapsed >= stage.duration) {
        if (current === stages.length - 1) {
          visit(0);
          playClip();
        } else {
          show(current + 1);
        }
      } else if (stage.future) {
        const next = predictionTimes[Math.min(2, Math.floor(3 * elapsed / stage.duration))];
        if (next !== horizon) {
          horizon = next;
          updateStage();
        }
      }
      updateReadout();
    }
    if (playback === 'playing') frameRequest = requestAnimationFrame(tick);
  }

  function start(rewind) {
    if (play.disabled || playback === 'playing') return;
    autoStart = false;
    updatePlayback('playing');
    if (rewind) visit(0);
    if (current === 0 && pendingStage === null) playClip();
    if (ready) frameRequest = requestAnimationFrame(tick);
  }

  const stageButtons = stages.map(({ label, key }, index) => {
    const control = button(label, () => {
      if (key === 'distance') depthOverride = null;
      autoStart = false;
      stop('ready');
      visit(index);
    });
    control.disabled = true;
    return control;
  });
  const timeButtons = predictionTimes.map(time => button('+' + time + '초', () => {
    stop('ready');
    horizon = time;
    updateStage();
  }));
  stageList.append(...stageButtons);
  horizons.append(...timeButtons);
  get('action').textContent = laneKeeping ? 'LK · 조건부 차로 유지' : '판단 보류';
  get('speed').textContent = '속도 · ' + (speedActions[reference.longitudinal] ?? '판단 보류');
  ar.dataset.action = reference.decision;
  if (corridorImage) {
    corridorImage.addEventListener('load', draw, { once: true });
    corridorImage.src = corridor.mask;
  }

  peek.addEventListener('click', () => {
    stop('ready');
    original = !original;
    updateStage();
  });
  depthToggle.addEventListener('click', () => {
    depthOverride = !showDepth();
    if (depthOverride) original = false;
    updateStage();
  });
  play.addEventListener('click', () => {
    if (playback === 'playing') stop('paused');
    else start(playback !== 'paused');
  });

  function autoplay() {
    if (visible && autoStart) start(true);
  }

  function fail(message) {
    stop('ready');
    ready = false;
    autoStart = false;
    canvas.hidden = true;
    ar.hidden = true;
    get('map-panel').hidden = true;
    get('views').dataset.dual = 'false';
    loading.hidden = false;
    loading.textContent = message;
    play.disabled = true;
    depthToggle.disabled = true;
    stageButtons.forEach(item => { item.disabled = true; });
  }

  function validateLayout() {
    if (video.readyState === 0 || hasSourceLayout(video, layout)) return true;
    fail('원본 영상과 기준 프레임 자료가 일치하지 않습니다.');
    return false;
  }

  function initializeFrame() {
    if (ready || video.readyState < 2 || video.seeking || !validateLayout()) return;
    // The replay loop resets to this cached frame even when playback was needed to load it.
    if (frameAtPlayhead() !== 0) {
      seek(0);
      return;
    }
    drawSourceFrame(video, firstSource, firstSource.getContext('2d'), layout);
    ready = true;
    root.dataset.decisionFrame = '0';
    loading.hidden = true;
    canvas.hidden = false;
    get('views').dataset.dual = 'true';
    get('map-panel').hidden = false;
    play.disabled = false;
    depthToggle.disabled = false;
    stageButtons.forEach(item => { item.disabled = false; });
    if (useDecodedClock) {
      const onFrame = (_now, metadata) => {
        decodedFrame(Math.round(metadata.mediaTime * layout.fps));
        if (ready) video.requestVideoFrameCallback(onFrame);
      };
      video.requestVideoFrameCallback(onFrame);
    }
    updateStage();
    if (playback === 'playing') frameRequest = requestAnimationFrame(tick);
    else autoplay();
  }

  video.addEventListener('loadedmetadata', validateLayout);
  for (const event of ['loadeddata', 'canplay', 'playing']) video.addEventListener(event, initializeFrame);
  // A paused seek can finish without another video-frame callback.
  video.addEventListener('seeked', () => {
    initializeFrame();
    clock();
  });
  video.addEventListener('ended', () => {
    if (current === 0 && playback === 'playing') visit(1);
  });
  video.addEventListener('error', () => fail('PREVENTION 원본 영상을 열 수 없습니다.'));
  for (const [first, mask] of masks) {
    mask.addEventListener('load', () => {
      if ((current === 0 ? timeline[decoded] : anchor).first === first) draw();
    }, { once: true });
  }
  for (const [first, mask] of groundMasks) {
    mask.addEventListener('load', () => {
      const active = current === 0 ? timeline[decoded] : anchor;
      if (active.first === first) {
        lastMap = '';
        draw();
      }
    }, { once: true });
  }
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible && playback === 'playing') stop('paused');
    autoplay();
  }, { threshold: .18 }).observe(get('screen'));
  motion.addEventListener('change', () => {
    if (!motion.matches) return;
    autoStart = false;
    if (playback === 'playing') stop('paused');
  });
  new ResizeObserver(draw).observe(canvas);
  // A user gesture can start the media when mobile preload is limited to metadata.
  play.disabled = false;
  if (video.error) fail('PREVENTION 원본 영상을 열 수 없습니다.');
  else if (validateLayout()) initializeFrame();
}

const hero = document.querySelector('[data-research-decision]');
if (hero) {
  const video = hero.querySelector('[data-decision-video]');
  loadPreventionReplay('prevention-lane-keeping', source => { video.src = source; })
    .then(replay => mount(hero, replay))
    .catch(() => {
      hero.querySelector('[data-decision-loading]').textContent = '같은 프레임의 PREVENTION 영상과 저장 결과를 불러오지 못했습니다.';
    });
}
