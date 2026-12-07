import { useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, FileCode2, Folder, RefreshCw } from 'lucide-react';
import type { WorkspaceEntry } from '../types/forge';

interface FileTreeProps {
  rootDir: string;
  onSelectFile: (filePath: string) => void;
}

function TreeNode({
  entry,
  depth,
  onSelectFile
}: {
  entry: WorkspaceEntry;
  depth: number;
  onSelectFile: (filePath: string) => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const [children, setChildren] = useState<WorkspaceEntry[] | null>(null);

  const toggle = async () => {
    if (!entry.isDirectory) {
      onSelectFile(entry.path);
      return;
    }
    const next = !expanded;
    setExpanded(next);
    if (next && children === null) {
      const list = await window.forgeApi.listWorkspace(entry.path);
      setChildren(list);
    }
  };

  return (
    <div>
      <button
        type="button"
        className="tree-row"
        style={{ paddingLeft: `${10 + depth * 14}px` }}
        onClick={toggle}
      >
        {entry.isDirectory ? (
          expanded ? <ChevronDown size={13} /> : <ChevronRight size={13} />
        ) : (
          <span style={{ width: 13 }} />
        )}
        {entry.isDirectory ? (
          <Folder size={14} className="tree-folder-icon" />
        ) : (
          <FileCode2 size={14} className="tree-file-icon" />
        )}
        <span className="tree-name">{entry.name}</span>
      </button>

      {expanded && children && (
        <div>
          {children.map((child) => (
            <TreeNode
              key={child.path}
              entry={child}
              depth={depth + 1}
              onSelectFile={onSelectFile}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function FileTree({ rootDir, onSelectFile }: FileTreeProps) {
  const [entries, setEntries] = useState<WorkspaceEntry[]>([]);

  const load = async () => {
    if (!rootDir) return;
    const list = await window.forgeApi.listWorkspace(rootDir);
    setEntries(list);
  };

  useEffect(() => {
    void load();
  }, [rootDir]);

  return (
    <div className="sidebar-pane">
      <div className="pane-header">
        <span className="pane-title" title={rootDir}>
          {rootDir.split(/[\\/]/).filter(Boolean).pop() || rootDir}
        </span>
        <button type="button" className="icon-btn-sm" onClick={load} title="Refresh files">
          <RefreshCw size={13} />
        </button>
      </div>
      <div className="tree-scroll">
        {entries.map((e) => (
          <TreeNode key={e.path} entry={e} depth={0} onSelectFile={onSelectFile} />
        ))}
      </div>
    </div>
  );
}
