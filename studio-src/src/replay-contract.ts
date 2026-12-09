export const scopes = ['observation_video', 'demonstration_video', 'frame_comparison_video', 'frame_analysis', 'anchor_image',
  'stage_original_image', 'stage_prediction_image', 'stage_intelligence_image', 'tracks',
  'observation_tkg', 'prediction_tkg', 'future_prediction', 'ego_paths', 'vlm_results', 'timeline'] as const;
export const categories = ['continuous', 'interaction', 'maneuver', 'advisory', 'uncertainty'] as const;

type Scope = typeof scopes[number];
type Asset = { path: string; scope: Scope };
export type Scene = {
  id: string;
  label: string;
  category?: typeof categories[number];
  fps?: number;
  reference_seconds?: number;
  actual_model_generated?: boolean;
  comparison_layout?: 'perception_grid';
  comparison_first_frame?: number;
  comparison_roi_frames?: { vehicle_count: number; selected_graph: boolean }[];
  assets: Asset[];
};
export type Catalogue = { version: 1; scenes: Scene[] };
export type Approval = Asset & { status: 'APPROVED_FOR_INTERNET'; sha256: string; license: string; attribution: string; approvalRef: string };
export type ApprovalManifest = { version: 1; entries: Approval[] };
export const catalogueFile = 'data/PUBLIC_REPLAY_MANIFEST.json';
export const approvalFile = 'data/PUBLIC_DATA_APPROVAL_MANIFEST.json';
const jsonScopes: readonly Scope[] = [
  'tracks', 'observation_tkg', 'prediction_tkg', 'future_prediction', 'ego_paths', 'vlm_results', 'timeline', 'frame_analysis',
];

function check(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function validateAsset(asset: Asset) {
  check(asset && scopes.includes(asset.scope), '지원되지 않는 공개 자료 유형');
  check(typeof asset.path === 'string' && /^data\/replay\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:json|mp4|webm|jpg|png|webp)$/.test(asset.path), '허용되지 않는 정적 자료 경로');
  const extension = asset.path.split('.').at(-1);
  const video = asset.scope === 'observation_video' || asset.scope === 'demonstration_video' || asset.scope === 'frame_comparison_video';
  const valid = jsonScopes.includes(asset.scope) ? extension === 'json'
    : video ? ['mp4','webm'].includes(extension ?? '')
    : ['jpg','png','webp'].includes(extension ?? '');
  check(valid, '자료 유형과 확장자가 일치하지 않습니다.');
}

export function approvedCatalogue(catalogue: Catalogue, manifest: ApprovalManifest) {
  check(catalogue?.version === 1 && Array.isArray(catalogue.scenes), 'Replay 목록을 읽을 수 없습니다.');
  check(manifest?.version === 1 && Array.isArray(manifest.entries), '공개 승인 목록을 읽을 수 없습니다.');
  const approved = new Map<string, Approval>();
  for (const entry of manifest.entries) {
    validateAsset(entry);
    check(entry.status === 'APPROVED_FOR_INTERNET' && /^[a-f0-9]{64}$/.test(entry.sha256), '인터넷 공개 승인 또는 파일 지문 누락');
    check([entry.license, entry.attribution, entry.approvalRef].every(text => typeof text === 'string' && text.trim()), '라이선스, 출처, 공개 승인 참조 필요');
    check(!approved.has(entry.path), '공개 승인 경로 중복');
    approved.set(entry.path, entry);
  }
  const sceneIds = new Set<string>();
  const usedFiles = new Set<string>();
  for (const scene of catalogue.scenes) {
    check(scene && /^[a-zA-Z0-9_-]+$/.test(scene.id) && !sceneIds.has(scene.id) && typeof scene.label === 'string' && scene.label.trim(), '장면 식별 정보 오류');
    check(scene.category === undefined || categories.includes(scene.category), '지원되지 않는 공개 장면 종류');
    check(scene.fps === undefined || (Number.isFinite(scene.fps) && scene.fps > 0), '재생 프레임 속도 오류');
    check(scene.reference_seconds === undefined || (Number.isFinite(scene.reference_seconds) && scene.reference_seconds >= 0), '기준 재생 시각 오류');
    check(scene.actual_model_generated === undefined || typeof scene.actual_model_generated === 'boolean', '모델 생성 여부 값 오류');
    check(Array.isArray(scene.assets) && scene.assets.length > 0, '공개 장면에 승인 자료가 없습니다.');
    sceneIds.add(scene.id);
    const seen = new Set<Scope>();
    for (const asset of scene.assets) {
      validateAsset(asset);
      check(!seen.has(asset.scope) && approved.get(asset.path)?.scope === asset.scope, '자료 유형 중복 또는 인터넷 공개 범위 미확인');
      usedFiles.add(asset.path);
      seen.add(asset.scope);
    }
    if (seen.has('observation_video') || seen.has('frame_comparison_video')) {
      check(scene.fps, '관측 영상과 프레임 비교 영상에는 확인한 프레임 속도가 필요합니다.');
    }
    if (scene.comparison_layout !== undefined) {
      check(scene.comparison_layout === 'perception_grid' && seen.has('frame_comparison_video'), '비교 영상 배치를 확인할 수 없습니다.');
    }
    if (scene.comparison_first_frame !== undefined) {
      check(seen.has('frame_comparison_video') && Number.isSafeInteger(scene.comparison_first_frame) &&
        scene.comparison_first_frame >= 0, '비교 영상의 원본 시작 프레임을 확인할 수 없습니다.');
    }
    if (scene.comparison_roi_frames !== undefined) {
      check(scene.comparison_layout === 'perception_grid' &&
        Array.isArray(scene.comparison_roi_frames) && scene.comparison_roi_frames.length > 0 &&
        scene.comparison_roi_frames.every(frame => frame && Number.isSafeInteger(frame.vehicle_count) &&
          frame.vehicle_count >= 0 && typeof frame.selected_graph === 'boolean' &&
          (!frame.selected_graph || frame.vehicle_count > 0)), '프레임별 ROI 확인 기록이 일치하지 않습니다.');
    }
    if (seen.has('timeline')) check(seen.has('observation_video'), '재생 시각과 연결된 관측 영상이 필요합니다.');
    if (seen.has('frame_analysis')) {
      check(seen.has('frame_comparison_video') && Number.isFinite(scene.reference_seconds),
        '프레임 분석에 연결된 비교 영상과 기준 시각이 필요합니다.');
    }
    if (['stage_original_image', 'stage_prediction_image', 'stage_intelligence_image'].some(scope => seen.has(scope as Scope))) {
      check(Number.isFinite(scene.reference_seconds), '세 단계 이미지에는 동일 장면의 기준 시각이 필요합니다.');
    }
  }
  check(usedFiles.size === approved.size, 'Replay에서 참조하지 않는 공개 자료가 있습니다.');
  return { catalogue, approved };
}
