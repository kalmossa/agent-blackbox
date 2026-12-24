// Affiche la configuration des hooks à coller dans le .claude/settings.json du projet à surveiller.
import { fileURLToPath, pathToFileURL } from 'node:url';

const script = fileURLToPath(new URL('./hook.mjs', import.meta.url)).replaceAll('\\', '/');
const entry = (matcher, timeout = 5) => [
  { ...(matcher && { matcher }), hooks: [{ type: 'command', command: `node "${script}"`, timeout }] },
];

/** @param decisionTimeout secondes laissées à la demande d'autorisation */
export const hooks = (decisionTimeout = 70) => ({
  SessionStart: entry(),
  UserPromptSubmit: entry(),
  PreToolUse: entry('*', decisionTimeout),
  PostToolUse: entry('*'),
  PostToolUseFailure: entry('*'),
  SubagentStop: entry(),
  Stop: entry(),
  SessionEnd: entry(),
});

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify({ hooks: hooks() }, null, 2));
}
