import fs from 'node:fs/promises';
import path from 'node:path';
import type { Role } from '../types.js';

const DEFAULT_REGISTRY_PATH = path.resolve(
  process.cwd(),
  'data',
  'password_registry.jsonl'
);

export interface PasswordRegistryEntry {
  userId: string;
  email: string;
  role: Role;
  passwordHash: string;
  recordedAt: string;
}

export async function recordPasswordHash(
  entry: Omit<PasswordRegistryEntry, 'recordedAt'>,
  registryPath = process.env.PASSWORD_REGISTRY_PATH || DEFAULT_REGISTRY_PATH
): Promise<void> {
  if (process.env.VERCEL && !process.env.PASSWORD_REGISTRY_PATH) {
    return;
  }
  try {
    const dir = path.dirname(registryPath);
    await fs.mkdir(dir, { recursive: true });
    const record: PasswordRegistryEntry = {
      ...entry,
      recordedAt: new Date().toISOString(),
    };
    await fs.appendFile(registryPath, `${JSON.stringify(record)}\n`, 'utf-8');
  } catch (err) {
    console.warn('Skipping password registry write:', err);
  }
}
