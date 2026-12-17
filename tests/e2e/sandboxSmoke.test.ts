/**
 * Sandbox end-to-end smoke test.
 * Executes against a live Amplify Gen 2 sandbox when RUN_SANDBOX_E2E=1 and amplify_outputs.json exists.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const outputsPath = join(process.cwd(), 'amplify_outputs.json');
const canRunSandboxE2E = process.env.RUN_SANDBOX_E2E === '1' && existsSync(outputsPath);

describe('sandbox smoke test', () => {
  it.skipIf(!canRunSandboxE2E)(
    'verifies amplify_outputs.json contains auth and data endpoints',
    () => {
      const raw = JSON.parse(readFileSync(outputsPath, 'utf8')) as {
        auth?: { user_pool_id?: string };
        data?: { url?: string };
      };
      expect(raw.auth?.user_pool_id).toBeTruthy();
      expect(raw.data?.url).toBeTruthy();
    },
  );
});
