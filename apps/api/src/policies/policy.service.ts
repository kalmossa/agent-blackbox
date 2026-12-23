import { Inject, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma.service.js';
import { type Action, ACTIONS, matchRules, type Rule, RULES, type ToolCall } from './rules.js';

export type Verdict = { action: Action; rules: Rule[] };
export type Settings = ReadonlyMap<string, Action>;

@Injectable()
export class PolicyService {
  constructor(@Inject(PrismaService) private readonly prisma: PrismaService) {}

  /** Réglages du tenant, complétés par les valeurs par défaut. */
  async settings(tenantId: string): Promise<Settings> {
    const saved = await this.prisma.policySetting.findMany({ where: { tenantId } });
    const actions = new Map<string, Action>(RULES.map((r) => [r.id, r.defaultAction]));
    for (const { ruleId, action } of saved) {
      if (actions.has(ruleId) && isAction(action)) actions.set(ruleId, action);
    }
    return actions;
  }

  /** La règle la plus stricte l'emporte. */
  evaluate(call: ToolCall, settings: Settings): Verdict {
    const rules = matchRules(call).filter((r) => settings.get(r.id) !== 'off');
    const levels = rules.map((r) => ACTIONS.indexOf(settings.get(r.id) ?? 'off'));
    return { action: ACTIONS[Math.max(0, ...levels)] ?? 'off', rules };
  }
}

const isAction = (value: string): value is Action => (ACTIONS as readonly string[]).includes(value);
