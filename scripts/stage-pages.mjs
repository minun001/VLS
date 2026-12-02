import assert from 'node:assert/strict';
import { lstat, realpath, readFile, cp, rm } from 'node:fs/promises';
import { resolve, join } from 'node:path';

const repo=await realpath(resolve(import.meta.dirname,'..'));
const sources=join(repo,'dist');
const target=join(repo,'docs');

async function release(directory) {
  const manifest=JSON.parse(await readFile(join(directory,'PUBLIC_FILE_MANIFEST.json'),'utf8'));
  assert.equal(manifest.base,'/VLS/','VLS 배포 산출물만 사용할 수 있습니다.');
  assert.equal(manifest.scope,'PUBLIC_STATIC_SITE');
}

assert.equal(await realpath(sources),sources);
assert(!(await lstat(sources)).isSymbolicLink());
await release(sources);

try {
  assert.equal(await realpath(target),target);
  assert(!(await lstat(target)).isSymbolicLink());
  await release(target);
  await rm(target,{recursive:true});
} catch(error) {
  if(error.code!=='ENOENT') throw error;
  // An absent target is safe. A partial existing tree must be reviewed before replacing it.
  if(await lstat(target).then(()=>true,()=>false)) throw error;
}
await cp(sources,target,{recursive:true});
console.log('GitHub Pages artifact: docs/');
