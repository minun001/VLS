const stages = ['original', 'prediction', 'intelligence'];
export const technologySteps = ['perceive', 'represent', 'predict', 'understand', 'decide', 'explain'];

export const media = {
  hero: {
    poster: 'assets/road-example.webp',
    video: 'assets/road-example.webm',
    title: '도로 위 미래 교통',
    durationSeconds: 9.978227,
  },
  film: {
    poster: 'assets/driving-intelligence-example.webp',
    video: 'assets/driving-intelligence-example.mp4',
    title: '세 단계의 주행 판단',
    durationSeconds: 20.5196,
    chapters: [[0, 'Original'], [2.52, 'Prediction'], [5.03, 'Full VLS'],
      [7.55, '가속'], [10.15, '감속'], [12.75, '좌측 기동'], [15.35, '우측 기동'], [17.94, '보류']],
  },
  graph: 'assets/graph-example.webp',
};

export const illustrationMedia = new Map([
  [media.hero.poster, { scene: media.hero.title, stage: 'intelligence', resolution: [1280, 720] }],
  [media.hero.video, { scene: media.hero.title, stages: ['intelligence'], resolution: [1280, 720], durationSeconds: media.hero.durationSeconds }],
  [media.graph, { scene: '시공간 교통관계', stage: 'prediction', resolution: [950, 600] }],
  [media.film.poster, { scene: media.film.title, stage: 'intelligence', resolution: [1600, 900] }],
  [media.film.video, { scene: media.film.title, stages, resolution: [1600, 900], durationSeconds: media.film.durationSeconds }],
  ...technologySteps.map(step => ['assets/flow-' + step + '.webp', {
    scene: 'VLS 기술 흐름', step, resolution: [1280, 720],
  }]),
]);

export const scenarioFilters = [
  ['all', '모든 상황'],
  ['normal', '일반 주행'],
  ['accelerate', '가속 고려'],
  ['keep', '차로 유지'],
  ['decelerate', '감속 고려'],
  ['left', '좌측 변경 고려'],
  ['right', '우측 변경 고려'],
  ['cutin', '주변 차량 진입'],
  ['interaction', '차량 상호작용'],
  ['curve', '곡선 도로'],
  ['abstain', '불확실성과 보류'],
];

export function matchesScenario(scene, id) {
  if (id === 'all') return true;
  if (id === 'normal') return scene.action === 'keep';
  if (id === 'interaction') return Array.isArray(scene.relations?.vehiclePairs) && scene.relations.vehiclePairs.length > 0;
  return scene.action === id || scene.group === id;
}

export function experienceUrl(project, options = {}, hash = 'scenario-explorer') {
  const url = new URL('experience/', project);
  for (const [key, value] of Object.entries(options)) {
    if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, value);
  }
  if (hash) url.hash = hash;
  return url;
}
