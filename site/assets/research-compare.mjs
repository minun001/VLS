import {
  cameraStages as stages, createTopview, drawSourceFrame, drawVerifiedLayers, hasSourceLayout, loadPreventionReplay, predictionTimes,
} from './research-prevention.mjs?v=2';

const stageSeconds = 1.8;
const motion = matchMedia('(prefers-reduced-motion: reduce)');

function mount(root, { scene, source, layout, timeline, masks }) {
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
  const horizons = get('horizons');
  const mapCanvas = get('map');
  const mapCount = get('map-count');
  const drawTopview = createTopview(mapCanvas, timeline);
  const keepsDecodedClock = 'requestVideoFrameCallback' in video;

  let stageIndex = 0;
  let horizon = 5;
  let stageTime = 0;
  let original = false;
  let automatic = !motion.matches;
  let ready = false;
  let visible = false;
  let pendingPlay = !motion.matches;
  let lastTick = null;
  let animation = null;
  let lastRender = '';
  let lastDecoded = 0;
  let submitted = null;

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
    automatic = false;
    original = false;
    stageIndex = index;
    video.pause();
    updateStage();
    updatePlayback();
    draw();
  }));
  get('stages').replaceChildren(...stageButtons);

  function updateStage() {
    const { key, name, detail, legend: entries } = stages[stageIndex];
    description.textContent = detail;
    description.hidden = original;
    indicator.hidden = !original;
    canvas.setAttribute('aria-label', '동일 시각의 PREVENTION 장면 · ' + (original ? '원본 영상' : name));
    mapCanvas.setAttribute('aria-label', '같은 PREVENTION 프레임의 탑뷰 · ' + name +
      (key === 'dtgca' ? ' · +' + horizon + '초' : ''));
    updateViews();
    legend.hidden = original;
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
    stageButtons.forEach((item, index) => item.setAttribute('aria-pressed', String(!original && index === stageIndex)));
    root.dataset.compareView = original ? 'original' : 'method';
    root.dataset.compareStage = String(stageIndex);
  }

  function updateViews() {
    const dual = !original && (keepsDecodedClock || video.paused);
    get('map-panel').hidden = !dual;
    get('views').dataset.dual = String(dual);
  }

  function draw() {
    if (!ready || video.readyState < 2 || video.seeking) return;
    if (submitted !== null && lastDecoded !== submitted && keepsDecodedClock) return;
    const { fps, frameCount } = layout;
    const frame = keepsDecodedClock ? lastDecoded : Math.min(frameCount - 1, Math.floor(video.currentTime * fps + .025));
    const key = [frame, stageIndex, original, horizon].join('/');
    if (key === lastRender) return;
    lastRender = key;
    const record = timeline[frame];
    drawSourceFrame(video, canvas, context, layout);
    if (!original && (keepsDecodedClock || video.paused)) {
      drawVerifiedLayers(canvas, context, record, stages[stageIndex].key, horizon, masks.get(record.first));
      drawTopview(record, stages[stageIndex].key, horizon);
      mapCount.textContent = '유효 ' + record.topview.actors.filter(actor => actor.xy).length + ' / ROI ' + record.actors.length + '대';
    }
    roiCount.hidden = original || !stages[stageIndex].showRoiCount;
    roiCount.textContent = 'ROI 포함 ' + record.actors.length + '대';
    slider.value = String(frame);
    time.value = (frame / fps).toFixed(1) + '초';
    root.dataset.compareFrame = String(frame);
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
    updateViews();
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
    } else video.pause();
  });
  slider.addEventListener('input', () => {
    video.pause();
    submitted = Number(slider.value);
    video.currentTime = (submitted + .2) / layout.fps;
  });

  function fail(message) {
    ready = false;
    pendingPlay = false;
    toggle.disabled = true;
    play.disabled = true;
    slider.disabled = true;
    readout.hidden = true;
    loading.textContent = message;
    loading.hidden = false;
    updatePlayback();
  }
  video.addEventListener('loadedmetadata', () => {
    if (!hasSourceLayout(video, layout)) {
      fail('비교 영상의 프레임 형식이 분석 자료와 일치하지 않습니다.');
      return;
    }
    canvas.width = layout.width;
    canvas.height = layout.height;
    ready = true;
    slider.max = String(layout.frameCount - 1);
    if (keepsDecodedClock) {
      const onFrame = (_now, metadata) => {
        lastDecoded = Math.min(layout.frameCount - 1, Math.round(metadata.mediaTime * layout.fps));
        draw();
        if (ready) video.requestVideoFrameCallback(onFrame);
      };
      video.requestVideoFrameCallback(onFrame);
    }
  });
  video.addEventListener('loadeddata', () => {
    if (!ready) return;
    loading.hidden = true;
    readout.hidden = false;
    play.disabled = false;
    slider.disabled = false;
    toggle.disabled = false;
    updatePlayback();
    playWhenVisible();
    draw();
  });
  for (const event of ['play', 'pause']) video.addEventListener(event, updatePlayback);
  video.addEventListener('seeked', draw);
  video.addEventListener('error', () => fail('비교 영상을 열 수 없습니다.'));
  motion.addEventListener('change', () => {
    if (!motion.matches) return;
    pendingPlay = false;
    automatic = false;
    video.pause();
    updatePlayback();
  });
  for (const mask of masks.values()) {
    if (!mask.complete) mask.addEventListener('load', () => {
      lastRender = '';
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
    if (!visible && !video.paused) {
      pendingPlay = true;
      video.pause();
    }
    updatePlayback();
    playWhenVisible();
  }, { threshold: .12 });
  observer.observe(canvas);
  video.src = source;
}

const comparison = document.querySelector('[data-prevention-compare]');
if (comparison) loadPreventionReplay('prevention-gap-change').then(replay => mount(comparison, replay)).catch(() => {
  comparison.hidden = false;
  comparison.querySelector('[data-compare-loading]').textContent = '영상과 일치하는 PREVENTION 분석 자료를 불러오지 못했습니다.';
});
