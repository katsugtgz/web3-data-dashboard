import type { Card } from './types';

/** Reclassifies the legacy ASSO7878 fallback label on explicitly testnet-only tasks. */
export function normalizeAssoTestnetCard(card: Card): Card {
  if (card.source !== 'ASSO7878' || !card.tasks?.length) return card;
  let correctedBest = false;
  let changed = false;
  const tasks = card.tasks.map(task => {
    if (task.status.trim().toLowerCase() !== 'testnet' || task.type !== 'mainnet' || /\bmainnet\b/i.test(task.title)) {
      return task;
    }
    changed = true;
    if (card.best?.ty === task.type && card.best.n === task.title) correctedBest = true;
    return { ...task, type: 'testnet', legacyType: 'mainnet' as const };
  });
  if (!changed) return card;

  const hasMainnetTask = tasks.some(task => task.type === 'mainnet');
  const labels = (card.taskTypes ?? []).filter(type => type !== 'mainnet' || hasMainnetTask);
  return {
    ...card,
    tasks,
    taskTypes: [...new Set([...tasks.map(task => task.type), ...labels])],
    best: correctedBest ? { ...card.best, ty: 'testnet' } : card.best,
  };
}
