import assert from 'node:assert/strict';
import { lstat, mkdir, readFile, readdir, realpath, rm, copyFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { join, relative, resolve, sep } from 'node:path';
import { illustrationMedia } from '../site/assets/content.mjs';

const repo = await realpath(resolve(import.meta.dirname,'..'));
const site = join(repo,'site');
const out = join(repo,'dist');
const studio = join(repo,'studio-src');
const stageNames = ['original', 'prediction', 'intelligence'];

async function filesUnder(root, directory = root) {
  const paths = [];
  for (const entry of await readdir(directory,{withFileTypes:true})) {
    const item = join(directory,entry.name);
    const stat = await lstat(item);
    assert(!stat.isSymbolicLink(),'빌드에서 재분석 경로를 사용할 수 없습니다.');
    if (stat.isDirectory()) paths.push(...await filesUnder(root,item));
    else {
      assert(stat.isFile(),'공개 빌드는 일반 파일을 요구합니다.');
      paths.push(relative(root,item).split(sep).join('/'));
    }
  }
  return paths.sort();
}

function run(path,args = []) {
  const result=spawnSync(process.execPath,[path,...args],{cwd:studio,stdio:'inherit'});
  if(result.error) throw result.error;
  assert.equal(result.status,0,'빌드 검증 실패 '+path);
}

try {
  const existing = await realpath(out);
  assert(existing===out && !(await lstat(out)).isSymbolicLink(),'검증되지 않은 빌드 경로');
  await rm(out,{recursive:true});
} catch(error) {
  if(error.code!=='ENOENT') throw error;
}
await mkdir(out);

const siteFiles = new Set([
  '.nojekyll','index.html','technology/index.html','experience/index.html','research/index.html',
  'assets/site.css','assets/site.js','assets/favicon.png','assets/visualization.mjs','assets/content.mjs',
  'assets/research-replay.css','assets/research-replay.mjs','assets/research-compare.mjs','assets/research-decision.mjs',
  'assets/research-prevention.mjs', 'assets/research-depth.mjs',
  'assets/experience-redirect.js','data/illustration.json',
  ...illustrationMedia.keys(),
]);
for (const name of await filesUnder(site)) {
  assert(siteFiles.delete(name),'배포 대상에 등록되지 않은 제품 페이지 파일 '+name);
  const target=join(out,name);
  const source=join(site,name);
  await mkdir(resolve(target,'..'),{recursive:true});
  if (/\.(?:html|css|[cm]?js|json)$/i.test(name)) {
    const text=await readFile(source,'utf8');
    await writeFile(target,text.replaceAll('\r\n','\n'),'utf8');
  } else {
    await copyFile(source,target);
  }
}
assert.equal(siteFiles.size,0,'제품 페이지 필수 파일 누락');

run(join(studio,'verify.mjs'));
run(join(studio,'node_modules/typescript/bin/tsc'),['--noEmit']);
run(join(studio,'node_modules/vite/bin/vite.js'),['build']);
run(join(studio,'verify.mjs'),['--built']);
await mkdir(join(out,'presentation'));
const studioHtml=await readFile(join(out,'studio/index.html'),'utf8');
const experienceFile = join(out, 'experience/index.html');
const experienceHtml = await readFile(experienceFile, 'utf8');
const bundleAssets = studioHtml.split('\n').filter(line => /<(?:script|link)\b.*\/VLS\/studio\/assets\//.test(line.trim()));
assert(bundleAssets.some(line => line.includes('<script') && line.includes('type="module"')), 'Experience 실행 모듈 누락');
assert(experienceHtml.includes('<!-- experience-assets -->'), 'Experience 실행 지점 누락');
await writeFile(experienceFile, experienceHtml.replace('<!-- experience-assets -->', bundleAssets.join('\n')));

function alias(presentation) {
  const target = '/VLS/experience/' + (presentation ? '?view=fullscreen' : '') + '#scenario-explorer';
  return `<!doctype html>
<html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Experience — VLS</title><link rel="canonical" href="https://minun001.github.io/VLS/experience/">
<script src="/VLS/assets/experience-redirect.js" defer></script></head>
<body><main><p><a href="${target}">VLS Experience 열기</a></p></main></body></html>
`;
}
await writeFile(join(out,'studio/index.html'),alias(false));
await writeFile(join(out,'presentation/index.html'),alias(true));

// Keep metadata copied by Vite identical across Git checkout line endings.
const [approval,replay]=await Promise.all(['PUBLIC_DATA_APPROVAL_MANIFEST.json','PUBLIC_REPLAY_MANIFEST.json'].map(async name => {
  const file=join(out,'studio/data',name);
  const contents=await readFile(file,'utf8');
  const normalized=contents.replaceAll('\r\n','\n');
  if (normalized!==contents) await writeFile(file,normalized,'utf8');
  return JSON.parse(normalized);
}));
const actualByPath=new Map(approval.entries.map(entry=>['studio/'+entry.path,entry]));
const scenarioByPath=new Map(replay.scenes.flatMap(scene=>scene.assets.map(asset=>['studio/'+asset.path,scene])));
const mediaType=path=>/\.(?:mp4|webm)$/.test(path)?'video':/\.(?:png|jpg|webp)$/.test(path)?'image':'data';
const contentType=path=>({'.mp4':'video/mp4','.webm':'video/webm','.webp':'image/webp','.png':'image/png',
  '.jpg':'image/jpeg','.json':'application/json'})[path.slice(path.lastIndexOf('.'))];
const list=[];
const publicModelCodes=/(?<![A-Za-z0-9_])(?:[ABM]0[2458]|E(?:3|50|100)|Q-L[0-9]+-V[0-9]+|Phase\d{2,})(?![A-Za-z0-9_])/u;
const experimentLabels=/(?:Ego Action LoRA|Context V\d+|Reconstruction V\d+|Run ID|Checkpoint|Adapter ID)\b/i;
const textPaths=/\.(?:html|css|[cm]?js|json|md|txt)$/i;
const prohibited=[
  /(?:ghp_|gho_|github_pat_)[A-Za-z0-9_]{20,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(?:ssh-(?:rsa|ed25519) )AAAA[A-Za-z0-9+/]{20,}/,
  /(?:127\.0\.0\.1:\d+|server-39|\/home\/(?:min_hs|hdd1)|[A-Z]:\\Users\\|\/(?:prototype|timeline)\?run=)/i,
  /\.(?:safetensors|ckpt|pt|pth|sqlite|jsonl)\b/i,
];
for(const name of await filesUnder(out)){
  if(name==='.nojekyll') continue;
  assert(!/\.(?:map|log|jsonl|safetensors|sqlite|ckpt)$/i.test(name),'공개할 수 없는 빌드 파일 '+name);
  const bytes=await readFile(join(out,name));
  if(textPaths.test(name)){
    const text=bytes.toString('utf8');
    assert(!prohibited.some(pattern=>pattern.test(text)),'공개 제외 내용이 빌드에 포함됐습니다. '+name);
    // Generated bundles share identifiers with dependency code. Match displayed string boundaries there.
    const content=name.includes('/assets/') && name.endsWith('.js')
      ? [...text.matchAll(/(["'`])([^\r\n]{0,250}?)\1/g)].map(match=>match[2]).join('\n') : text;
    assert(!(publicModelCodes.test(content)||experimentLabels.test(content)),'공개 기술명 점검이 필요합니다. '+name);
  }
  const example=illustrationMedia.get(name);
  const actual=actualByPath.get(name);
  if(name.startsWith('studio/data/replay/')) assert(actual,'공개 승인된 Replay 파일이 아닙니다. '+name);
  const scope = actual ? 'APPROVED_RESEARCH_REPLAY'
    : example || name==='data/illustration.json' ? 'SELF_PRODUCED_ILLUSTRATION'
    : 'PUBLIC_SITE';
  const publishing = example ? {
    classification:'ILLUSTRATIVE', approvalStatus:'VLS_ORIGINAL_FOR_WEBSITE', attribution:'VLS', license:'VLS 웹사이트 게시용',
    scenarioType:'product_explanation', ...example,
  } : actual ? {
    classification:'ACTUAL_RESEARCH', approvalStatus:actual.status, attribution:actual.attribution, license:actual.license,
    scene:scenarioByPath.get(name)?.label, scenarioType:scenarioByPath.get(name)?.category,
  } : name==='data/illustration.json' ? {
    classification:'ILLUSTRATIVE', approvalStatus:'VLS_ORIGINAL_FOR_WEBSITE', attribution:'VLS', license:'VLS 웹사이트 게시용',
    scene:'공개 Studio 사용 예시', scenarioType:'product_explanation', stages:stageNames,
  } : null;
  list.push({path:name,scope,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex'),
    ...(publishing&&{media:{type:mediaType(name),contentType:contentType(name),...publishing}})});
}
const manifest = {version:1,base:'/VLS/',scope:'PUBLIC_STATIC_SITE', approvedResearchFileCount:actualByPath.size,
  entries:list};
await writeFile(join(out,'PUBLIC_FILE_MANIFEST.json'),JSON.stringify(manifest,null,2)+'\n');
console.log('VLS /VLS/ build verified',list.length,'published files');
