import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { ChatSettings } from '../types/chat';

interface SettingsModalProps {
  settings: ChatSettings;
  modelId: string;
  onSave: (next: ChatSettings) => void;
  onClose: () => void;
}

export function SettingsModal({ settings, modelId, onSave, onClose }: SettingsModalProps) {
  const [systemPrompt, setSystemPrompt] = useState(settings.systemPrompt);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSave({
      ...settings,
      systemPrompt,
      temperature: 0.6
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="modal-header">
          <h2>Model &amp; Prompt Settings</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          <div className="field">
            <label>Active Local Model</label>
            <div className="readonly-chip">{modelId}</div>
          </div>

          <div className="field">
            <label htmlFor="sys-prompt">System Prompt</label>
            <textarea
              id="sys-prompt"
              rows={4}
              value={systemPrompt}
              onChange={(e) => setSystemPrompt(e.target.value)}
              placeholder="Optional instructions sent at the start of every chat..."
            />
          </div>

          <div className="field">
            <label>Temperature</label>
            <div className="readonly-chip">0.60 (Locked — Optimal for Qwen 3.6)</div>
          </div>

          <div className="modal-actions">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
