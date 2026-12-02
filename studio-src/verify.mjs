import assert from 'node:assert/strict';
import { readFile, readdir, lstat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { resolve, relative, sep } from 'node:path';
import { approvedCatalogue, catalogueFile, approvalFile } from './src/replay-contract.ts';

const root = resolve(import.meta.dirname, process.argv.includes('--built') ? '../dist/studio' : 'public');
const data = resolve(root, 'data');
const readJson = async path => JSON.parse(await readFile(resolve(root, path), 'utf8'));
const { catalogue, approved } = approvedCatalogue(await readJson(catalogueFile), await readJson(approvalFile));
const files = [];
async function walk(directory) {
  for (const entry of await readdir(directory, {withFileTypes:true})) {
    const path = resolve(directory, entry.name);
    assert(!(await lstat(path)).isSymbolicLink(), '재분석 경로는 배포에 사용할 수 없습니다.');
    if (entry.isDirectory()) {
      await walk(path);
    } else {
      assert(entry.isFile(), '일반 파일이 아닌 공개 자료');
      files.push(relative(root, path).split(sep).join('/'));
    }
  }
}
const builtin = new Set([catalogueFile, approvalFile]);
if (process.argv.includes('--built')) await walk(data);
else await walk(root);
for (const path of files) {
  if (builtin.has(path)) continue;
  const approval = approved.get(path);
  assert(approval, '미승인 공개 파일 ' + path);
  const sha256 = createHash('sha256').update(await readFile(resolve(root,path))).digest('hex');
  assert.equal(sha256, approval.sha256, '승인된 파일 지문과 다릅니다. ' + path);
}
assert.equal(files.length, approved.size + builtin.size, '공개 승인 목록과 실제 정적 파일이 일치하지 않습니다.');
console.log(JSON.stringify({scenes:catalogue.scenes.length,approvedAssets:approved.size,staticDataFiles:files.length}));
