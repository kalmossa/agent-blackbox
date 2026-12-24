import { Injectable } from '@nestjs/common';
import { Subject } from 'rxjs';

export type LiveMessage = { tenantId: string; type: 'event' | 'approval' | 'finding' | 'investigation' | 'mission'; data: object };

/** Diffusion en direct. Locale au processus : à remplacer si l'API a plusieurs réplicas. */
@Injectable()
export class Live extends Subject<LiveMessage> {}
