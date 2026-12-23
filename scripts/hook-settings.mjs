// Affiche la configuration des hooks à coller dans le .claude/settings.json du projet à surveiller.
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../hook/blackbox-hook.mjs', import.meta.url)).replaceAll('\\', '/');
const entry = (matcher) => [
  { ...(matcher && { matcher }), hooks: [{ type: 'command', command: `node "${script}"`, timeout: 5 }] },
];

console.log(
  JSON.stringify(
    {
      hooks: {
        SessionStart: entry(),
        UserPromptSubmit: entry(),
        PreToolUse: entry('*'),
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
