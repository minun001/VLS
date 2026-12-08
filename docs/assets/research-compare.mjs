import { publicMedia, publicStudyScenes } from './site.js';

// The approved comparison clips contain vertically stacked, synchronized panels.
// Panel 0 is the source frame. Applied panels use the order listed below.
const stages = [
  ['차량 추적', '같은 프레임에서 검출된 차량 위치를 표시합니다.'],
  ['관측 TKG', '같은 시각에 관측한 자차와 주변 차량의 관계를 연결합니다.'],
  ['DTGCA 궤적', '검증된 미래 위치를 표시합니다. 전방 투영은 좌표가 있는 구간에 표시합니다.'],
  ['예측 TKG', '같은 미래 시각에 예측한 두 차량의 위치와 관계를 연결합니다.'],
  ['자차 대응', '저장된 대응 상태와 그 상태에 연결된 주변 차량을 표시합니다.'],
];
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
  const indicator = get('indicator');
  const title = get('title');
  const description = get('description');
  const time = get('time-label');
  const source = get('source');

  const requested = new URLSearchParams(location.search).get('compare');
  let sceneIndex = Math.max(0, scenes.findIndex(scene => scene.id === requested));
  let stageIndex = 0;
  let stageTime = 0;
  let original = false;
  let automatic = !motion.matches;
  let ready = false;
  let visible = false;
  let pendingPlay = !motion.matches;
  let panelHeight = 0;
  let lastTick = null;
  let animation = null;

  function button(text, listener) {
    const item = document.createElement('button');
    item.type = 'button';
    item.textContent = text;
    item.addEventListener('click', listener);
    return item;
  }

  const sceneButtons = scenes.map((scene, index) => button(scene.label, () => loadScene(index)));
  const stageButtons = stages.map(([label], index) => button(label, () => {
    automatic = false;
    original = false;
    video.pause();
    stageIndex = index;
    updateStage();
    updatePlayback();
    draw();
  }));
  get('scenes').append(...sceneButtons);
  get('stages').append(...stageButtons);

  function updateStage() {
    const [name, detail] = stages[stageIndex];
    title.textContent = original ? '원본 영상' : name;
    description.textContent = original ? '적용 결과로 돌아가면 이 프레임에 현재 단계를 표시합니다.' : detail;
    indicator.textContent = original ? '원본' : name;
    toggle.setAttribute('aria-checked', String(original));
    stageButtons.forEach((item, index) => item.setAttribute('aria-pressed', String(index === stageIndex)));
    root.dataset.compareView = original ? 'original' : 'method';
    root.dataset.compareStage = String(stageIndex);
  }

  function draw() {
    if (!ready || video.readyState < 2 || video.seeking) return;
    const panel = original ? 0 : stageIndex + 1;
    context.drawImage(video, 0, panel * panelHeight, video.videoWidth, panelHeight, 0, 0, canvas.width, canvas.height);
    const fps = scenes[sceneIndex].fps;
    const frame = Math.min(Number(slider.max), Math.floor(video.currentTime * fps + .025));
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
    source.textContent = scenes[index].label + ' · INVETT Research Group, Universidad de Alcalá';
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
    panelHeight = video.videoHeight / (stages.length + 1);
    if (!Number.isInteger(panelHeight) || video.videoWidth * 5 !== panelHeight * 16 || !Number.isFinite(video.duration)) {
      loading.textContent = '비교 영상의 프레임 형식을 확인할 수 없습니다.';
      return;
    }
    ready = true;
    play.disabled = false;
    slider.disabled = false;
    slider.max = String(Math.max(0, Math.round(video.duration * scenes[sceneIndex].fps) - 1));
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
