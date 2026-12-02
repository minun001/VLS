import React, { useRef, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Table } from '@astryxdesign/core/Table';
import { display, read, sameOriginMedia, clock, ms } from './replay-adapter.js';

const colors=['#4bcbe5','#ffa592','#b8afed','#e3ca64','#88d7a6','#f2abda','#72a9fa'];
const point=value=>Array.isArray(value)&&value.length===2&&value.every(Number.isFinite);
const color=(vehicles, id)=>colors[Math.max(0,vehicles.findIndex(v=>String(v.vehicle_id)===String(id)))%colors.length];

export function Status({ value }) {
  const state=display(value);
  const variant=/FAILED|INVALID|ERROR|STALE/.test(state)?'error':
    /UNKNOWN|BLOCKED|REQUIRED|ABSTENTION|WITHHELD|CANCEL|NOT_AVAILABLE|FALLBACK/.test(state)?'warning':
    /COMPLETED|AVAILABLE|VERIFIED|GEOMETRIC_RESEARCH_PLAN|READY|OK/.test(state)?'success':
    /QUEUED|RUNNING|STAGE/.test(state)?'info':'neutral';
  return <Badge label={state} variant={variant}/>;
}

export function Panel({ title, extra, className='', children }) {
  return <section className={'panel '+className}>
    <div className="panel-title"><h2>{title}</h2>{extra}</div>{children}
  </section>;
}

export function DataTable({ data, columns, empty='표시할 기록이 없습니다.' }) {
  if (!data.length) return <p className="empty">{empty}</p>;
  return <div className="table-scroll"><Table data={data}
    idKey={row=>row.key} columns={columns} density="compact" verticalAlign="top" textOverflow="wrap"
  /></div>;
}
export const col=(key,header,renderCell)=>({key,header,renderCell});

export function Code({ title, value }) {
  if (value===null||value===undefined) return null;
  return <details className="disclosure"><summary>{title}</summary>
    <pre>{typeof value==='string'?value:JSON.stringify(value,null,2)}</pre>
  </details>;
}

function mediaFor(scene, videos, future, futureUrl) {
  if (future) return sameOriginMedia(futureUrl);
  return sameOriginMedia(scene?.video_url??videos.find(video=>video.id===scene?.video_id)?.url);
}

export function VideoPanel({ scenario, videos, snap, future=false, futureUrl, frameIndex=0, mediaRef, highlightedVehicles=[] }) {
  const src=mediaFor(scenario,videos,future,futureUrl);
  const videoRef=useRef(null);
  const [loaded,setLoaded]=useState(null);
  const [showBoxes,setShowBoxes]=useState(true);
  const frame=snap?.snapshot??snap;
  const image=sameOriginMedia(read(snap,'anchor_image_url','anchor_rgb_url')||
    read(frame,'anchor_image_url','anchor_rgb_url')||read(scenario,'anchor_image_url','anchor_rgb_url'));
  const vehicles=frame?.tracked_vehicles??[];
  const highlighted=new Set(highlightedVehicles.map(String));
  const shape=loaded?.key===image?loaded:null;
  const hasClock=frame && frameIndex!==undefined;
  return <Panel title={future?'사후 실제 영상':'전방 관측 영상'} extra={<span className="minor">{future?'평가 전용':'과거 2초'}</span>}>
    {src
      ? <video key={src} ref={mediaRef??videoRef} className="video" src={src} controls preload="metadata"
               aria-label={future?'실제 미래 5초 영상':'기준 시각까지의 전방 관측 영상'}/>
      : <div className="media-empty">{future?'이 장면의 사후 영상이 연결되지 않았습니다.':'이 장면의 전방 MP4가 연결되지 않았습니다.'}</div>}
    {future?<p className="minor">사후 평가 전용이며 모델 입력에는 사용되지 않습니다.</p>:image&&<>
      <div className="figure-title"><h3>기준 프레임 · F{frame?.frame_id??scenario?.frame}</h3>
        <label className="check"><input type="checkbox" checked={showBoxes} onChange={e=>setShowBoxes(e.target.checked)}/> 차량 ID</label>
      </div>
      <figure className="rgb-overlay">
        <img src={image} alt="실제 기준 RGB 프레임" onLoad={e=>setLoaded({key:image,w:e.target.naturalWidth,h:e.target.naturalHeight})}/>
        {shape&&showBoxes&&<svg viewBox={'0 0 '+shape.w+' '+shape.h} aria-label="검증된 관측 차량 경계 상자와 ID">
          {vehicles.map((vehicle,i)=>{
            const box=vehicle.anchor_bbox_xyxy_px;
            if (!Array.isArray(box)||box.length!==4||!box.every(Number.isFinite)) return null;
            const [x,y,r,b]=box;
            if (r<=x||b<=y) return null;
            const stroke=colors[i%colors.length];
            return <g key={vehicle.vehicle_id} opacity={highlighted.size&&!highlighted.has(String(vehicle.vehicle_id)) ? .24 : 1}>
              <rect x={x} y={y} width={r-x} height={b-y} fill="none" stroke={stroke} strokeWidth={3}/>
              <text x={x+4} y={Math.max(22,y-7)} fill={stroke} className="bbox-label">#{vehicle.vehicle_id}</text>
            </g>;
          })}
        </svg>}
      </figure>
    </>}
    {!future&&hasClock&&<p className="minor">관측 기준 {clock(frame)} · 카메라 투영 {display(frame?.calibration_status)}</p>}
  </Panel>;
}

function segments(values) {
  const result=[[]];
  for (const value of values) {
    if (point(value)) result.at(-1).push(value);
    else if (result.at(-1).length) result.push([]);
  }
  return result.filter(segment=>segment.length>1);
}

export function Topview({ snap, candidates=[], row, seconds, highlightedVehicles=[] }) {
  const hasAxes=Array.isArray(snap?.coordinate_axes)&&snap.coordinate_axes.join(',')==='forward,left';
  const lanes=snap?.road_context?.lane_geometry;
  const time=snap?.observation_timestamp;
  const targetIndex=seconds&&typeof time==='number'?
    (snap.prediction_target_timestamps??[]).reduce((best,stamp,i)=>{
      if (typeof stamp!=='number') return best;
      const delta=Math.abs(stamp-time-seconds*(snap.timestamp_unit==='us'?1e6:1));
      return delta<best.delta?{i,delta}:best;
    },{i:-1,delta:Infinity}):null;
  const futureIndex=targetIndex&&targetIndex.delta<=(snap.timestamp_unit==='us'?100000:.1)?targetIndex.i:-1;
  const vehicles=snap?.tracked_vehicles??[];
  const highlighted=new Set(highlightedVehicles.map(String));
  const observed=(snap?.observed_trajectories??[]).map(row=>({
    id:row.vehicle_id,color:color(vehicles,row.vehicle_id),points:(row.samples??[]).map(sample=>sample?.xy),kind:'observed',
  }));
  const prediction=(snap?.predicted_trajectories??[]).map(row=>({
    id:row.vehicle_id,color:color(vehicles,row.vehicle_id),
    points:(row.points??[]).map((value,i)=>row.valid?.[i]===true?value:null),kind:'prediction',dash:'6 5',
  }));
  const boundaries=lanes?.status==='VERIFIED'&&lanes?.coordinate_system===snap?.coordinate_system&&
    lanes?.coordinate_unit===snap?.coordinate_unit&&lanes?.axes?.join(',')==='forward,left'?
    [lanes.left_boundary,lanes.right_boundary].map((points,id)=>({id,points,color:'#788797',dash:'3 5',kind:'lane'})):[];
  const geoPaths=candidates.filter(item=>
    item.coordinate_system===snap?.coordinate_system&&item.coordinate_unit===snap?.coordinate_unit&&
    item.geometric_validity==='TRAJECTORY_GEOMETRICALLY_VALID'&&Array.isArray(item.waypoints)
  ).map(item=>{
    const id=item.candidate_id, final=id===row?.final_published_candidate, raw=id===row?.raw_model_selected_candidate;
    return {id,points:item.waypoints,kind:'ego',color:final?'#9df2c7':raw?'#f1d29d':'#759da6',
      dash:final?undefined:raw?'8 4 2 4':'4 5',final};
  });
  const tracks=[...boundaries,...observed,...prediction,...geoPaths];
  const extent=tracks.flatMap(track=>(track.points??[]).filter(point));
  const geometryLabel=boundaries.length?'검증된 차로 기하':'차로 기하 확인 대기';
  const empty=!hasAxes||!extent.length;
  const fontLabel=snap?.coordinate_unit??'—';
  const maneuvers=snap?.predicted_maneuvers??[];
  const predAlias=({cv:'등속 대조',b05:'B05',dtgca:'DTGCA B05 + M08'})[snap?.model_provenance?.prediction_condition];
  return <Panel title="교통 탑뷰" extra={<span className="minor">{fontLabel}</span>}>
    {empty?<div className="media-empty">검증된 전방·좌측 좌표를 기다리는 중입니다.</div>:(()=>{
      const minX=Math.min(-3,...extent.map(([,l])=>-l))-1,maxX=Math.max(3,...extent.map(([,l])=>-l))+1;
      const minY=Math.min(0,...extent.map(([f])=>f))-1,maxY=Math.max(8,...extent.map(([f])=>f))+1;
      const scale=Math.min(500/Math.max(maxX-minX,1),275/Math.max(maxY-minY,1));
      const map=([a,b])=>[282+(-b-(maxX+minX)/2)*scale,31+(maxY-a)*scale];
      const origin=map([0,0]);
      const step=Math.max(5,Math.ceil((maxY-minY)/40)*5);
      const ticks=Array.from({length:Math.max(0,Math.floor(maxY/step)-Math.ceil(minY/step)+1)},
        (_,i)=>(i+Math.ceil(minY/step))*step);
      return <svg className="topview" viewBox="0 0 560 330" role="img" aria-label="검증된 차량 궤적과 Ego 경로 탑뷰">
        {ticks.map(tick=>{
          const y=map([tick,0])[1];
          return <g key={tick}><line x1={30} y1={y} x2={535} y2={y} className="gridline"/>
            <text x={15} y={y-3}>{tick}</text></g>;
        })}
        <line x1={origin[0]} x2={origin[0]} y1={24} y2={309} className="gridline" strokeDasharray="3 7"/>
        {tracks.map(track=>{
          const {kind,id,points}=track;
          const mark=kind==='observed'&&seconds===0?points.at(-1):kind==='prediction'&&futureIndex>=0?points[futureIndex]:null;
          const xy=point(mark)?map(mark):null;
          return <g key={kind+id} opacity={highlighted.size&&(kind==='observed'||kind==='prediction')&&!highlighted.has(String(id)) ? .22 : 1}>
            {segments(points??[]).map((segment,i)=><polyline key={i} points={segment.map(p=>map(p).join(',')).join(' ')}
              fill="none" stroke={track.color} strokeWidth={track.final?3.8:kind==='ego'?2.8:1.7}
              strokeDasharray={track.dash} vectorEffect="non-scaling-stroke"><title>{kind==='ego'?id:'#'+id}</title></polyline>)}
            {xy&&<><circle cx={xy[0]} cy={xy[1]} r="4.4" fill={track.color}/>
              <text x={xy[0]+7} y={xy[1]-5} className="vehicle-label">#{id}</text></>}
          </g>;
        })}
        <circle cx={origin[0]} cy={origin[1]} r="4" fill="#eff6f4"/>
        <text x={origin[0]+8} y={origin[1]+10}>Ego</text>
        <text x="14" y="21">전방 ↑ / 좌측 ←</text>
      </svg>;
    })()}
    <div className="legend"><span className="solid">관측</span><span className="dashed">{predAlias??'예측'}</span>
      <span className="ego-legend">최종 경로</span><span className="raw-legend">VLM 원안</span></div>
    <p className="minor">{geometryLabel} · Level A 경로에는 시간값이 없습니다.</p>
    {seconds>0&&futureIndex<0&&<p className="minor">선택한 시점의 검증된 주변 차량 좌표가 없습니다.</p>}
    {maneuvers.length>0&&<div className="maneuvers" aria-label="M08 기동 예측">
      {maneuvers.map(item=><span key={item.vehicle_id}>#{item.vehicle_id} {display(item.maneuver)}</span>)}
    </div>}
  </Panel>;
}

const languageFields={
  current_situation:'현재 교통상황',future_situation:'미래 교통상황',influential_vehicles:'주요 차량',
  ego_impact:'Ego에 미치는 영향',selected_ego_trajectory:'Ego 결정',
  longitudinal_strategy:'종방향 전략',lateral_strategy:'횡방향 전략',
  why_this_trajectory:'선택 근거',why_not_alternatives:'대안 검토',
  decision_rationale:'선택 근거',alternative_evaluation:'대안 검토',rationale:'선택 근거',
  observation_evidence_ids:'관측 근거',prediction_evidence_ids:'예측 근거',
  uncertainty:'불확실성',missing_information:'결측 정보',
};

function original(row, kind) {
  const preserved = row?.['raw_model_'+kind];
  const generation = row?.['raw_'+kind];
  if (typeof preserved==='string') return preserved;
  return typeof generation==='string'?generation:generation?.raw_generated_answer;
}

export function Decision({ row, showEvidence, state }) {
  const final=read(row,'final_published_candidate','published_candidate');
  const publication=read(row,'final_publication_status','publication_status');
  const support=read(row,'explanation_content','parsed_explanation','explanation');
  const actualEngine=read(row,'engine_id','engine');
  const hash=row?.model_hash;
  const available=Boolean(final && publication==='GEOMETRIC_RESEARCH_PLAN' && state!=='STALE');
  const topStatus=state==='STALE'?'STALE':available?publication:publication??'판단 대기';
  const values=typeof support==='object' && support!==null
    ? Object.entries(support).filter(([key])=>languageFields[key]) : [];
  return <Panel className="decision" title="Ego 결정과 언어 근거" extra={<Status value={topStatus}/>}>
    <div className={'publish '+(available?'publish-supported':'publish-held')}>
      <span className="minor">최종 발행</span>
      <strong>{available?final:row||state==='STALE'?'발행 보류':'실행 대기'}</strong>
      {row&&<span>{display(row.publication_source)}{row.fallback_applied?' · 규칙 Fallback':''}</span>}
    </div>
    {row&&<>
      <dl className="facts">
        <div><dt>실제 실행 엔진</dt><dd><code>{display(actualEngine)}</code></dd></div>
        {hash&&<div><dt>모델 지문</dt><dd><code title={hash}>{hash.slice(0,12)}</code></dd></div>}
        <div><dt>결정 검증</dt><dd><Status value={row.decision_validation}/></dd></div>
        <div><dt>설명 검증</dt><dd><Status value={row.explanation_validation}/></dd></div>
        <div><dt>설명 출처</dt><dd>{display(row.explanation_source)}</dd></div>
        <div><dt>처리 시간</dt><dd>{ms(row.latency_ms)}</dd></div>
      </dl>
      {values.map(([key,value])=><div key={key} className="explanation"><h3>{languageFields[key]}</h3>
        <p>{display(value)}</p></div>)}
      {!values.length&&typeof support==='string'&&<p className="explanation">{support}</p>}
      <details className="disclosure"><summary>VLM 원안·규칙 선택</summary>
        <dl className="facts">
          <div><dt>VLM 원안</dt><dd>{display(read(row,'raw_model_selected_candidate','raw_selected_candidate'))}</dd></div>
          <div><dt>규칙 선택</dt><dd>{display(row.rule_selected_candidate)}</dd></div>
        </dl>
      </details>
      <Code title="생성 결정 원문" value={original(row,'decision')}/>
      <Code title="생성 설명 원문" value={original(row,'explanation')}/>
      {showEvidence}
    </>}
  </Panel>;
}

export function CandidateTable({ items=[] }) {
  return <Panel title="공통 Ego 경로 후보" extra={<span className="minor">{items.length}개</span>}>
    <DataTable data={items.map(item=>({...item,key:item.candidate_id}))} columns={[
      col('candidate_id','ID'), col('candidate_type','후보 종류'),col('planning_level','수준'),
      col('candidate_status','검증',row=><Status value={row.candidate_status}/>),
      col('waypoints','기하 좌표',row=>row.waypoints?.length||'—'),
      col('target_timestamps','시간 정보',row=>row.target_timestamps?.length||'—'),
    ]}/>
  </Panel>;
}
