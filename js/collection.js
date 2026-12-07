export function birdUnlocked(bird, progress) {
  if (!bird) return false;
  if (!bird.unlock) return true;
  if (bird.unlock.type === 'gates') return progress.totalGates >= bird.unlock.count;
  return progress.birdAwards[bird.id] === true;
}

export function roostUnlocked(roost, progress) {
  return !!roost && roost.stageIds.every(id => progress.journey[id]?.cleared === true);
}
