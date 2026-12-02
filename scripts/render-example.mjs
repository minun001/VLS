import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const site = resolve(import.meta.dirname,'../site');
const require = createRequire(resolve(import.meta.dirname,'../studio-src/package.json'));
const { chromium } = require('playwright');
const script = await readFile(resolve(site,'assets/visualization.mjs'),'utf8');
const scene = JSON.parse(await readFile(resolve(site,'data/illustration.json'),'utf8'));
const browser = await chromium.launch({channel:'chrome',headless:true,args:['--autoplay-policy=no-user-gesture-required']});
try {
  const page = await browser.newPage({viewport:{width:1280,height:720}});
  await page.setContent('<canvas id="film" width="1280" height="720"></canvas><canvas id="graph" width="950" height="600"></canvas>');
  await page.addScriptTag({type:'module',content:script+'\nwindow.illustration={drawGraph,drawRoad,frameAt};'});
  await page.waitForFunction(()=>Boolean(window.illustration));
  const output = await page.evaluate(async scene=>{
    const {drawRoad,drawGraph,frameAt}=window.illustration;
    const canvas=document.getElementById('film');
    const graph=document.getElementById('graph');
    function draw(time) {
      const frame=frameAt(scene,Math.min(scene.duration*scene.fps-1,Math.floor(time*scene.fps)));
      drawRoad(canvas,frame,{title:false});
      drawGraph(graph,frame);
      const ctx=canvas.getContext('2d');
      ctx.fillStyle='#101722';
      ctx.fillRect(920,298,322,271);
      ctx.strokeStyle='#527183';
      ctx.strokeRect(920,298,322,271);
      ctx.drawImage(graph,923,302,316,263);
      ctx.fillStyle='#ffffff';
      ctx.font='600 19px "Segoe UI", sans-serif';
      ctx.fillText('VLS  /  TECHNICAL VISUALIZATION',36,52);
      ctx.font='600 16px "Segoe UI", sans-serif';
      ctx.fillStyle='#ffffff';
      ctx.fillText(frame.event.mode==='ABSTAIN'?'ILLUSTRATION  /  ABSTAIN':'ILLUSTRATION  /  CONDITIONAL',36,660);
    }
    draw(4.5);
    const poster=canvas.toDataURL('image/webp',.94);
    const graphImage=graph.toDataURL('image/webp',.94);
    const mimeType=['video/webm;codecs=vp9','video/webm;codecs=vp8'].find(type=>MediaRecorder.isTypeSupported(type));
    if(!mimeType) throw new Error('WebM recording is unavailable');
    const stream=canvas.captureStream(24);
    const recorder=new MediaRecorder(stream,{mimeType,videoBitsPerSecond:3400000});
    const chunks=[];
    recorder.ondataavailable=event=>{if(event.data.size) chunks.push(event.data);};
    const stopped=new Promise((resolve,reject)=>{recorder.onstop=resolve;recorder.onerror=reject;});
    draw(0);
    recorder.start();
    const origin=performance.now();
    await new Promise(resolve=>{
      function tick(now) {
        const elapsed=(now-origin)/1000;
        if(elapsed>=scene.duration){resolve();return;}
        draw(Math.max(0,elapsed));
        requestAnimationFrame(tick);
      }
      requestAnimationFrame(tick);
    });
    recorder.stop();
    await stopped;
    stream.getTracks().forEach(track=>track.stop());
    const file=new Blob(chunks,{type:mimeType});
    const video=await new Promise((resolve,reject)=>{
      const reader=new FileReader();
      reader.onload=()=>resolve(reader.result);
      reader.onerror=reject;
      reader.readAsDataURL(file);
    });
    return {poster,graphImage,video};
  },scene);
  for(const [name,value] of [
    ['road-example.webp',output.poster],['graph-example.webp',output.graphImage],['road-example.webm',output.video]
  ]) {
    const content=Buffer.from(value.split(',')[1],'base64');
    if(content.length<1024) throw new Error('렌더 데이터가 비어 있습니다. '+name);
    await writeFile(resolve(site,'assets',name),content);
    console.log(name,content.length);
  }
} finally {
  await browser.close();
}
