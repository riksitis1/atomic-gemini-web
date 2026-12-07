import fs from 'node:fs/promises';
import path from 'node:path';
import type { ToolDefinition } from './tools';

export interface McpServerConfig {
  id: string;
  name: string;
  transport: 'stdio' | 'sse';
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  url?: string;
  enabled: boolean;
}

export interface McpServerStatus {
  id: string;
  name: string;
  transport: 'stdio' | 'sse';
  enabled: boolean;
  connected: boolean;
  tools: string[];
  error?: string;
}

interface McpClientLike {
  connect(transport: unknown): Promise<void>;
  close(): Promise<void>;
  listTools(): Promise<{
    tools: Array<{
      name: string;
      description?: string;
      inputSchema?: Record<string, unknown>;
    }>;
  }>;
  callTool(params: { name: string; arguments: Record<string, unknown> }): Promise<{
    content?: Array<{ type?: string; text?: string }>;
    isError?: boolean;
  }>;
}

interface ActiveMcpConnection {
  config: McpServerConfig;
  client: McpClientLike;
  tools: Array<{
    qualifiedName: string;
    originalName: string;
    description: string;
    inputSchema: Record<string, unknown>;
  }>;
}

function sanitizePart(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '') || 'server';
}

export class McpManager {
  private readonly configPath: string;
  private configs: McpServerConfig[] = [];
  private readonly connections = new Map<string, ActiveMcpConnection>();
  private readonly errors = new Map<string, string>();

  constructor(userDataDir: string) {
    this.configPath = path.join(userDataDir, 'mcp-servers.json');
  }

  async init(): Promise<void> {
    try {
      const raw = await fs.readFile(this.configPath, 'utf8');
      const parsed = JSON.parse(raw) as McpServerConfig[];
      if (Array.isArray(parsed)) {
        this.configs = parsed;
      }
    } catch {
      this.configs = [];
    }

    for (const cfg of this.configs) {
      if (cfg.enabled) {
        await this.connectServer(cfg).catch(() => undefined);
      }
    }
  }

  private async persist(): Promise<void> {
    await fs.mkdir(path.dirname(this.configPath), { recursive: true });
    await fs.writeFile(this.configPath, JSON.stringify(this.configs, null, 2), 'utf8');
  }

  private async connectServer(cfg: McpServerConfig): Promise<void> {
    await this.disconnectServer(cfg.id);
    this.errors.delete(cfg.id);

    try {
      // Dynamic import works cleanly with ESM-only exports in @modelcontextprotocol/sdk
      const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
      let transport: unknown;

      if (cfg.transport === 'stdio') {
        if (!cfg.command) throw new Error('Command is required for stdio MCP server.');
        const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
        const mergedEnv: Record<string, string> = {};
        for (const [k, v] of Object.entries(process.env)) {
          if (typeof v === 'string') mergedEnv[k] = v;
        }
        if (cfg.env) {
          Object.assign(mergedEnv, cfg.env);
        }
        transport = new StdioClientTransport({
          command: cfg.command,
          args: cfg.args ?? [],
          env: mergedEnv
        });
      } else {
        if (!cfg.url) throw new Error('URL is required for SSE MCP server.');
        const { SSEClientTransport } = await import('@modelcontextprotocol/sdk/client/sse.js');
        transport = new SSEClientTransport(new URL(cfg.url));
      }

      const client = new Client(
        { name: 'forge-code', version: '1.0.0' },
        { capabilities: {} }
      ) as unknown as McpClientLike;

      await client.connect(transport);
      const listed = await client.listTools();
      const serverSlug = sanitizePart(cfg.name || cfg.id);

      const tools = (listed.tools ?? []).map((t) => ({
        qualifiedName: `mcp__${serverSlug}__${sanitizePart(t.name)}`,
        originalName: t.name,
        description: t.description ?? `MCP tool ${t.name} from ${cfg.name}`,
        inputSchema: t.inputSchema ?? { type: 'object', properties: {} }
      }));

      this.connections.set(cfg.id, { config: cfg, client, tools });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to connect MCP server';
      this.errors.set(cfg.id, msg);
    }
  }

  private async disconnectServer(id: string): Promise<void> {
    const existing = this.connections.get(id);
    if (!existing) return;
    this.connections.delete(id);
    await existing.client.close().catch(() => undefined);
  }

  async saveServer(cfg: McpServerConfig): Promise<McpServerStatus[]> {
    const idx = this.configs.findIndex((c) => c.id === cfg.id);
    if (idx >= 0) {
      this.configs[idx] = cfg;
    } else {
      this.configs.push(cfg);
    }
    await this.persist();
    if (cfg.enabled) {
      await this.connectServer(cfg);
    } else {
      await this.disconnectServer(cfg.id);
    }
    return this.getStatuses();
  }

  async removeServer(id: string): Promise<McpServerStatus[]> {
    await this.disconnectServer(id);
    this.errors.delete(id);
    this.configs = this.configs.filter((c) => c.id !== id);
    await this.persist();
    return this.getStatuses();
  }

  async reconnectServer(id: string): Promise<McpServerStatus[]> {
    const cfg = this.configs.find((c) => c.id === id);
    if (cfg && cfg.enabled) {
      await this.connectServer(cfg);
    }
    return this.getStatuses();
  }

  getConfigs(): McpServerConfig[] {
    return this.configs;
  }

  getStatuses(): McpServerStatus[] {
    return this.configs.map((cfg) => {
      const conn = this.connections.get(cfg.id);
      return {
        id: cfg.id,
        name: cfg.name,
        transport: cfg.transport,
        enabled: cfg.enabled,
        connected: Boolean(conn),
        tools: conn ? conn.tools.map((t) => t.qualifiedName) : [],
        error: this.errors.get(cfg.id)
      };
    });
  }

  getToolDefinitions(): ToolDefinition[] {
    const defs: ToolDefinition[] = [];
    for (const conn of this.connections.values()) {
      for (const t of conn.tools) {
        defs.push({
          type: 'function',
          function: {
            name: t.qualifiedName,
            description: t.description,
            parameters: t.inputSchema
          }
        });
      }
    }
    return defs;
  }

  isMcpTool(name: string): boolean {
    return name.startsWith('mcp__');
  }

  async callTool(qualifiedName: string, args: Record<string, unknown>): Promise<string> {
    for (const conn of this.connections.values()) {
      const found = conn.tools.find((t) => t.qualifiedName === qualifiedName);
      if (found) {
        const result = await conn.client.callTool({
          name: found.originalName,
          arguments: args
        });
        const text = (result.content ?? [])
          .map((c) => c.text ?? JSON.stringify(c))
          .join('\n');
        return text || '(MCP tool returned empty output)';
      }
    }
    throw new Error(`MCP tool "${qualifiedName}" is not connected.`);
  }

  async shutdown(): Promise<void> {
    for (const id of [...this.connections.keys()]) {
      await this.disconnectServer(id);
    }
  }
}
