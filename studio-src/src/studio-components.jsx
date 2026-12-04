import React, { useState } from 'react';
import { elapsedTime, list, point, publicText, vehicleKey, vehicleLabel } from './replay-adapter.js';
import { ImageTools, VideoMedia } from './experience-controls.jsx';

export function ReplayPanel({ title, detail, className, children }) {
  return <section className={'approved-panel ' + (className ?? '')}>
    <header className="approved-panel-heading"><h2>{title}</h2>{detail && <span>{detail}</span>}</header>
    {children}
  </section>;
}

function FrontProjection({ projection, mediaPath, mediaKind, size, advisory }) {
  if (projection?.status !== 'VERIFIED' || projection[mediaKind] !== mediaPath ||
      !size || projection.image_size?.[0] !== size.width || projection.image_size?.[1] !== size.height) return null;
  const { width, height } = size;
  const aligned = value => point(value) && value[0] >= 0 && value[0] <= width && value[1] >= 0 && value[1] <= height;
  const line = values => values.map(value => value.join(',')).join(' ');
  const ribbons = list(projection.vehicle_paths).filter(item => list(item?.points).length >= 2 && item.points.every(aligned));
  const boxes = list(projection.vehicle_boxes).filter(item => {
    const box = item?.bbox_xyxy_px;
    return vehicleKey(item?.vehicle_id) && Array.isArray(box) && box.length === 4 &&
      aligned(box.slice(0, 2)) && aligned(box.slice(2)) && box[0] < box[2] && box[1] < box[3];
  });
  const guide = projection.ego_guidance;
  const showGuide = advisory?.direction && guide?.direction === advisory.direction &&
    list(guide.corridor).length >= 3 && guide.corridor.every(aligned);
  if (!ribbons.length && !boxes.length && !showGuide) return null;
  return <svg className="approved-front-projection" viewBox={'0 0 ' + width + ' ' + height}
    role="img" aria-label="투영을 확인한 차량 예측과 조건부 주행 안내">
    {ribbons.map((item, index) => <polyline key={index} className="approved-future" points={line(item.points)} />)}
    {boxes.map((item, index) => {
      const [x, y, right, bottom] = item.bbox_xyxy_px;
      const id = vehicleKey(item.vehicle_id);
      return <g key={index} className={advisory?.vehicle === id ? 'approved-advised' : 'approved-observed'}>
        <rect x={x} y={y} width={right - x} height={bottom - y} />
        <text x={x + 4} y={Math.max(y - 5, 18)}>{vehicleLabel(id)}</text>
      </g>;
    })}
    {showGuide && <>
      <polygon className="approved-guide" points={line(guide.corridor)} />
      {list(guide.chevrons).filter(row => list(row).length >= 3 && row.every(aligned)).map((row, index) =>
        <polyline key={index} className="approved-guide-arrow" points={line(row)} />)}
    </>}
  </svg>;
}

export function VideoPanel({ src, path, kind, mediaRef, unavailable, size, projection, advisory }) {
  const title = kind === 'video' ? '전방 관측 영상' : '연구 소개 영상';
  return <ReplayPanel title={title} detail="승인된 연구 기록">
    {unavailable ? <p className="approved-empty">영상을 불러올 수 없습니다.</p> :
      <div className="approved-front-media">
        <VideoMedia videoRef={mediaRef} src={src} label={title} overlay={
          <FrontProjection projection={projection} mediaPath={path} mediaKind={kind} size={size} advisory={advisory}/>
        }/>
      </div>}
  </ReplayPanel>;
}

export function AnchorPanel({ src, path, projection, advisory }) {
  const [size, setSize] = useState(null);
  const [failed, setFailed] = useState(false);
  return <ReplayPanel title="기준 시각의 전방 장면">
    {failed ? <p className="approved-empty">장면을 불러올 수 없습니다.</p> :
      <div className="approved-front-media">
        <img src={src} alt="실제 분석 기준의 전방 관측 장면"
          onLoad={({ currentTarget }) => setSize({ width: currentTarget.naturalWidth, height: currentTarget.naturalHeight })}
          onError={() => setFailed(true)} />
        <FrontProjection projection={projection} mediaPath={path} mediaKind="image" size={size} advisory={advisory} />
      </div>}
    {!failed && <ImageTools source={() => src} name={path.split('/').at(-1)}/>}
  </ReplayPanel>;
}

const relationLabels = new Map([
  ['APPROACHING', '거리 감소'], ['DEPARTING', '거리 증가'], ['STABLE', '거리 유지'],
  ['AHEAD', '전방'], ['BEHIND', '후방'], ['LEFT_OF', '좌측'], ['RIGHT_OF', '우측'],
  ['SAME_LANE', '같은 차로'], ['ADJACENT_LANE', '인접 차로'],
]);
const maneuverLabels = new Map([
  ['LLC', '좌측 차로 변경'], ['RLC', '우측 차로 변경'], ['LK', '차로 유지'],
  ['LEFT_LANE_CHANGE', '좌측 차로 변경'], ['RIGHT_LANE_CHANGE', '우측 차로 변경'], ['KEEP_LANE', '차로 유지'],
]);
const timestampUnits = { us: 1_000_000, ms: 1_000, s: 1 };

function displayRelations(graph, cited) {
  return list(graph?.relations).map(item => {
    const ids = list(item?.vehicle_ids).map(vehicleKey);
    const label = relationLabels.get(item?.relation ?? item?.relation_type) ?? publicText(item?.public_label);
    if (ids.length !== 2 || !ids.every(Boolean) || ids[0] === ids[1] || !label) return null;
    return { ids, label, cited: cited.includes(item.evidence_id) };
  }).filter(Boolean);
}

function splitPoints(values) {
  const segments = [[]];
  for (const value of values) {
    if (point(value)) segments.at(-1).push(value);
    else if (segments.at(-1).length) segments.push([]);
  }
  return segments.filter(segment => segment.length > 1);
}

function trajectoryRows(values, predicted) {
  return list(values).map(row => ({
    id: vehicleKey(row?.vehicle_id),
    points: predicted ? list(row?.points).map((value, index) => row.valid?.[index] === true ? value : null) :
      list(row?.samples).map(value => value?.xy),
  })).filter(row => row.id && row.points.some(point));
}

function sameCoordinateFrame(observation, graph, synchronized) {
  if (!observation || !graph) return false;
  if (graph.coordinate_system && graph.coordinate_system !== observation.coordinate_system) return false;
  const stamp = graph.observation_timestamp;
  return Number.isFinite(stamp) ? stamp === observation.observation_timestamp &&
    graph.timestamp_unit === observation.timestamp_unit : synchronized;
}

export function Topview({ spatial, observationGraph, predictionGraph, advisory, synchronized, horizon }) {
  const { observation, prediction } = spatial ?? {};
  const evidence = advisory?.evidence ?? [];
  const relations = displayRelations(observationGraph, evidence);
  const future = displayRelations(predictionGraph, evidence);
  const observed = trajectoryRows(observation?.observed_trajectories, false);
  const predicted = trajectoryRows(prediction?.predicted_trajectories, true);
  const coordinates = new Map(observed.filter(row => point(row.points.at(-1))).map(row => [row.id, row.points.at(-1)]));
  for (const vehicle of list(observation?.tracked_vehicles)) {
    const id = vehicleKey(vehicle?.vehicle_id);
    if (id && point(vehicle.anchor_xy)) coordinates.set(id, vehicle.anchor_xy);
  }
  if (point(observation?.ego_xy)) coordinates.set('ego', observation.ego_xy);
  const lanes = observation?.road_context?.lane_geometry;
  const boundaries = lanes?.status === 'VERIFIED' && lanes.coordinate_system === observation.coordinate_system &&
    lanes.coordinate_unit === 'model-m' && list(lanes.axes).join(',') === 'forward,left' ?
    [list(lanes.left_boundary), list(lanes.right_boundary)] : [];
  const points = [...observed.flatMap(row => row.points), ...predicted.flatMap(row => row.points),
    ...coordinates.values(), ...boundaries.flat()].filter(point);
  const edges = sameCoordinateFrame(observation, observationGraph, synchronized) ? relations.filter(row =>
    coordinates.has(row.ids[0]) && coordinates.has(row.ids[1])) : [];
  const unit = timestampUnits[prediction?.timestamp_unit];
  const futureIndex = prediction && horizon > 0 && Number.isFinite(unit) ? list(prediction.prediction_target_timestamps)
    .findIndex(stamp => Number.isFinite(stamp) &&
      Math.abs(stamp - prediction.observation_timestamp - horizon * unit) <= 0.025 * unit) : -1;
  const predictedCoordinates = new Map(predicted.filter(row => point(row.points[futureIndex]))
    .map(row => [row.id, row.points[futureIndex]]));
  const futureEdges = sameCoordinateFrame(prediction, predictionGraph, synchronized) ? future
    .filter(row => row.ids.every(id => predictedCoordinates.has(id))) : [];
  const maneuvers = list(prediction?.predicted_maneuvers).map(item => ({
    id: vehicleKey(item?.vehicle_id), label: maneuverLabels.get(item?.maneuver),
  })).filter(item => item.id && item.label);
  return <ReplayPanel title="시공간 교통 그래프" detail={points.length > 0 ? '전방·좌측 · model-m' : undefined}>
    {points.length ? <TrafficPlot {...{ points, coordinates, edges, observed, predicted, boundaries, advisory, futureIndex,
      futureEdges, predictedCoordinates }} /> :
      <p className="approved-empty">이 장면에는 비교 가능한 공개 좌표가 없습니다.</p>}
    {horizon > 0 && points.length > 0 && futureIndex < 0 &&
      <p className="approved-note">+{horizon}초의 공개 예측 좌표가 없습니다.</p>}
    {maneuvers.length > 0 && <ul className="approved-chips" aria-label="예상 기동">{maneuvers.map(({ id, label }, index) =>
      <li key={index}>{vehicleLabel(id)} · {label}</li>)}</ul>}
    {(relations.length > 0 || future.length > 0) && <div className="approved-relations">
      <RelationList title="관측 관계" rows={relations} />
      <RelationList title="예측 관계" rows={future} />
    </div>}
  </ReplayPanel>;
}

function RelationList({ title, rows }) {
  return rows.length > 0 && <section className="approved-relation-group"><h3>{title}</h3>
    <ul>{rows.map(({ ids, label, cited }, index) => <li key={index}>
      <span>{ids.map(vehicleLabel).join(' ↔ ')} · {label}</span>
      {cited && <strong>판단에 사용된 근거</strong>}
    </li>)}</ul>
  </section>;
}

function TrafficPlot({ points, coordinates, edges, observed, predicted, boundaries, advisory, futureIndex,
  futureEdges, predictedCoordinates }) {
  const width = 560, height = 355, pad = 35;
  const f = points.map(([forward]) => forward);
  const l = points.map(([, left]) => left);
  const [minF, maxF] = [f.reduce((a, b) => Math.min(a, b), 0), f.reduce((a, b) => Math.max(a, b), 8)];
  const [minL, maxL] = [l.reduce((a, b) => Math.min(a, b), -3), l.reduce((a, b) => Math.max(a, b), 3)];
  const scale = Math.min((width - 2 * pad) / (maxL - minL), (height - 2 * pad) / (maxF - minF));
  const map = ([forward, left]) => [width / 2 - (left - (maxL + minL) / 2) * scale,
    height / 2 - (forward - (maxF + minF) / 2) * scale];
  const step = Math.max(5, Math.ceil((maxF - minF) / 35) * 5);
  const tickStart = Math.ceil(minF / step);
  const ticks = Array.from({ length: Math.max(0, Math.floor(maxF / step) - tickStart + 1) },
    (_, index) => (tickStart + index) * step);
  const tracks = [...boundaries.map((points, id) => ({ id, points, type: 'lane' })),
    ...observed.map(item => ({ ...item, type: 'observed' })), ...predicted.map(item => ({ ...item, type: 'future' }))];
  return <>
    <svg className="approved-topview" viewBox={'0 0 ' + width + ' ' + height} role="img" aria-label="관측 차량과 예측 궤적 탑뷰">
      <text x={pad} y="21">전방 ↑ · 좌측 ←</text>
      {ticks.map(tick => {
        const y = map([tick, 0])[1];
        return <g key={tick}><line className="approved-grid" x1={pad} y1={y} x2={width - pad} y2={y} />
          <text x="8" y={y - 3}>{tick}</text></g>;
      })}
      {tracks.map(({ id, points, type }, index) => <g className={'approved-' + type} key={index}>
        {splitPoints(points).map((part, i) => <polyline key={i} points={part.map(value => map(value).join(',')).join(' ')} />)}
        {type === 'future' && futureIndex >= 0 && point(points[futureIndex]) && (() => {
          const [x, y] = map(points[futureIndex]);
          return <circle cx={x} cy={y} r="4"><title>{vehicleLabel(id)}</title></circle>;
        })()}
      </g>)}
      {edges.map(({ ids, cited, label }, index) => {
        const [[x1, y1], [x2, y2]] = ids.map(id => map(coordinates.get(id)));
        return <line className={cited ? 'approved-cited' : 'approved-edge'} key={index} {...{ x1, y1, x2, y2 }}>
          <title>{ids.map(vehicleLabel).join(' ↔ ')} · {label}</title>
        </line>;
      })}
      {futureEdges.map(({ ids, label }, index) => {
        const [[x1, y1], [x2, y2]] = ids.map(id => map(predictedCoordinates.get(id)));
        return <line key={index} className="approved-future-edge" {...{ x1, y1, x2, y2 }}>
          <title>{ids.map(vehicleLabel).join(' ↔ ')} · {label}</title>
        </line>;
      })}
      {[...coordinates].map(([id, value]) => {
        const [x, y] = map(value);
        return <g key={id} className={advisory?.vehicle === id ? 'approved-advised' : id === 'ego' ? 'approved-ego' : 'approved-observed'}>
          <circle cx={x} cy={y} r={id === 'ego' ? 5 : 4} /><text x={x + 8} y={y - 6}>{vehicleLabel(id)}</text>
        </g>;
      })}
    </svg>
    <div className="approved-legend" aria-label="범례"><span className="approved-observed">관측 궤적</span>
      {predicted.length > 0 && <span className="approved-future">예측 궤적</span>}
      {futureEdges.length > 0 && <span className="approved-future-edge">예측 관계</span>}
      {edges.some(edge => !edge.cited) && <span className="approved-edge">관측 관계</span>}
      {edges.some(edge => edge.cited) && <span className="approved-cited">판단에 사용된 관계</span>}
    </div>
  </>;
}

export function Decision({ advisory }) {
  if (!advisory) return <ReplayPanel title="자차 판단">
    <p className="approved-empty">이 장면에는 공개된 실제 판단 기록이 없습니다.</p>
  </ReplayPanel>;
  const conditional = advisory.state === 'conditional';
  return <ReplayPanel title="자차 판단" detail={conditional ? '조건부 대응' : '판단 보류'}>
    <dl className="approved-actions">
      <div><dt>횡방향</dt><dd>{advisory.lateral ?? '판단 보류'}</dd></div>
      <div><dt>종방향</dt><dd>{advisory.longitudinal ?? '판단 보류'}</dd></div>
      {advisory.vehicle && advisory.vehicle !== 'ego' &&
        <div><dt>주의 대상</dt><dd>{vehicleLabel(advisory.vehicle)}</dd></div>}
    </dl>
    {advisory.heldReason && !conditional && <p className="approved-note">{advisory.heldReason}</p>}
    {advisory.future && <section className="approved-evidence"><h3>미래 교통상황</h3><p>{advisory.future}</p></section>}
    {advisory.explanation && <section className="approved-evidence"><h3>판단 설명</h3><p>{advisory.explanation}</p></section>}
    {advisory.conditions.length > 0 && <section className="approved-evidence"><h3>판단 조건</h3>
      <ul>{advisory.conditions.map((value, index) => <li key={index}>{value}</li>)}</ul>
    </section>}
    {advisory.verifiedEvidence.length > 0 && <section className="approved-evidence"><h3>검증된 근거</h3>
      <ul>{advisory.verifiedEvidence.map((value, index) => <li key={index}>{value}</li>)}</ul>
    </section>}
    <p className="approved-note">연구용 판단을 기록한 결과입니다.</p>
  </ReplayPanel>;
}

export function Transport({ fps, time, duration, seek, step }) {
  const lastTime = Math.max(0, duration - 1 / fps);
  return <div className="approved-transport" aria-label="관측 영상 탐색">
    <button type="button" onClick={() => step(-1)} disabled={time <= 0}>이전 프레임</button>
    <label><span>재생 위치</span>
      <input type="range" min="0" max={lastTime} step={1 / fps} value={Math.min(time, lastTime)}
        onChange={event => seek(Number(event.target.value))} aria-valuetext={elapsedTime(time)} />
    </label>
    <button type="button" onClick={() => step(1)} disabled={time >= lastTime}>다음 프레임</button>
    <output>{elapsedTime(time)} / {elapsedTime(duration)}</output>
  </div>;
}
