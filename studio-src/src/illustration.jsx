import React, { useEffect, useRef, useState } from 'react';
import { drawGraph, drawInteraction, drawRoad, frameAt } from '../../site/assets/visualization.mjs';

const layers=[
  ['original','Original','예시의 전방 장면'],
  ['perception','Perception','도로 영역과 차로, 차량을 확인합니다.'],
  ['spatial','Spatial','자차와 주변 차량의 상대 위치 및 관측 관계를 확인합니다.'],
  ['prediction','Prediction','미래 차량 움직임과 두 주변 차량의 관계를 살펴봅니다.'],
  ['intelligence','Intelligence','조건부 대응과 판단 보류를 각 시점에서 확인합니다.'],
];
const stages=[
  ['Perceive','perception'],['Represent','spatial'],['Predict','prediction'],
  ['Understand','prediction'],['Decide','intelligence'],['Explain','intelligence'],
];

function useScene(project) {
  const [scene,setScene]=useState(null);
  const [unavailable,setUnavailable]=useState(false);
  useEffect(()=>{
    const request=new AbortController();
    fetch(new URL('data/illustration.json',project),{credentials:'omit',signal:request.signal})
      .then(response=>{
        if(!response.ok) throw new Error();
        return response.json();
      }).then(value=>{
        if(value.version!==1||value.source!=='SELF_PRODUCED_ILLUSTRATION'||!value.actors?.length||!value.events?.length||value.fps<=0) throw new Error();
        setScene(value);
      }).catch(error=>{if(error.name!=='AbortError') setUnavailable(true);});
    return ()=>request.abort();
  },[project]);
  return {scene,unavailable};
}

function TrafficRecord({record,predicted}) {
  const role=actor=>actor.x<-1.7?'좌측 인접 차로':actor.x>2.8?'우측 인접 차로':
    actor.x>1.7?'우측 차로 경계 인근':'동일 차로 전방';
  return <ul className="traffic-record" aria-label={predicted?'Prediction TKG 예시':'Observation TKG 예시'}>
    {record.actors.map(actor=><li key={actor.id}>
      <strong>차량 {actor.id}</strong><span>{predicted?'+1초 · +3초 · +5초 예상 위치':role(actor)}</span>
    </li>)}
  </ul>;
}

export default function Illustration({ project, presenting=false }) {
  const {scene,unavailable}=useScene(project);
  const [index,setIndex]=useState(0);
  const [playing,setPlaying]=useState(false);
  const [layer,setLayer]=useState(presenting?'perception':'intelligence');
  const [stage,setStage]=useState(0);
  const [predicted,setPredicted]=useState(false);
  const [immersive,setImmersive]=useState(false);
  const [fallback,setFallback]=useState(false);
  const panel=useRef(null);
  const road=useRef(null);
  const graph=useRef(null);
  const interaction=useRef(null);
  const last=scene?scene.fps*scene.duration-1:0;
  const record=scene?frameAt(scene,index):undefined;

  useEffect(()=>{
    if(!scene||!playing) return;
    const steady=performance.now();
    let id;
    function advance(now) {
      const next=Math.min(last,index+Math.floor((now-steady)*scene.fps/1000));
      setIndex(next);
      if(next<last) id=requestAnimationFrame(advance);
      else setPlaying(false);
    }
    id=requestAnimationFrame(advance);
    return ()=>cancelAnimationFrame(id);
  },[scene,playing,last]);

  useEffect(()=>{
    if(!scene) return;
    const frame=frameAt(scene,index);
    drawRoad(road.current,frame,{layer});
    drawGraph(graph.current,frame,{layer});
    if(interaction.current) drawInteraction(interaction.current,frame);
  },[scene,index,layer]);

  useEffect(()=>{
    const listener=()=>setImmersive(document.fullscreenElement===panel.current);
    document.addEventListener('fullscreenchange',listener);
    return ()=>document.removeEventListener('fullscreenchange',listener);
  },[]);

  function seek(value) {
    setPlaying(false);
    setIndex(Math.max(0,Math.min(last,Number(value))));
  }
  function play() {
    if(index===last) {
      setIndex(0);
      setPlaying(true);
    } else {
      setPlaying(!playing);
    }
  }
  async function fullScreen() {
    if(immersive) {await document.exitFullscreen();return;}
    if(fallback) {setFallback(false);return;}
    if(panel.current?.requestFullscreen) {
      try {await panel.current.requestFullscreen();return;} catch {}
    }
    setFallback(true);
  }

  useEffect(()=>{
    if(!scene) return;
    const keydown=event=>{
      if(event.defaultPrevented||event.altKey||event.ctrlKey||event.metaKey||
        event.target?.matches?.('input,textarea,select,button,a,[contenteditable]')) return;
      if(event.code==='Space') {event.preventDefault();play();}
      else if(event.key==='ArrowLeft') {event.preventDefault();seek(index-(event.shiftKey?scene.fps:1));}
      else if(event.key==='ArrowRight') {event.preventDefault();seek(index+(event.shiftKey?scene.fps:1));}
      else if(event.key.toLowerCase()==='f') {event.preventDefault();void fullScreen();}
      else if(event.key==='Escape') setFallback(false);
    };
    window.addEventListener('keydown',keydown);
    return ()=>window.removeEventListener('keydown',keydown);
  });

  if(!record) return <p className="public-empty" role={unavailable?'alert':'status'}>
    {unavailable?'시각화 예시를 열 수 없습니다.':'장면을 준비하고 있습니다.'}</p>;
  const conditional=record.event.mode==='CONDITIONAL';
  const selectedLayer=layers.find(item=>item[0]===layer);
  return <section className={'example-panel'+(fallback?' expanded':'')+(presenting?' presenting':'')} ref={panel}
    aria-label="VLS 예시 재생" data-mode={record.event.mode} data-layer={layer} data-frame-index={index}>
    <header className="example-heading">
      <div><p className="example-source">자체 제작 시각화 예시</p><h2>{scene.label}</h2></div>
      <button className="compact-control" type="button" onClick={fullScreen} aria-pressed={immersive||fallback}>
        {immersive||fallback?'전체 화면 종료':'전체 화면'}</button>
    </header>
    <div className="visual-stages" role="group" aria-label={presenting?'VLS 처리 단계':'전방 표시 레이어'}>
      {presenting
        ?stages.map(([label,view],position)=><button type="button" key={label} aria-pressed={position===stage}
            onClick={()=>{setStage(position);setLayer(view);}}>{label}</button>)
        :layers.map(([view,label])=><button type="button" key={view} aria-pressed={layer===view}
            onClick={()=>setLayer(view)}>{label}</button>)}
    </div>
    <div className="canvas-grid">
      <figure><canvas ref={road} width="1280" height="540" aria-label="동일 기준 시각의 전방 장면과 AR 예시"/>
        <figcaption>{selectedLayer[2]}</figcaption></figure>
      <figure><canvas ref={graph} width="560" height="540" aria-label="Ego와 주변 차량의 교통 그래프 예시"/>
        <figcaption><span className="legend-key observed">관측 관계</span>
          {(layer==='prediction'||layer==='intelligence')&&<span className="legend-key predicted">미래 예측</span>}
          {layer==='intelligence'&&<span className="legend-key advisory">주의 대상</span>}
        </figcaption></figure>
    </div>
    <div className="scrub-area">
      <div className="transport">
        <button type="button" onClick={play} className="compact-control" aria-label={playing?'일시정지':'재생'}>{playing?'일시정지':'재생'}</button>
        <button type="button" onClick={()=>seek(index-1)} className="compact-control" aria-label="이전 프레임" disabled={index===0}>‹</button>
        <button type="button" onClick={()=>seek(index+1)} className="compact-control" aria-label="다음 프레임" disabled={index===last}>›</button>
      </div>
      <input type="range" min="0" max={last} step="1" value={index} onChange={event=>seek(event.target.value)} aria-label="프레임 탐색"/>
      <output className="clock" aria-label="현재 재생 시각">{record.time.toFixed(2)}초 / {scene.duration.toFixed(2)}초</output>
    </div>
    <div className="traffic-events" role="group" aria-label="예시 판단 전환 시점">
      {scene.events.map(event=><button type="button" key={event.t} aria-pressed={event===record.event}
        onClick={()=>seek(Math.ceil(event.t*scene.fps))}>{event.t.toFixed(1)}초 <span>{event.title}</span></button>)}
    </div>
    <div className="example-details">
      <div className="example-decision">
        <p className="example-source">예시 주행 대응</p>
        <h3>{record.event.title}</h3>
        <dl className="advisory-summary">
          <div><dt>횡방향</dt><dd>{conditional?'조건부 차로 유지':'방향 판단 보류'}</dd></div>
          <div><dt>종방향</dt><dd>속도 판단 보류</dd></div>
          <div><dt>주의 대상</dt><dd>차량 {record.event.target}</dd></div>
        </dl>
        <p>{record.event.detail}</p>
      </div>
      <div className="example-graph">
        <div className="record-tabs" role="group" aria-label="예시 관계 출처">
          <button className="compact-control" type="button" aria-pressed={!predicted} onClick={()=>setPredicted(false)}>Observation TKG</button>
          <button className="compact-control" type="button" aria-pressed={predicted} onClick={()=>setPredicted(true)}>Prediction TKG</button>
        </div>
        <TrafficRecord record={record} predicted={predicted}/>
      </div>
    </div>
    {!presenting&&<figure className="interaction-chart">
      <h3>미래 차량 상호작용</h3>
      <canvas ref={interaction} width="780" height="249" aria-label={'차량 '+record.interaction.pair.join('와 ')+'의 예시 상대 거리'}/>
      <figcaption><span className="legend-key observed">과거 관측 예시</span>
        <span className="legend-key predicted">미래 예측 예시</span><span>거리 · 예시 단위</span></figcaption>
    </figure>}
    {presenting&&<p className="presentation-keys">Space 재생 · ← → 탐색 · F 전체 화면 · Esc 닫기</p>}
  </section>;
}
