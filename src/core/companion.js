// 데이터 파일 경로(todos.json)에서 함께 쓰는 파일 경로를 정한다.
// todos.json → memos.json, files/ / todos-test.json → memos-test.json, files-test/ (시험 데이터 분리)
export function companion(path, name) {
  const slash = path.lastIndexOf('/') + 1;
  const dir = path.slice(0, slash);
  const stem = path.slice(slash).replace(/\.json$/, '');
  const suffix = stem === 'todos' ? '' : `-${stem.replace(/^todos-/, '')}`;
  return `${dir}${name}${suffix}${name === 'files' ? '/' : '.json'}`;
}
