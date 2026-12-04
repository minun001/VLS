import React, { useRef, useState } from 'react';
import { comparisonStages } from '../../site/assets/visualization.mjs';

export function StageTabs({ layer, onChange, controls, available }) {
  const tabs = useRef(null);
  const stages = available ? comparisonStages.filter(item => available.includes(item.id)) : comparisonStages;
  const selected = layer === 'perception' ? 'original' : layer === 'spatial' ? 'prediction' : layer;
  function keyboard(event) {
    const active = stages.findIndex(item => item.id === selected);
    let next;
    if (event.key === 'ArrowLeft') next = (active + stages.length - 1) % stages.length;
    if (event.key === 'ArrowRight') next = (active + 1) % stages.length;
    if (event.key === 'Home') next = 0;
    if (event.key === 'End') next = stages.length - 1;
    if (next === undefined) return;
    event.preventDefault();
    onChange(stages[next].id);
    tabs.current.children[next]?.focus();
  }
  return <div ref={tabs} className="visual-stages" role="tablist" aria-label="시각화 단계" onKeyDown={keyboard}>
    {stages.map(item => <button type="button" role="tab" key={item.id} id={controls + '-' + item.id}
      aria-selected={item.id === selected} tabIndex={item.id === selected ? 0 : -1} aria-controls={controls}
      onClick={() => onChange(item.id)}>{item.label}</button>)}
  </div>;
}

export function MediaChoices({ value, onChange, options }) {
  return <div className="experience-media-controls" role="group" aria-label="미디어 유형">
    {options.map(([id, label]) => <button key={id} className="compact-control" type="button"
      aria-pressed={value === id} onClick={() => onChange(id)}>{label}</button>)}
  </div>;
}

export function VideoMedia({ src, poster, label, videoRef, onError, chapters, overlay }) {
  const local = useRef(null);
  const ref = videoRef ?? local;
  const [speed, setSpeed] = useState(1);
  const [active, setActive] = useState(0);
  const [failed, setFailed] = useState(false);
  function seek(seconds) {
    if (!ref.current || !Number.isFinite(ref.current.duration)) return;
    ref.current.currentTime = seconds;
    void ref.current.play().catch(() => {});
  }
  return <>
    {failed && <p role="alert">영상을 불러올 수 없습니다.</p>}
    <div className="experience-video-frame">
      <video ref={ref} src={src} poster={poster} controls playsInline preload="metadata" aria-label={label} hidden={failed}
        onError={() => { setFailed(true); onError?.(); }}
        onTimeUpdate={event => {
          if (chapters) setActive(chapters.findLastIndex(([time]) => time <= event.currentTarget.currentTime));
        }}/>
      {!failed && overlay}
    </div>
    {!failed && <div className="experience-video-controls">
      <label className="speed-control"><span>속도</span><select aria-label="영상 재생 속도" value={speed} onChange={event => {
        const rate = Number(event.target.value);
        ref.current.playbackRate = rate;
        setSpeed(rate);
      }}><option value={0.5}>0.5×</option><option value={1}>1×</option>
        <option value={1.5}>1.5×</option><option value={2}>2×</option></select></label>
      {chapters && <div className="experience-chapters" role="group" aria-label="시연 영상 챕터">
        {chapters.map(([time, label], index) => <button key={time} type="button" className="compact-control"
          aria-current={active === index ? 'true' : undefined} onClick={() => seek(time)}>{label}</button>)}
      </div>}
    </div>}
  </>;
}

export function ImageTools({ source, name }) {
  const dialog = useRef(null);
  const [image, setImage] = useState(null);
  function enlarge() {
    const item = source();
    if (!item) return;
    setImage(item);
    dialog.current.showModal();
  }
  function download() {
    const item = source();
    if (!item) return;
    const link = document.createElement('a');
    link.href = item;
    link.download = name;
    link.click();
  }
  return <div className="experience-image-tools">
    <button className="compact-control" type="button" onClick={enlarge}>이미지 확대</button>
    <button className="compact-control" type="button" onClick={download}>이미지 다운로드</button>
    <dialog ref={dialog} className="experience-image-dialog" aria-label="시연 이미지 확대">
      <form method="dialog"><button className="compact-control" type="submit">닫기</button></form>
      {image && <img src={image} alt="선택한 시연의 확대 이미지"/>}
    </dialog>
  </div>;
}
