/**
 * 대기 중인 작업만 idOrder 순서로 다시 줄 세운다.
 * 1. 대기 중이 아닌 작업은 앞에 원래 순서대로 둔다.
 * 2. idOrder에 있는 대기 작업을 그 순서로 뒤에 붙인다.
 * 3. idOrder에 없는 대기 작업은 잃지 않도록 맨 뒤에 붙인다.
 * main 큐와 화면이 같은 함수를 써서 두 목록의 순서가 어긋나지 않는다.
 */
export const reorderQueued = <T extends { id: string; state: string }>(
  jobs: readonly T[],
  idOrder: readonly string[]
): T[] => {
  const queuedMap = new Map(jobs.filter((j) => j.state === "queued").map((j) => [j.id, j]));
  const ordered: T[] = [];
  idOrder.forEach((id) => {
    const found = queuedMap.get(id);
    if (found) {
      ordered.push(found);
      queuedMap.delete(id);
    }
  });
  queuedMap.forEach((job) => ordered.push(job));
  return [...jobs.filter((j) => j.state !== "queued"), ...ordered];
};
