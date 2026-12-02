const OBSERVED = '#73d9ec';
const FOCUS = '#f1cb79';
const WIDTH = 1280;
const HEIGHT = 540;

function position(actor, time) {
  const points = actor.history;
  const next = points.findIndex(point => point.t >= time);
  if (next === 0) return points[0];
  const right = next < 0 ? points.at(-1) : points[next];
  const left = next < 0 ? points.at(-2) : points[next - 1];
  const weight = (time - left.t) / (right.t - left.t);
  return {x: left.x + (right.x - left.x)*weight, z: left.z + (right.z - left.z)*weight};
}

export function frameAt(scene, index) {
  const time = index / scene.fps;
  const event = scene.events.findLast(item => item.t <= time);
  const actors = scene.actors.map(actor => ({
    id: actor.id,
    name: actor.name,
    ...position(actor, time),
    path: Array.from({length:6}, (_,seconds) => position(actor, time+seconds)),
  }));
  return {time,index,event,actors};
}

function polyline(ctx, points, stroke, width = 1, dash = []) {
  if (points.length < 2) return;
  ctx.beginPath();
  ctx.moveTo(points[0][0],points[0][1]);
  for (const [x,y] of points.slice(1)) ctx.lineTo(x,y);
  ctx.strokeStyle=stroke;
  ctx.lineWidth=width;
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.setLineDash([]);
}

function polygon(ctx, points, fill) {
  ctx.beginPath();
  ctx.moveTo(points[0][0],points[0][1]);
  for (const [x,y] of points.slice(1)) ctx.lineTo(x,y);
  ctx.closePath();
  ctx.fillStyle=fill;
  ctx.fill();
}

function label(ctx,text,x,y,color,size=14) {
  ctx.fillStyle=color;
  ctx.font='600 '+size+'px "Segoe UI", sans-serif';
  ctx.fillText(text,x,y);
}

function projection(x,z,bend=1) {
  const scale=110/(z+11);
  const turn=Math.pow(Math.min(110,z)/110,1.4)*180*bend;
  return [WIDTH*.51 + x*17*scale + turn,HEIGHT*.32 + scale*41];
}

function roadTrack(x,near=0,far=123) {
  return Array.from({length:32},(_,i)=>projection(x,near+(far-near)*i/31));
}

function vehicle(ctx,actor,active) {
  const [x,y]=projection(actor.x,actor.z);
  const w=290/(actor.z+9)*5;
  const h=w*.52;
  const boxColor=active ? FOCUS : OBSERVED;
  ctx.fillStyle='#101720';
  ctx.beginPath();
  ctx.ellipse(x,y+4,w*.7,h*.28,0,0,Math.PI*2);
  ctx.fill();
  polygon(ctx,[[x-w*.54,y],[x-w*.55,y-h*.65],[x-w*.38,y-h],[x+w*.39,y-h],
    [x+w*.54,y-h*.63],[x+w*.56,y]],'#202a36');
  polygon(ctx,[[x-w*.35,y-h*.9],[x+w*.35,y-h*.9],[x+w*.4,y-h*.61],[x-w*.4,y-h*.61]],'#657787');
  ctx.fillStyle='#e96863';
  ctx.fillRect(x-w*.5,y-h*.5,w*.21,3);
  ctx.fillRect(x+w*.29,y-h*.5,w*.21,3);
  ctx.strokeStyle=boxColor;
  ctx.lineWidth=active?2:.9;
  ctx.strokeRect(x-w*.69,y-h-8,w*1.38,h+13);
  label(ctx,actor.id,x+5,y-h-14,boxColor,active?18:14);
}

export function drawRoad(canvas,record,{title=true}={}) {
  const ctx=canvas.getContext('2d');
  ctx.save();
  ctx.scale(canvas.width/WIDTH,canvas.height/HEIGHT);
  const sky=ctx.createLinearGradient(0,0,0,HEIGHT*.68);
  sky.addColorStop(0,'#090e18');
  sky.addColorStop(.67,'#34475a');
  sky.addColorStop(1,'#0c111b');
  ctx.fillStyle=sky; ctx.fillRect(0,0,WIDTH,HEIGHT);
  const glow=ctx.createRadialGradient(994,144,0,994,144,355);
  glow.addColorStop(0,'#c0ccd241');
  glow.addColorStop(1,'#98bac300');
  ctx.fillStyle=glow; ctx.fillRect(0,0,WIDTH,320);
  polygon(ctx,[[0,214],[59,186],[132,169],[227,193],[293,177],[350,186],[412,164],[474,183],[630,178],[716,186],[814,164],[950,193],[1061,176],[1168,172],[1280,191],[1280,540],[0,540]],'#1b2a37');
  polygon(ctx,[[0,236],[157,210],[313,205],[450,221],[618,207],[810,210],[1014,199],[1280,218],[1280,540],[0,540]],'#0c1420');
  const left=roadTrack(-5.4), right=roadTrack(5.4);
  const asphalt=ctx.createLinearGradient(0,190,0,HEIGHT);
  asphalt.addColorStop(0,'#202934'); asphalt.addColorStop(1,'#13202b');
  polygon(ctx,[...left,...right.reverse()],asphalt);
  polyline(ctx,left,'#96adb49b',1.6);
  polyline(ctx,right,'#96adb49b',1.6);
  for (const boundary of [-1.72,1.72]) {
    const offset=record.time*4%7;
    for (let z=-offset;z<105;z+=7) {
      if (z+3<0) continue;
      const from=projection(boundary,Math.max(0,z));
      const to=projection(boundary,z+3);
      polyline(ctx,[from,to],'#c8d9e8ba',Math.max(1,3.2-z*.04));
    }
  }
  if (record.event.mode==='CONDITIONAL') {
    const near=roadTrack(-.88,0,27),far=roadTrack(.88,0,27);
    const fill=ctx.createLinearGradient(0,221,0,HEIGHT);
    fill.addColorStop(0,'#f1cb7904'); fill.addColorStop(1,'#f1cb7958');
    polygon(ctx,[...near,...far.reverse()],fill);
    polyline(ctx,near,'#f1cb7988',1.1);
    polyline(ctx,far,'#f1cb7988',1.1);
    for (const z of [4,7,11,16]) {
      const [x,y]=projection(0,z);
      const wing=105/(z+2);
      polyline(ctx,[[x-wing,y+5],[x,y-4],[x+wing,y+5]],'#ffdf98d8',2.4);
    }
  }
  for (const actor of record.actors) {
    const active=actor.id===record.event.target;
    const trace=actor.path.map(point=>projection(point.x,point.z));
    polyline(ctx,trace,active?'#f1cb79b4':'#73d9ec75',active?5:2,[5,5]);
  }
  for (const actor of [...record.actors].sort((a,b)=>b.z-a.z)) {
    vehicle(ctx,actor,actor.id===record.event.target);
  }
  const shade=ctx.createLinearGradient(0,HEIGHT*.75,0,HEIGHT);
  shade.addColorStop(0,'#0000'); shade.addColorStop(1,'#04070bbf');
  ctx.fillStyle=shade; ctx.fillRect(0,HEIGHT*.75,WIDTH,HEIGHT*.25);
  if (title) label(ctx,'VLS  /  FRONT VIEW',34,48,'#f5fafc',19);
  label(ctx,'ILLUSTRATIVE SCENARIO',WIDTH-258,HEIGHT-36,'#c7d8e5',13);
  ctx.restore();
}

export function drawGraph(canvas,record) {
  const ctx=canvas.getContext('2d');
  const w=canvas.width,h=canvas.height;
  const point=({x,z})=>[w*.5+x*w*.083,h*.85-z*h*.0105];
  ctx.fillStyle='#101722'; ctx.fillRect(0,0,w,h);
  for (let z=0;z<=65;z+=10) {
    polyline(ctx,[point({x:-5,z}),point({x:5,z})],'#263643',1);
  }
  for (const x of [-5,-1.75,1.75,5]) {
    polyline(ctx,[point({x,z:0}),point({x,z:70})],'#496071',1,x===-5||x===5?[]:[5,7]);
  }
  const ego=point({x:0,z:0});
  for (const actor of record.actors) {
    const active=actor.id===record.event.target;
    const current=point(actor);
    const color=active?FOCUS:OBSERVED;
    polyline(ctx,[ego,current],active?'#f1cb7998':'#73d9ec64',active?2.1:1);
    polyline(ctx,actor.path.map(point),color,active?3:2,[5,5]);
    for (const index of [1,3,5]) {
      const [x,y]=point(actor.path[index]);
      ctx.beginPath();ctx.arc(x,y,active?3.8:2.4,0,Math.PI*2);ctx.fillStyle=color;ctx.fill();
    }
    ctx.fillStyle=color;ctx.beginPath();ctx.roundRect(current[0]-8,current[1]-12,16,24,4);ctx.fill();
    label(ctx,actor.id,current[0]+13,current[1]+5,color,16);
  }
  const [a,b]=record.actors;
  polyline(ctx,[point(a),point(b)],'#8b9caf82',1,[4,5]);
  ctx.fillStyle='#edf7ff';ctx.beginPath();ctx.roundRect(ego[0]-8,ego[1]-12,16,24,4);ctx.fill();
  label(ctx,'EGO',ego[0]+16,ego[1]+5,'#edf7ff',14);
  label(ctx,'VLS  /  TEMPORAL GRAPH',24,34,'#f5fafc',17);
  label(ctx,'ILLUSTRATIVE SCENARIO',24,h-16,'#a0b5c9',12);
}
