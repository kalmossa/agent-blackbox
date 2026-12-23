// Affiche la configuration des hooks à coller dans le .claude/settings.json du projet à surveiller.
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./hook.mjs', import.meta.url)).replaceAll('\\', '/');
const entry = (matcher, timeout = 5) => [
  { ...(matcher && { matcher }), hooks: [{ type: 'command', command: `node "${script}"`, timeout }] },
];

console.log(
  JSON.stringify(
    {
      hooks: {
        SessionStart: entry(),
        UserPromptSubmit: entry(),
        PreToolUse: entry('*', 70),
        PostToolUse: entry('*'),
        PostToolUseFailure: entry('*'),
        SubagentStop: entry(),
        Stop: entry(),
        SessionEnd: entry(),
      },
    },
    null,
    2,
  ),
);
