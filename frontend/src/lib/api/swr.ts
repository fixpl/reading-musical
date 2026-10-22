// 화면을 옮길 때 빈 로딩 화면이 번쩍이지 않도록, 이전에 받아 둔 값을 바로 보여 주고 뒤에서 새로 받아 바꿔 끼운다
// (stale-while-revalidate). 메모리에만 두므로 새로고침하면 사라지고, 로그아웃하면 clearSwr()로 비운다.
const store = new Map<string, unknown>();

export function peek<T>(key: string): T | undefined {
  return store.get(key) as T | undefined;
}

export function remember<T>(key: string, value: T): T {
  store.set(key, value);
  return value;
}

export function clearSwr() {
  store.clear();
}
