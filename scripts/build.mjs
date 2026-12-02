import assert from 'node:assert/strict';
import { lstat, mkdir, readFile, readdir, realpath, rm, copyFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { join, relative, resolve, sep } from 'node:path';

const repo = await realpath(resolve(import.meta.dirname,'..'));
const site = join(repo,'site');
const out = join(repo,'dist');
const studio = join(repo,'studio-src');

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
  'assets/site.css','assets/site.js','assets/favicon.png','assets/road-example.webp','assets/graph-example.webp',
  'assets/road-example.webm','assets/visualization.mjs','data/illustration.json'
]);
for (const name of await filesUnder(site)) {
  assert(siteFiles.delete(name),'배포 대상에 등록되지 않은 제품 페이지 파일 '+name);
  const target=join(out,name);
  await mkdir(resolve(target,'..'),{recursive:true});
  await copyFile(join(site,name),target);
}
assert.equal(siteFiles.size,0,'제품 페이지 필수 파일 누락');

run(join(studio,'verify.mjs'));
run(join(studio,'node_modules/typescript/bin/tsc'),['--noEmit']);
run(join(studio,'node_modules/vite/bin/vite.js'),['build']);
run(join(studio,'verify.mjs'),['--built']);
await mkdir(join(out,'presentation'));
await copyFile(join(out,'studio/index.html'),join(out,'presentation/index.html'));

const list=[];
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
  const bytes=await readFile(join(out,name));
  if(textPaths.test(name)){
    const text=bytes.toString('utf8');
    assert(!prohibited.some(pattern=>pattern.test(text)),'공개 제외 내용이 빌드에 포함됐습니다. '+name);
  }
  const scope = name.startsWith('studio/data/replay/') ? 'APPROVED_RESEARCH_REPLAY'
    : name.includes('example.') || name==='data/illustration.json' ? 'SELF_PRODUCED_ILLUSTRATION'
    : 'PUBLIC_SITE';
  list.push({path:name,scope,bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});
}
const manifest = {version:1,base:'/VLS/',scope:'PUBLIC_STATIC_SITE',
  entries:list};
await writeFile(join(out,'PUBLIC_FILE_MANIFEST.json'),JSON.stringify(manifest,null,2)+'\n');
console.log('VLS /VLS/ build verified',list.length,'published files');
