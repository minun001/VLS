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
const stageSeconds = 1.8;
const motion = matchMedia('(prefers-reduced-motion: reduce)');

function mount(root, catalogue) {
  const scenes = catalogue.flatMap(scene => {
    const source = publicMedia(scene.assets.find(asset => asset.scope === 'frame_comparison_video'), 'video');
    return source && Number.isFinite(scene.fps) && scene.fps > 0 ? [{ ...scene, source }] : [];
  });
  if (!scenes.length) return;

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

  const requested = new URLSearchParams(location.search).get('compare');
  let sceneIndex = Math.max(0, scenes.findIndex(scene => scene.id === requested));
  let stageIndex = 0;
  let stageTime = 0;
  let original = false;
  let automatic = !motion.matches;
  let ready = false;
  let visible = false;
  let pendingPlay = !motion.matches;
  let panelWidth = 0;
  let panelHeight = 0;
  let lastTick = null;
  let animation = null;
  let lastRender = '';
  let stageButtons = [];

  function layout() {
    return scenes[sceneIndex].comparison_layout === 'perception_grid' ? perceptionGrid : legacy;
  }

  function button(text, listener) {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = text;
    item.addEventListener('click', listener);
    return item;
  }

  const sceneButtons = scenes.map((scene, index) => button(scene.label, () => loadScene(index)));
  get('scenes').append(...sceneButtons);

  function setStageButtons() {
    stageButtons = layout().stages.map(({ name }, index) => button(name, () => {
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
    const { name, detail, legend: entries = [] } = layout().stages[stageIndex];
    const label = original ? '원본 영상' : name;
    description.textContent = detail;
    description.hidden = original;
    indicator.hidden = !original;
    readout.hidden = !original && !entries.length;
    canvas.setAttribute('aria-label', '동일 시각의 PREVENTION 장면 · ' + label);
    legend.hidden = original || !entries.length;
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
    const { columns } = layout();
    const x = panel % columns * panelWidth;
    const y = Math.floor(panel / columns) * panelHeight;
    context.drawImage(video, x, y, panelWidth, panelHeight, 0, 0, target.width, target.height);
  }

  function showFrame(frame) {
    const { fps, comparison_first_frame: firstFrame } = scenes[sceneIndex];
    const elapsed = (frame / fps).toFixed(1) + '초';
    slider.value = String(frame);
    time.value = Number.isSafeInteger(firstFrame) ? elapsed + ' · F' + (firstFrame + frame) : elapsed;
    root.dataset.compareFrame = String(frame);
  }

  function draw() {
    if (!ready || video.readyState < 2 || video.seeking) return;
    const { fps, comparison_roi_frames: roiFrames } = scenes[sceneIndex];
    const stages = layout().stages;
    const panel = original ? 0 : stageIndex + 1;
    const frame = Math.min(Number(slider.max), Math.floor(video.currentTime * fps + .025));
    const key = frame + '/' + panel;
    if (key === lastRender) return;
    lastRender = key;
    const evidence = roiFrames?.[frame];
    const showCount = !original && stages[stageIndex].showRoiCount && Number.isSafeInteger(evidence?.vehicle_count);
    roiCount.hidden = !showCount;
    roiCount.textContent = showCount ? 'ROI 포함 ' + evidence.vehicle_count + '대' : '';
    structure.hidden = original || !stages[stageIndex].showGraph || evidence?.selected_graph !== true;
    drawPanel(canvas, context, panel);
    if (!structure.hidden) drawPanel(graphCanvas, graphContext, layout().graph);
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
        stageIndex = (stageIndex + 1) % layout().stages.length;
        updateStage();
        draw();
      }
    }
    if (!video.paused) draw();
    schedule();
  }

  function schedule() {
    if (animation === null && visible && ready && (automatic || !video.paused)) animation = requestAnimationFrame(tick);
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

  function loadScene(index) {
    const resume = !video.paused || pendingPlay;
    video.pause();
    ready = false;
    pendingPlay = resume;
    sceneIndex = index;
    stageIndex = 0;
    stageTime = 0;
    lastRender = '';
    setStageButtons();
    credit.hidden = layout() !== legacy;
    sceneButtons.forEach((item, candidate) => item.setAttribute('aria-pressed', String(candidate === index)));
    root.dataset.compareScene = scenes[index].id;
    root.removeAttribute('data-compare-frame');
    loading.textContent = '비교 영상을 불러오는 중입니다.';
    loading.hidden = false;
    toggle.disabled = true;
    play.disabled = true;
    slider.disabled = true;
    slider.value = '0';
    time.value = '0.0초';
    context.clearRect(0, 0, canvas.width, canvas.height);
    roiCount.hidden = true;
    structure.hidden = true;
    updateStage();
    updatePlayback();
    video.src = scenes[index].source;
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
    if (video.paused) video.play().catch(updatePlayback);
    else video.pause();
  });
  slider.addEventListener('input', () => {
    video.pause();
    video.currentTime = (Number(slider.value) + .2) / scenes[sceneIndex].fps;
  });
  video.addEventListener('loadedmetadata', () => {
    const { columns, rows } = layout();
    const { fps, comparison_roi_frames: roiFrames } = scenes[sceneIndex];
    const frames = Math.round(video.duration * fps);
    panelWidth = video.videoWidth / columns;
    panelHeight = video.videoHeight / rows;
    if (!Number.isInteger(panelWidth) || !Number.isInteger(panelHeight) || panelWidth * 5 !== panelHeight * 16 ||
        !Number.isFinite(frames) || frames < 1 || (roiFrames && roiFrames.length !== frames)) {
      loading.textContent = '비교 영상의 프레임 형식을 확인할 수 없습니다.';
      return;
    }
    for (const target of [canvas, graphCanvas]) {
      target.width = panelWidth;
      target.height = panelHeight;
      target.getContext('2d').imageSmoothingQuality = 'high';
    }
    ready = true;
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
  loadScene(sceneIndex);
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
