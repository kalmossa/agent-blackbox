import type { Mission, MissionStatus } from './api';

type Tone = 'busy' | 'wait' | 'ok' | 'high' | 'quiet';

export const STATUS: Record<MissionStatus, { label: string; tone: Tone }> = {
  QUEUED: { label: 'En attente', tone: 'quiet' },
  RUNNING: { label: 'Au travail', tone: 'busy' },
  REVIEW: { label: 'À toi de décider', tone: 'wait' },
  KEEPING: { label: 'Ajout au projet…', tone: 'busy' },
  KEPT: { label: 'Gardée', tone: 'ok' },
  DISCARDED: { label: 'Jetée', tone: 'quiet' },
  CONTINUED: { label: 'Reprise', tone: 'quiet' },
  STOPPED: { label: 'Arrêtée', tone: 'quiet' },
  FAILED: { label: 'Échec', tone: 'high' },
};

/** L'agent a fini, une personne n'a pas encore tranché. */
export const isOver = (m: Mission) => m.status === 'REVIEW' || m.status === 'STOPPED' || m.status === 'FAILED';
export const isActive = (m: Mission) => m.status === 'QUEUED' || m.status === 'RUNNING';
