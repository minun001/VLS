import React, { useEffect, useRef, useState } from 'react';
import { drawGraph, drawRoad, frameAt } from '../../site/assets/visualization.mjs';

function loadScene(project,signal) {
  return fetch(new URL('data/illustration.json',project),{signal,credentials:'omit'}).then(async response => {
    if(!response.ok) throw new Error('예시 데이터 HTTP '+response.status);
    const data=await response.json();
    if(data.version!==1 || data.source!=='SELF_PRODUCED_ILLUSTRATION' || !data.fps || !data.actors?.length || !data.events?.length) {
      throw new Error('예시 데이터 형식을 확인하세요.');
    }
    return data;
  });
}

function ExampleRecord({ record, view }) {
  const prediction = view==='prediction';
  const observedRole = actor => actor.id==='A'?'동일 차로 전방':actor.id==='C'?'좌측 인접 차로':actor.x>2.8?'우측 인접 차로':'우측 차로 경계 인근';
  return <div className="record-list" aria-label={prediction?'Prediction TKG 예시':'Observation TKG 예시'}>
    {record.actors.map(actor=><div key={actor.id}>
      <code>{prediction?'P':'O'}-{record.index+1}-{actor.id}</code>
      <span>{prediction?'차량 '+actor.id+' · +1 / +3 / +5초 표시':'Ego → 차량 '+actor.id+' · '+observedRole(actor)}</span>
    </div>)}
  </div>;
}

export default function Illustration({ project }) {
  const [scene,setScene] = useState(null);
  const [error,setError] = useState('');
  const [index,setIndex] = useState(0);
  const [playing,setPlaying] = useState(false);
  const [view,setView] = useState('observation');
  const [immersive,setImmersive] = useState(false);
  const [fallback,setFallback] = useState(false);
  const presentation=useRef(null);
  const road=useRef(null);
  const graph=useRef(null);
  const last=scene ? scene.duration*scene.fps-1 : 0;
  const record=scene ? frameAt(scene,index) : undefined;

  useEffect(() => {
    const controller = new AbortController();
    loadScene(project,controller.signal).then(setScene).catch(failure => {
      if (failure.name!=='AbortError') setError(failure.message);
    });
    return () => controller.abort();
  },[project]);
  useEffect(() => {
    if(!scene||!playing||index>=last) return;
    const timer=setTimeout(()=>setIndex(index+1),1000/scene.fps);
    return ()=>clearTimeout(timer);
  },[scene,playing,index,last]);
  useEffect(() => {
    if (!record) return;
    drawRoad(road.current,record);
    drawGraph(graph.current,record);
  },[scene,index]);
  useEffect(() => {
    const fullscreenChange = () => setImmersive(document.fullscreenElement===presentation.current);
    const escape = event => {if(event.key==='Escape') setFallback(false);};
    document.addEventListener('fullscreenchange',fullscreenChange);
    document.addEventListener('keydown',escape);
    return () => {
      document.removeEventListener('fullscreenchange',fullscreenChange);
      document.removeEventListener('keydown',escape);
    };
  },[]);

  async function fullScreen() {
    if(immersive) { await document.exitFullscreen(); return; }
    if(fallback) {setFallback(false);return;}
    if(presentation.current.requestFullscreen) {
      try {await presentation.current.requestFullscreen();return;} catch {}
    }
    setFallback(true);
  }
  function seek(value) {
    setPlaying(false);
    setIndex(Math.max(0,Math.min(last,Number(value))));
  }
  function play() {
    if(index===last) {setIndex(0);setPlaying(true);} else setPlaying(!playing);
  }
  if (!record) return <p className="public-empty" role={error?'alert':'status'}>{error||'정적 예시 데이터를 읽고 있습니다.'}</p>;
  return <section className={'example-panel'+(fallback?' expanded':'')} ref={presentation} aria-label="VLS 예시 재생" data-mode={record.event.mode}>
    <header className="example-heading">
      <div><p className="example-source">자체 제작 시각화 예시</p><h2>{scene.label}</h2></div>
      <button className="compact-control" type="button" onClick={fullScreen} aria-pressed={immersive||fallback}>{immersive||fallback?'전체 화면 종료':'전체 화면'}</button>
    </header>
    <div className="canvas-grid">
      <figure><canvas ref={road} width="1280" height="540" aria-label="자체 제작 전방 AR 장면"/>
        <figcaption>전방 시점 · Ego 안내와 주변 차량 예상 이동</figcaption></figure>
      <figure><canvas ref={graph} width="560" height="540" aria-label="Ego 차량이 포함된 시공간 교통 그래프 예시"/>
        <figcaption>Topview · 실선 관측 관계 · 점선 미래 예시</figcaption></figure>
    </div>
    <div className="scrub-area">
      <div className="transport">
        <button type="button" onClick={play} className="compact-control" aria-label={playing&&index!==last?'일시정지':'재생'}>{playing&&index!==last?'일시정지':'재생'}</button>
        <button type="button" onClick={()=>seek(index-1)} className="compact-control" aria-label="이전 프레임" disabled={index===0}>‹</button>
        <button type="button" onClick={()=>seek(index+1)} className="compact-control" aria-label="다음 프레임" disabled={index===last}>›</button>
      </div>
      <input type="range" min="0" max={last} step="1" value={index} onChange={event=>seek(event.target.value)} aria-label="프레임 탐색"/>
      <output className="clock" aria-label="현재 프레임">{record.time.toFixed(2)}초 · {index+1}/{last+1}</output>
    </div>
    <div className="example-details">
      <div className="example-decision">
        <p className="example-source">예시 판단 표시</p>
        <h3>{record.event.title}</h3><p>{record.event.detail}</p>
        <span className="decision-state">{record.event.mode==='ABSTAIN'?'ABSTAIN · 판단 보류':'CONDITIONAL · 조건부'}</span>
      </div>
      <div className="example-graph">
        <div className="record-tabs" aria-label="예시 관계 출처">
          <button className="compact-control" aria-pressed={view==='observation'} onClick={()=>setView('observation')}>Observation TKG</button>
          <button className="compact-control" aria-pressed={view==='prediction'} onClick={()=>setView('prediction')}>Prediction TKG</button>
        </div>
        <ExampleRecord record={record} view={view}/>
      </div>
    </div>
  </section>;
}
