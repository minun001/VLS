import React, { useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Slider } from '@astryxdesign/core/Slider';
import { CandidateTable, Code, DataTable, Decision, Panel, Topview, VideoPanel, col } from './studio-components';
import { display } from './replay-adapter';


const list = value => Array.isArray(value) ? value : [];
const fields = ['observation_tkg','prediction_tkg'];
const phases = Array.from({length:6},(_,value)=>({value,label:value ? '+'+value+'초' : '현재'}));
const publicationLabels = Object.freeze({
  VLM_RAW_CANDIDATE:'VLM 원안',
  VLM_DIRECT_PUBLICATION:'VLM 직접 발행',
  RULE_BASED_PUBLICATION:'규칙 기반 발행',
  RULE_FALLBACK:'규칙 Fallback',
  WITHHELD:'발행 보류',
  ABSTAINED:'판단 보류',
  INSUFFICIENT_EVIDENCE:'근거 부족',
});

function FrameControls({ video, fps }) {
  function step(delta) {
    const target = video.current;
    if (!target || !Number.isFinite(target.duration)) return;
    target.pause();
    target.currentTime = Math.max(0, Math.min(Math.max(0,target.duration - 1/fps), target.currentTime + delta/fps));
  }
  return <div className="control-buttons">
    <Button size="sm" onClick={()=>step(-1)}>이전 프레임</Button>
    <Button size="sm" onClick={()=>step(1)}>다음 프레임</Button>
  </div>;
}

function GraphPanel({ data, focus, setFocus }) {
  const [source,setSource]=useState(fields[0]);
  const graph = data[source];
  const ids = [...new Set([...list(graph?.actors).map(item=>item.id),
    ...list(graph?.relations).flatMap(item=>list(item.vehicle_ids))].filter(value=>value!=null).map(String))];
  const matches = item => !focus || list(item.vehicle_ids).map(String).includes(focus);
  return <Panel title="Graph Inspector">
    <div className="controls">
      <Selector label="관계 출처" size="sm" value={source} onChange={value=>{if(value){setSource(value);setFocus(null);}}}
        options={[{value:fields[0],label:'Observation TKG'},{value:fields[1],label:'Prediction TKG'}]}/>
      {ids.length>0&&<Selector label="차량 ID" size="sm" value={focus??'all'}
        onChange={value=>setFocus(!value||value==='all'?null:value)}
        options={[{value:'all',label:'전체 차량'},...ids.map(value=>({value,label:'#'+value}))]}/>}
    </div>
    {!graph ? <p className="minor">이 범위에 공개 승인된 그래프가 없습니다.</p> :
      <DataTable data={list(graph.relations).filter(matches).map((item,index)=>({...item,key:index}))}
        columns={[col('evidence_id','근거 ID'),col('vehicle_ids','차량',item=>list(item.vehicle_ids).join(' · ')),
          col('relation','관계',item=>display(item.relation??item.relation_type??item.label))]}
        empty="선택한 범위에서 공개된 관계가 없습니다."/>}
    <Code title="그래프 JSON" value={graph}/>
  </Panel>;
}

function ModelPanel({ row }) {
  if (!row) return <p className="minor">공개 승인된 저장 모델 결과가 없습니다.</p>;
  const stage = row.publication_kind;
  const evidence = <div className="evidence">
    {stage && <p>발행 유형 · {publicationLabels[stage]??display(stage)}</p>}
    <Code title="Why This Path?" value={row.why_this_path}/>
    <Code title="Why Not Other Paths?" value={row.why_not_other_paths}/>
    <Code title="Evidence Verification" value={row.evidence_verification}/>
    <Code title="Language–Action Consistency" value={row.language_action_consistency}/>
    <Code title="VLM 실제 생성 원문" value={row.raw_generated_answer}/>
  </div>;
  return <Decision row={row} showEvidence={evidence}/>;
}

export default function SceneReplay({ scene, data, approvals }) {
  const [time,setTime] = useState(0);
  const [selected,setSelected] = useState(0);
  const [comparison,setComparison] = useState(null);
  const [focus,setFocus] = useState(null);
  const video = useRef(null);
  const models = list(data.vlm_results).filter(row=>row.actual_run_verified===true &&
    typeof row.model_display_name==='string' && typeof row.engine_id==='string');
  const row = models[selected];
  const choices = models.map((model,index)=>({value:String(index),label:model.model_display_name}));
  const snap = {...data.tracks,...data.b05_m08,anchor_image_url:data.anchor_image};
  const best = list(data.ego_paths).filter(item=>item.planning_level!=='B'&&item.planning_level!=='LEVEL_B');
  const timed = list(data.ego_paths).filter(item=>['B','LEVEL_B'].includes(item.planning_level) &&
    item.timed_trajectory_verification==='VERIFIED' && Array.isArray(item.target_timestamps));
  return <div className="replay-content">
    <div className="media-grid">
      <div>
        <VideoPanel scenario={{video_url:data.observation_video}} videos={[]} snap={snap} mediaRef={video}
          highlightedVehicles={focus?[focus]:[]}/>
        {data.observation_video&&<FrameControls video={video} fps={scene.fps}/>}
      </div>
      <Topview snap={snap} candidates={best} row={row} seconds={time} highlightedVehicles={focus?[focus]:[]}/>
    </div>
    <Panel title="주변 차량의 미래 시점">
      {data.b05_m08 ? <Slider label="미래 시점" min={0} max={5} value={time} step={1} marks={phases}
        formatValue={value=>value?'+'+value+'초':'현재'} onChange={setTime}/>
        : <p className="minor">공개 승인된 B05·M08 예측이 없습니다.</p>}
    </Panel>
    <GraphPanel data={data} focus={focus} setFocus={setFocus}/>
    <CandidateTable items={best.map(({target_timestamps,...candidate})=>candidate)}/>
    {timed.length>0&&<Panel title="검증된 Level B 시간별 경로"><Code title="저장된 시각과 궤적" value={timed}/></Panel>}
    {models.length>0&&<div className="controls models">
      <Selector label="모델" value={String(selected)} options={choices}
        onChange={value=>{if(value!==null)setSelected(Number(value));}}/>
      {choices.length>1&&<Selector label="비교 모델" value={comparison} options={choices.filter(item=>Number(item.value)!==selected)}
        onChange={setComparison}/>}
    </div>}
    <div className={'model-grid'+(comparison!=null&&Number(comparison)!==selected?' compare':'')}>
      <ModelPanel row={row}/>
      {comparison!=null&&Number(comparison)!==selected&&<ModelPanel row={models[Number(comparison)]}/>}
    </div>
    <details className="credits"><summary>공개 자료 출처</summary><ul>
      {scene.assets.map(item=>{
        const entry=approvals.get(item.path);
        return <li key={item.path}>{entry.attribution} · {entry.license}</li>;
      })}
    </ul></details>
  </div>;
}
