import type { Component } from 'svelte';
import type { AgentEvent } from './api';

/** Vrai seulement dans la démo en ligne (`vite build --mode demo`). Ailleurs, rien de la démo n'est livré. */
export const DEMO = import.meta.env.MODE === 'demo';

type TamperProps = { sessionId: string; possible: boolean; onchange: (event: AgentEvent | null) => void };
export const Guide: Component | null = import.meta.env.MODE === 'demo' ? (await import('../demo/Guide.svelte')).default : null;
export const Tamper: Component<TamperProps> | null =
  import.meta.env.MODE === 'demo' ? (await import('../demo/Tamper.svelte')).default : null;
