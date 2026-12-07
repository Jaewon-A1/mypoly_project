// Hook 공통. 종료 코드 2 = 차단(에이전트에게 stderr 전달).
export type HookInput = {
  tool_name?: string;
  tool_input?: { file_path?: string; content?: string; new_string?: string; command?: string };
  stop_hook_active?: boolean;
};

export async function readInput(): Promise<HookInput> {
  let data = "";
  for await (const chunk of process.stdin) data += chunk;
  return JSON.parse(data) as HookInput;
}

export function block(message: string): never {
  process.stderr.write(message);
  process.exit(2);
}
