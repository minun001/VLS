import {
  cameraStages as stages, createTopview, drawSourceFrame, drawVerifiedLayers, hasSourceLayout, loadPreventionReplay, predictionTimes,
} from './research-prevention.mjs?v=4';

const motion = matchMedia('(prefers-reduced-motion: reduce)');

function mount(root, { scene, source, layout, timeline, masks, groundMasks }) {
  const get = name => root.querySelector('[data-compare-' + name + ']');
  const video = get('video');
  const canvas = get('canvas');
  const context = canvas.getContext('2d');
  const sourceFrame = document.createElement('canvas');
  sourceFrame.width = canvas.width = layout.width;
  sourceFrame.height = canvas.height = layout.height;
  const sourceContext = sourceFrame.getContext('2d');
  const toggle = get('switch');
  const auto = get('auto');
  const play = get('play');
  const slider = get('time');
  const loading = get('loading');
  const readout = get('readout');
  const legend = get('legend');
  const roiCount = get('roi-count');
  const description = get('description');
  const time = get('time-label');
  const views = get('views');
  const horizons = get('horizons');
  const roadLabel = get('road-label');
  const mapCount = get('map-count');
  const vehicleList = get('vehicles');
  const mapCanvas = get('map');
  const drawTopview = createTopview(mapCanvas, timeline, { integrated: true, groundMasks });
  const nativeClock = typeof video.requestVideoFrameCallback === 'function';
  const frameSeconds = 1 / layout.fps;

  let stageIndex = 0;
  let horizon = 5;
  let stageTime = 0;
  let frameTime = 0;
  let original = false;
  let automatic = !motion.matches;
  let stepping = false;
  let ready = false;
  let visible = false;
  let pendingPlay = !motion.matches;
  let lastTick = null;
  let animation = null;
  let lastRender = '';
  let lastTopview = '';
  let lastDecoded = null;
  let submitted = null;
  let focused = null;
  let vehicleFrame = null;
  let mapPoints = null;

  const isPlaying = () => nativeClock ? !video.paused : stepping;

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
  horizons.append(...horizonButtons);
  const stageButtons = stages.map(({ name }, index) => button(name, () => {
    pendingPlay = false;
    automatic = false;
    original = false;
    stageIndex = index;
    pausePlayback(true);
    updateStage();
    draw();
  }));
  get('stages').replaceChildren(...stageButtons);

  function updateStage() {
    const { key, name, detail, legend: entries } = stages[stageIndex];
    description.textContent = detail;
    canvas.setAttribute('aria-label', '동일 시각의 PREVENTION 장면 · ' + (original ? '원본 영상' : name));
    mapCanvas.setAttribute('aria-label', '같은 PREVENTION 프레임의 Top View · ' + name +
      (key === 'dtgca' ? ' · +' + horizon + '초' : ''));
    horizons.hidden = key !== 'dtgca';
    horizonButtons.forEach((control, index) => control.setAttribute('aria-pressed', String(horizon === predictionTimes[index])));
    const shown = original ? entries.filter(([shape]) => shape !== 'range') : entries;
    legend.replaceChildren(...shown.map(([shape, color, label]) => {
      const entry = document.createElement('li');
      const swatch = document.createElement('i');
      swatch.className = 'research-compare-swatch';
      swatch.dataset.shape = shape;
      swatch.style.setProperty('--swatch', color);
      swatch.setAttribute('aria-hidden', 'true');
      entry.append(swatch, label);
      return entry;
    }));
    legend.hidden = !shown.length;
    toggle.setAttribute('aria-checked', String(original));
    stageButtons.forEach((item, index) => item.setAttribute('aria-pressed', String(index === stageIndex)));
    root.dataset.compareView = original ? 'original' : 'method';
    root.dataset.compareStage = key;
    root.dataset.compareHorizon = key === 'dtgca' ? String(horizon) : '';
  }

  function draw() {
    if (!ready || lastDecoded === null) return;
    const frame = lastDecoded;
    const stage = stages[stageIndex];
    const key = [frame, stageIndex, original, horizon, focused].join('/');
    if (key === lastRender) return;
    lastRender = key;
    const record = timeline[frame];
    context.drawImage(sourceFrame, 0, 0);
    if (!original) drawVerifiedLayers(canvas, context, record, stage.key, horizon, masks.get(record.first), [], focused);
    const mapKey = [frame, stage.key, horizon, focused, mapCanvas.clientWidth].join('/');
    if (mapKey !== lastTopview) {
      lastTopview = mapKey;
      mapPoints = drawTopview(record, stage.key, horizon, focused);
    }

    const mapNodes = record.topview.actors.filter(actor => actor.xy).length;
    const mapped = 'TKG 좌표 ' + mapNodes + ' / ROI ' + record.actors.length + '대';
    if (stage.key === 'dtgca') {
      const projectionCount = record.actors.filter(actor => actor.path.some(point => point?.time === horizon)).length;
      const forecastCount = record.topview.actors.filter(actor => actor.forecast.some(point => point.time === horizon)).length;
      roadLabel.textContent = original ? '원본' : '+' + horizon + '초 투영 ' + projectionCount + '대';
      mapCount.textContent = mapped + ' · 예측 ' + forecastCount + '대';
    } else {
      roadLabel.textContent = original ? '원본' : '';
      mapCount.textContent = mapped;
    }
    roiCount.hidden = original || !stage.showRoiCount;
    roiCount.textContent = 'ROI 포함 ' + record.actors.length + '대';
    slider.value = String(frame);
    time.value = (frame / layout.fps).toFixed(1) + '초';
    root.dataset.compareFrame = String(frame);
    root.dataset.compareFocus = focused ?? '';
    drawVehicleChoices(record);
  }

  function drawVehicleChoices(record) {
    if (vehicleFrame !== record.first) {
      vehicleFrame = record.first;
      vehicleList.replaceChildren(...record.topview.actors.flatMap((actor, index) => {
        if (!actor.xy) return [];
        const control = button(actor.name + ' · ' + actor.xy[0].toFixed(1), () => focusVehicle(index));
        control.style.setProperty('--vehicle-color', actor.color);
        control.dataset.vehicle = String(index);
        control.title = '전방 거리 ' + actor.xy[0].toFixed(1) + ' model-m';
        return [control];
      }));
    }
    for (const control of vehicleList.children) {
      control.setAttribute('aria-pressed', String(Number(control.dataset.vehicle) === focused));
    }
  }

  function focusVehicle(index) {
    if (lastDecoded === null || (index === null && focused === null)) return;
    if (index !== null && !timeline[lastDecoded].topview.actors[index]?.xy) return;
    pendingPlay = false;
    automatic = false;
    pausePlayback(true);
    focused = index === focused ? null : index;
    if (focused !== null) original = false;
    updateStage();
    draw();
  }

  function canvasPointer(event, target) {
    const { left, top, width, height } = target.getBoundingClientRect();
    return [(event.clientX - left) / width, (event.clientY - top) / height];
  }

  canvas.addEventListener('click', event => {
    if (lastDecoded === null) return;
    const [x, y] = canvasPointer(event, canvas);
    const record = timeline[lastDecoded];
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
    focusVehicle(target);
  });

  mapCanvas.addEventListener('click', event => {
    if (!mapPoints) return;
    const [x, y] = canvasPointer(event, mapCanvas);
    let distance = 14;
    let target = null;
    for (const points of [mapPoints.positions, mapPoints.futurePositions]) {
      for (const [index, point] of points.entries()) {
        if (!point) continue;
        const offset = Math.hypot((point[0] / mapCanvas.width - x) * mapCanvas.clientWidth,
          (point[1] / mapCanvas.height - y) * mapCanvas.clientHeight);
        if (offset < distance) {
          target = index;
          distance = offset;
        }
      }
    }
    focusVehicle(target);
  });

  function acceptFrame(frame) {
    if (!ready || video.readyState < 2 || video.seeking || (submitted !== null && frame !== submitted)) return;
    submitted = null;
    if (frame === lastDecoded) return;
    lastDecoded = frame;
    focused = null;
    drawSourceFrame(video, sourceFrame, sourceContext, layout);
    draw();
  }

  function acceptSeekedFrame() {
    const frame = Math.min(layout.frameCount - 1, Math.floor(video.currentTime * layout.fps + .025));
    acceptFrame(frame);
  }

  function seekFrame(frame) {
    // Seek inside the encoded frame interval. The bundle and clip have matching constant frame rates.
    const target = (frame + .2) * frameSeconds;
    if (!video.seeking && lastDecoded === frame && Math.abs(video.currentTime - target) < .001) return;
    submitted = frame;
    video.currentTime = target;
  }

  function tick(now) {
    animation = null;
    const elapsed = lastTick === null ? 0 : Math.min((now - lastTick) / 1000, .1);
    lastTick = now;
    if (automatic) {
      stageTime += elapsed;
      const duration = stages[stageIndex].key === 'dtgca' ? 3.4 : 1.8;
      if (stageTime >= duration) {
        stageTime -= duration;
        stageIndex = (stageIndex + 1) % stages.length;
        updateStage();
        draw();
      }
    }
    if (stepping && lastDecoded !== null) {
      frameTime = Math.min(frameTime + elapsed, 2 * frameSeconds);
      if (!video.seeking && frameTime >= frameSeconds) {
        frameTime -= frameSeconds;
        seekFrame((lastDecoded + 1) % layout.frameCount);
      }
    }
    schedule();
  }

  function schedule() {
    if (animation === null && visible && ready && (automatic || stepping)) {
      animation = requestAnimationFrame(tick);
    }
  }

  function updatePlayback() {
    play.textContent = isPlaying() ? '영상 일시정지' : '영상 재생';
    auto.setAttribute('aria-pressed', String(automatic));
    if (animation !== null) cancelAnimationFrame(animation);
    animation = null;
    lastTick = null;
    schedule();
  }

  function pausePlayback(freeze = false) {
    stepping = false;
    video.pause();
    if (freeze && lastDecoded !== null && video.seeking) seekFrame(lastDecoded);
    updatePlayback();
  }

  function playClip() {
    if (focused !== null) {
      focused = null;
      draw();
    }
    if (nativeClock) {
      submitted = null;
      video.play().catch(updatePlayback);
    } else {
      // Advance the Road image and graph only after each frame seek has completed.
      stepping = true;
      frameTime = 0;
      updatePlayback();
    }
  }

  function playWhenVisible() {
    if (ready && visible && pendingPlay) {
      pendingPlay = false;
      playClip();
    }
  }

  toggle.addEventListener('click', () => {
    pendingPlay = false;
    pausePlayback(true);
    original = !original;
    updateStage();
    draw();
  });
  auto.addEventListener('click', () => {
    automatic = !automatic;
    if (automatic) stageTime = 0;
    updatePlayback();
  });
  play.addEventListener('click', () => {
    if (isPlaying()) pausePlayback(true);
    else playClip();
  });
  slider.addEventListener('input', () => {
    const frame = Number(slider.value);
    pausePlayback();
    seekFrame(frame);
  });

  function fail(message) {
    ready = false;
    pendingPlay = false;
    pausePlayback();
    toggle.disabled = true;
    play.disabled = true;
    slider.disabled = true;
    readout.hidden = true;
    get('map-panel').hidden = true;
    views.dataset.dual = 'false';
    loading.textContent = message;
    loading.hidden = false;
  }
  video.addEventListener('loadedmetadata', () => {
    if (!hasSourceLayout(video, layout)) {
      fail('비교 영상의 프레임 형식이 분석 자료와 일치하지 않습니다.');
      return;
    }
    ready = true;
    slider.max = String(layout.frameCount - 1);
    if (nativeClock) {
      const onFrame = (_now, metadata) => {
        const frame = Math.min(layout.frameCount - 1, Math.round(metadata.mediaTime * layout.fps));
        if (!video.paused || submitted === frame || lastDecoded === null) acceptFrame(frame);
        if (ready) video.requestVideoFrameCallback(onFrame);
      };
      video.requestVideoFrameCallback(onFrame);
    }
  });
  video.addEventListener('loadeddata', () => {
    if (!ready) return;
    acceptSeekedFrame();
    loading.hidden = true;
    readout.hidden = false;
    get('map-panel').hidden = false;
    views.dataset.dual = 'true';
    play.disabled = false;
    slider.disabled = false;
    toggle.disabled = false;
    updatePlayback();
    playWhenVisible();
  });
  for (const event of ['play', 'pause']) video.addEventListener(event, updatePlayback);
  video.addEventListener('seeked', acceptSeekedFrame);
  video.addEventListener('error', () => fail('비교 영상을 열 수 없습니다.'));
  motion.addEventListener('change', () => {
    if (!motion.matches) return;
    pendingPlay = false;
    automatic = false;
    pausePlayback(true);
  });
  for (const mask of masks.values()) {
    if (!mask.complete) mask.addEventListener('load', () => {
      lastRender = '';
      draw();
    }, { once: true });
  }
  for (const [first, mask] of groundMasks) {
    if (!mask.complete) mask.addEventListener('load', () => {
      if (lastDecoded === null || timeline[lastDecoded].first !== first) return;
      lastRender = '';
      lastTopview = '';
      draw();
    }, { once: true });
  }

  root.hidden = false;
  root.dataset.compareScene = scene.id;
  updateStage();
  updatePlayback();
  new ResizeObserver(() => {
    lastRender = '';
    draw();
  }).observe(canvas);
  const observer = new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    if (!visible && isPlaying()) {
      pendingPlay = true;
      pausePlayback();
    }
    updatePlayback();
    playWhenVisible();
  }, { threshold: .12 });
  observer.observe(views);
  if (location.hash === '#prevention-compare') root.scrollIntoView();
  video.src = source;
}

const comparison = document.querySelector('[data-prevention-compare]');
if (comparison) loadPreventionReplay('prevention-gap-change').then(replay => mount(comparison, replay)).catch(() => {
  comparison.hidden = false;
  comparison.querySelector('[data-compare-loading]').textContent = '영상과 일치하는 PREVENTION 분석 자료를 불러오지 못했습니다.';
});
