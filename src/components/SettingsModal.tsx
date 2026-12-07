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
  const [temperature, setTemperature] = useState(settings.temperature);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    onSave({
      ...settings,
      systemPrompt,
      temperature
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
            <label htmlFor="temp-range">
              Temperature: <strong>{temperature.toFixed(2)}</strong>
            </label>
            <input
              id="temp-range"
              type="range"
              min={0}
              max={1.5}
              step={0.05}
              value={temperature}
              onChange={(e) => setTemperature(Number(e.target.value))}
            />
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
