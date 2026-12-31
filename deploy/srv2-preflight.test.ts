import { expect, test } from 'bun:test';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('srv2 preflight distinguishes optional, disabled, misconfigured and configured installs', async () => {
  const tmp = await mkdtemp(join(tmpdir(), 'radar-srv2-test-'));
  const config = {
    SRV2_SSH_KEY: 'local-test-key',
    SRV2_HOST: 'host.example',
    SRV2_USER: 'test-user',
    SRV2_KNOWN_HOSTS: 'host.example ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITest',
  };
  try {
    for (const [index, [env, exitCode, state]] of ([
      [{}, 0, 'disabled'],
      [{ ...config, SRV2_DEPLOY_ENABLED: 'false' }, 0, 'disabled'],
      [{ SRV2_DEPLOY_ENABLED: 'true' }, 1, 'misconfigured'],
      [{ SRV2_HOST: 'host.example', SRV2_USER: 'test-user' }, 1, 'misconfigured'],
      [{ ...config, SRV2_USER: '' }, 1, 'misconfigured'],
      [{ ...config, SRV2_KNOWN_HOSTS: '' }, 1, 'misconfigured'],
      [{ ...config, SRV2_DEPLOY_ENABLED: 'typo' }, 1, 'misconfigured'],
      [config, 0, 'configured'],
      [{ ...config, SRV2_DEPLOY_ENABLED: 'true' }, 0, 'configured'],
    ] as const).entries()) {
      const output = join(tmp, `output-${index}`);
      const summary = join(tmp, `summary-${index}`);
      const result = Bun.spawnSync(['bash', join(import.meta.dir, 'srv2-preflight.sh')], {
        env: { PATH: process.env.PATH, ...env, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary },
      });
      expect(result.exitCode).toBe(exitCode);
      expect(await readFile(output, 'utf8')).toBe(`state=${state}\n`);
      const report = await readFile(summary, 'utf8');
      expect(report).toContain(state);
      expect(report).not.toContain(config.SRV2_SSH_KEY);
      expect(result.stdout.toString()).not.toContain(config.SRV2_SSH_KEY);
    }
  } finally {
    await rm(tmp, { recursive: true, force: true });
  }
});
