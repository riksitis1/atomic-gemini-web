import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';

export interface ToolDefinition {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export const BUILTIN_TOOLS: ToolDefinition[] = [
  {
    type: 'function',
    function: {
      name: 'list_dir',
      description: 'List files and subdirectories in a directory.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative or absolute directory path (default ".").' }
        }
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a text file with optional 1-based start_line and end_line.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path to read.' },
          start_line: { type: 'number', description: 'Optional 1-based start line.' },
          end_line: { type: 'number', description: 'Optional 1-based end line.' }
        },
        required: ['path']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create or overwrite a file with the given content.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Target file path.' },
          content: { type: 'string', description: 'Full content to write.' }
        },
        required: ['path', 'content']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: 'Replace an exact target string in an existing file with replacement text.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path to edit.' },
          target: { type: 'string', description: 'Exact existing text to replace.' },
          replacement: { type: 'string', description: 'New text to substitute.' }
        },
        required: ['path', 'target', 'replacement']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'delete_file',
      description: 'Delete a file on disk.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'File path to delete.' }
        },
        required: ['path']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'search_files',
      description: 'Search recursively for a text pattern inside files in a directory.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Text or substring to search for.' },
          path: { type: 'string', description: 'Directory to search (default ".").' }
        },
        required: ['query']
      }
    }
  },
  {
    type: 'function',
    function: {
      name: 'run_command',
      description: 'Run a PowerShell command on the user computer and return stdout/stderr.',
      parameters: {
        type: 'object',
        properties: {
          command: { type: 'string', description: 'PowerShell command to execute.' },
          cwd: { type: 'string', description: 'Optional working directory.' }
        },
        required: ['command']
      }
    }
  }
];

const READ_ONLY_TOOLS = new Set(['list_dir', 'read_file', 'search_files']);

export function isReadOnlyTool(name: string): boolean {
  return READ_ONLY_TOOLS.has(name);
}

function resolveTarget(workspaceDir: string, rawPath: string | undefined): string {
  const p = (rawPath || '.').trim();
  if (path.isAbsolute(p)) return p;
  return path.resolve(workspaceDir || process.cwd(), p);
}

export async function executeBuiltinTool(
  name: string,
  args: Record<string, unknown>,
  workspaceDir: string,
  signal?: AbortSignal
): Promise<string> {
  switch (name) {
    case 'list_dir': {
      const target = resolveTarget(workspaceDir, args.path as string | undefined);
      const entries = await fs.readdir(target, { withFileTypes: true });
      const lines = entries
        .filter((e) => e.name !== 'node_modules' && e.name !== '.git')
        .sort((a, b) => Number(b.isDirectory()) - Number(a.isDirectory()) || a.name.localeCompare(b.name))
        .slice(0, 200)
        .map((e) => `${e.isDirectory() ? '[DIR] ' : '      '}${e.name}`);
      return lines.length > 0 ? lines.join('\n') : '(empty directory)';
    }

    case 'read_file': {
      const target = resolveTarget(workspaceDir, String(args.path ?? ''));
      const raw = await fs.readFile(target, 'utf8');
      const allLines = raw.split(/\r?\n/);
      const start = Math.max(1, Number(args.start_line) || 1);
      const end = Math.min(allLines.length, Number(args.end_line) || Math.min(allLines.length, start + 399));
      const slice = allLines.slice(start - 1, end);
      const formatted = slice.map((line, i) => `${start + i}: ${line}`).join('\n');
      return formatted.slice(0, 32_000);
    }

    case 'write_file': {
      const target = resolveTarget(workspaceDir, String(args.path ?? ''));
      const content = String(args.content ?? '');
      await fs.mkdir(path.dirname(target), { recursive: true });
      await fs.writeFile(target, content, 'utf8');
      return `Wrote ${content.length} characters to ${target}`;
    }

    case 'edit_file': {
      const target = resolveTarget(workspaceDir, String(args.path ?? ''));
      const findStr = String(args.target ?? '');
      const replaceStr = String(args.replacement ?? '');
      const existing = await fs.readFile(target, 'utf8');
      if (!findStr || !existing.includes(findStr)) {
        throw new Error(`Target text not found in ${target}`);
      }
      const updated = existing.replace(findStr, replaceStr);
      await fs.writeFile(target, updated, 'utf8');
      return `Updated ${target}`;
    }

    case 'delete_file': {
      const target = resolveTarget(workspaceDir, String(args.path ?? ''));
      await fs.unlink(target);
      return `Deleted ${target}`;
    }

    case 'search_files': {
      const root = resolveTarget(workspaceDir, args.path as string | undefined);
      const query = String(args.query ?? '').toLowerCase();
      if (!query) throw new Error('query is required');
      const hits: string[] = [];

      async function walk(dir: string): Promise<void> {
        if (hits.length >= 60) return;
        const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
        for (const entry of entries) {
          if (hits.length >= 60) break;
          if (entry.name === 'node_modules' || entry.name === '.git' || entry.name === 'dist') {
            continue;
          }
          const full = path.join(dir, entry.name);
          if (entry.isDirectory()) {
            await walk(full);
          } else {
            const stat = await fs.stat(full).catch(() => null);
            if (!stat || stat.size > 512_000) continue;
            const text = await fs.readFile(full, 'utf8').catch(() => '');
            if (!text) continue;
            const lines = text.split(/\r?\n/);
            for (let i = 0; i < lines.length; i++) {
              if (lines[i].toLowerCase().includes(query)) {
                hits.push(`${path.relative(root, full)}:${i + 1}: ${lines[i].trim().slice(0, 140)}`);
                if (hits.length >= 60) break;
              }
            }
          }
        }
      }

      await walk(root);
      return hits.length > 0 ? hits.join('\n') : `No matches found for "${args.query}"`;
    }

    case 'run_command': {
      const command = String(args.command ?? '');
      const cwd = resolveTarget(workspaceDir, args.cwd as string | undefined);
      return await new Promise<string>((resolve) => {
        const child = spawn('powershell.exe', ['-NoProfile', '-Command', command], {
          cwd,
          windowsHide: true
        });
        let output = '';
        const append = (chunk: Buffer) => {
          if (output.length < 24_000) {
            output += chunk.toString('utf8');
          }
        };
        child.stdout.on('data', append);
        child.stderr.on('data', append);

        const timeout = setTimeout(() => {
          child.kill();
          resolve(`${output}\n[Timed out after 60s]`);
        }, 60_000);

        const onAbort = () => {
          clearTimeout(timeout);
          child.kill();
          resolve(`${output}\n[Cancelled]`);
        };
        signal?.addEventListener('abort', onAbort, { once: true });

        child.on('close', (code) => {
          clearTimeout(timeout);
          signal?.removeEventListener('abort', onAbort);
          resolve(`Exit code: ${code ?? 0}\n${output.trim()}`);
        });
      });
    }

    default:
      throw new Error(`Unknown built-in tool: ${name}`);
  }
}
