export function shuffle<T>(list: T[]): T[] {
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Shuffles questions while keeping passage/caselet groups (sharing the same
 * non-empty `passageId`) contiguous and in their original internal order.
 */
export function shufflePreservingPassages<
  T extends { passageId?: string | null },
>(list: T[]): T[] {
  const groups: T[][] = [];
  const byPassage = new Map<string, T[]>();

  for (const item of list) {
    const pid = item.passageId?.trim();
    if (pid) {
      let group = byPassage.get(pid);
      if (!group) {
        group = [];
        byPassage.set(pid, group);
        groups.push(group);
      }
      group.push(item);
    } else {
      groups.push([item]);
    }
  }

  return shuffle(groups).flat();
}

