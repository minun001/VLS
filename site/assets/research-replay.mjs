import { drawGraph, drawInteraction, drawRoad, frameAt, illustrationScenes } from './visualization.mjs';

const stages = [
  { label: '원본', method: 'Original RGB', layer: 'original',
    title: '전방 도로 장면', description: '같은 카메라 구도에서 처리 전의 차량과 도로를 확인합니다.' },
  { label: '차량 추적', method: 'Traffic Perception', layer: 'tracking',
    title: '차량의 위치와 이동 이력을 연결합니다', description: '상자는 현재 위치, 이어지는 점은 같은 차량의 최근 이동을 보여줍니다.',
    legend: [['차량', '#8ed4ff'], ['관측 이력', '#61d4c6']] },
  { label: '의미 분할', method: 'Semantic Segmentation', layer: 'segmentation',
    title: '도로와 차량을 색으로 구분합니다', description: '동일한 장면의 픽셀을 도로, 차량, 하늘과 주변 배경 영역으로 보여줍니다.',
    legend: [['도로', '#34b9a9'], ['차량', '#d094ff'], ['하늘', '#88bdeb'], ['주변 배경', '#b58258']] },
  { label: '도로 ROI', method: 'Road ROI', layer: 'roi',
    title: '관측을 해석할 도로 영역을 표시합니다', description: '도로 경계와 영역 바깥의 배경을 구분해 차량의 도로 소속을 판단할 근거를 만듭니다.',
    legend: [['도로 관심 영역', '#3cdaa0']] },
  { label: '차선·차로', method: 'Lane Boundaries & Candidates', layer: 'lanes',
    title: '차선 경계와 차로 후보를 배치합니다', description: '도로 영역 안에서 차로 경계를 표시하고 자차가 있는 차로를 강조합니다.',
    legend: [['차선 경계와 차로 후보', '#f1c55d']] },
  { label: '깊이 지도', method: 'Depth Representation', layer: 'depth',
    title: '가까운 표면과 먼 표면을 구분합니다', description: '장면의 상대 깊이를 색으로 표현합니다. 따뜻한 색은 가까운 곳, 차가운 색은 먼 곳을 나타냅니다.',
    legend: [['가까움', '#f6aa54'], ['중간', '#917fc8'], ['멀어짐', '#4d91ad']] },
  { label: '관측 TKG', method: 'Observation TKG', layer: 'spatial', graphMode: 'observation',
    title: '같은 시각의 차량이 관계로 연결됩니다', description: '관측한 자차와 주변 차량, 상호작용하는 차량쌍을 연결합니다.',
    legend: [['자차–주변 차량', '#8ed4ff'], ['차량쌍 관측 관계', '#61d4c6']] },
  { label: '궤적·기동', method: 'DTGCA Future Prediction', layer: 'forecast', showHorizons: true,
    title: '주변 차량의 미래 위치와 기동을 살핍니다', description: '미래 궤적을 보라색으로 표시하고, +1초·+3초·+5초 지점을 함께 비교합니다.',
    legend: [['미래 궤적과 시점', '#c6a5ee']] },
  { label: '예측 TKG', method: 'Prediction TKG', layer: 'prediction', graphMode: 'prediction',
    title: '예측 위치에서 차량 관계를 다시 연결합니다', description: '같은 미래 시각에 놓인 두 차량의 위치와 간격을 관측 관계와 대조합니다.',
    legend: [['미래 차량쌍 관계', '#8ed4ff'], ['미래 궤적', '#c6a5ee']] },
  { label: '언어 해석', method: 'Vision-Language Understanding', layer: 'evidence', graphMode: 'evidence',
    title: '해석에 쓰이는 차량과 출처를 강조합니다', description: '전방 장면에서 선택한 차량을 관측·예측 관계와 연결합니다.',
    legend: [['해석 근거에 연결된 차량·관계', '#f6cb77']] },
  { label: '자차 대응', method: 'Driving Advisory', layer: 'intelligence', graphMode: 'evidence',
    title: '자차 대응과 적용 조건을 함께 확인합니다', description: '관련 차량을 강조하고, 근거가 부족한 경우 대응을 보류하는 상태를 표시합니다.',
    legend: [['대응에 참고하는 차량·경로', '#f6cb77']] },
];

const groups = [['전방 인식과 공간', 0, 6], ['관측과 예측', 6, 9], ['해석과 대응', 9, 11]];
const replayCases = [['surrounding-cut-in', '주변 차량 차로 변경'], ['closing-gap', '차량 간격 변화']];
const stageSeconds = 1.65;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');

function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

function choice(label, callback) {
  const button = element('button', label);
  button.type = 'button';
  button.addEventListener('click', callback);
  return button;
}

function setup(root, catalogue) {
  const get = name => root.querySelector('[data-replay-' + name + ']');
  const scenes = replayCases.map(([id, label]) => ({ label, data: catalogue.find(scene => scene.id === id) }));
  if (scenes.some(scene => !scene.data)) throw new Error('시연에 필요한 교통 장면을 읽을 수 없습니다.');

  const road = get('road');
  const stageList = get('steps');
  const sceneList = get('scenes');
  const seek = get('time');
  const play = get('play');
  const details = get('details');
  const timeLabel = get('time-label');
  const scenarioLabel = get('scenario');
  const heading = get('heading');
  const method = get('method');
  const description = get('description');
  const legend = get('legend');
  const recordFields = new Map();

  for (const title of ['기준 장면', '관측 간격', '+3초 간격', '대응 조건']) {
    const value = element('dd', '—');
    get('record').append(element('dt', title), value);
    recordFields.set(title, value);
  }

  let sceneIndex = 0;
  let stageIndex = 0;
  let sceneTime = 0;
  let stageTime = 0;
  let playing = !reducedMotion.matches;
  let inView = false;
  let lastTick = null;
  let loopId = null;
  let lastDraw = '';
  let seeking = false;

  const scene = () => scenes[sceneIndex].data;
  const stage = () => stages[stageIndex];
  const sceneButtons = scenes.map(({ label }, index) => choice(label, () => selectScene(index)));
  const stageButtons = stages.map(({ label }, index) => choice(label, () => selectStage(index)));

  sceneList.append(...sceneButtons);
  for (const [title, first, last] of groups) {
    const group = document.createElement('fieldset');
    const buttons = document.createElement('div');
    buttons.append(...stageButtons.slice(first, last));
    group.append(element('legend', title), buttons);
    stageList.append(group);
  }

  function updateControls() {
    play.textContent = playing ? '일시정지' : '전체 흐름 재생';
    get('caption').setAttribute('aria-live', playing ? 'off' : 'polite');
  }

  function updateStage() {
    const selection = stage();
    method.textContent = selection.method;
    heading.textContent = selection.title;
    description.textContent = selection.description;
    legend.replaceChildren(...(selection.legend ?? []).map(([label, color]) => {
      const item = element('li', label);
      item.style.setProperty('--legend-color', color);
      return item;
    }));
    legend.hidden = !selection.legend;
    stageButtons.forEach((button, index) => button.setAttribute('aria-pressed', String(index === stageIndex)));
    root.dataset.activeStage = selection.layer;
  }

  function updateScene() {
    scenarioLabel.textContent = scenes[sceneIndex].label;
    seek.max = String(scene().duration - 1 / scene().fps);
    sceneButtons.forEach((button, index) => button.setAttribute('aria-pressed', String(index === sceneIndex)));
    root.dataset.activeScene = scene().id;
  }

  function updateReadout(record) {
    const time = record.time.toFixed(1) + '초';
    timeLabel.value = time;
    if (!seeking) seek.value = String(sceneTime);
    if (['evidence', 'intelligence'].includes(stage().layer)) description.textContent = record.event.detail;
    if (!details.open) return;
    const { observation, forecast, pair } = record.interaction;
    const distance = (sample) => sample ? sample.value.toFixed(1) + ' model-m' : '—';
    recordFields.get('기준 장면').textContent = scenes[sceneIndex].label + ' · ' + time;
    recordFields.get('관측 간격').textContent = pair.join('–') + ' · ' + distance(observation.at(-1));
    recordFields.get('+3초 간격').textContent = pair.join('–') + ' · ' + distance(forecast.find(sample => sample.offset === 3));
    recordFields.get('대응 조건').textContent = record.event.conditions || record.event.title;
    drawGraph(get('graph'), record, { layer: stageIndex > 6 ? 'prediction' : 'spatial', graphMode: stage().graphMode });
    drawInteraction(get('gap'), record);
  }

  function draw(force = false) {
    const index = Math.floor(sceneTime * scene().fps + 0.0001);
    const key = sceneIndex + '/' + stageIndex + '/' + index;
    if (key === lastDraw && !force) return;
    lastDraw = key;
    const record = frameAt(scene(), index, { trackHistory: stage().layer === 'tracking' });
    drawRoad(road, record, stage());
    updateReadout(record);
  }

  function tick(now) {
    loopId = null;
    if (!playing || !inView) return;
    const elapsed = lastTick === null ? 0 : Math.min((now - lastTick) / 1000, .1);
    lastTick = now;
    if (!seeking) sceneTime = (sceneTime + elapsed * .82) % scene().duration;
    stageTime += elapsed;
    if (stageTime >= stageSeconds) {
      stageIndex = (stageIndex + 1) % stages.length;
      stageTime -= stageSeconds;
      updateStage();
    }
    draw();
    loopId = requestAnimationFrame(tick);
  }

  function updatePlayback() {
    updateControls();
    if (loopId !== null) cancelAnimationFrame(loopId);
    loopId = null;
    lastTick = null;
    if (playing && inView) loopId = requestAnimationFrame(tick);
  }

  function selectStage(index) {
    playing = false;
    stageIndex = index;
    stageTime = 0;
    updateStage();
    updatePlayback();
    draw(true);
  }

  function selectScene(index) {
    if (sceneIndex === index) return;
    sceneIndex = index;
    stageIndex = 0;
    sceneTime = 0;
    stageTime = 0;
    updateScene();
    updateStage();
    draw(true);
  }

  play.addEventListener('click', () => {
    playing = !playing;
    updatePlayback();
  });
  seek.addEventListener('input', () => {
    seeking = true;
    sceneTime = Number(seek.value);
    draw(true);
  });
  seek.addEventListener('change', () => { seeking = false; });
  seek.addEventListener('blur', () => { seeking = false; });
  details.addEventListener('toggle', () => {
    get('plots').hidden = !details.open;
    draw(true);
  });
  reducedMotion.addEventListener('change', () => {
    if (reducedMotion.matches) playing = false;
    updatePlayback();
  });

  get('source').textContent = 'VLS 자체 제작 시연 · 방법론 표시 예시';
  get('poster').hidden = true;
  for (const part of [road, sceneList, stageList, get('controls'), details]) part.hidden = false;
  updateScene();
  updateStage();
  updateControls();
  draw(true);

  const observer = new IntersectionObserver(([entry]) => {
    inView = entry.isIntersecting;
    updatePlayback();
  }, { rootMargin: '0px', threshold: .1 });
  observer.observe(road);
}

const replay = document.querySelector('[data-research-replay]');
if (replay) {
  fetch(new URL('../data/illustration.json', import.meta.url), { credentials: 'omit' })
    .then(response => {
      if (!response.ok) throw new Error('교통 장면을 찾을 수 없습니다.');
      return response.json();
    })
    .then(source => setup(replay, illustrationScenes(source)))
    .catch(() => {
      replay.querySelector('[data-replay-description]').textContent = '전방 관측의 대표 이미지를 표시합니다. 장면 재생을 위해 페이지를 다시 불러올 수 있습니다.';
    });
}
