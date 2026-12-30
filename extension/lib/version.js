// 새 버전 안내. 확장은 스스로 업데이트를 확인하지 않는다 (외부로 요청을 보내지 않는다).
// 대신 사이트가 나무위키로 보내는 링크에 사이트의 버전을 담고(invite.js), 확장이 자기 버전과 비교한다.
// 링크는 누구나 만들 수 있으므로 형식을 검사하고, 안내 문구를 보여주는 데만 쓴다.

export function parseVersion(text) {
  return /^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(text ?? '') ? text : null;
}

export function isNewer(candidate, installed) {
  if (!parseVersion(candidate) || !parseVersion(installed)) return false;
  const a = candidate.split('.').map(Number);
  const b = installed.split('.').map(Number);
  const i = a.findIndex((n, k) => n !== b[k]);
  return i >= 0 && a[i] > b[i];
}
