import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import type { AgentSettings, EndpointKind } from '../types/forge';

interface SettingsDialogProps {
  settings: AgentSettings;
  onSave: (next: AgentSettings) => Promise<void>;
  onClose: () => void;
}

export function SettingsDialog({ settings, onSave, onClose }: SettingsDialogProps) {
  const [endpointKind, setEndpointKind] = useState<EndpointKind>(settings.endpointKind);
  const [renderUrl, setRenderUrl] = useState(settings.renderUrl);
  const [customUrl, setCustomUrl] = useState(settings.customUrl);
  const [customModel, setCustomModel] = useState(settings.customModel);
  const [apiKey, setApiKey] = useState(settings.apiKey);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onSave({
      ...settings,
      endpointKind,
      renderUrl: renderUrl.trim(),
      customUrl: customUrl.trim(),
      customModel: customModel.trim(),
      apiKey: apiKey.trim()
    });
    onClose();
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <h2>AI Connection Settings</h2>
          <button type="button" className="icon-btn-sm" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="modal-body">
          <div className="field">
            <label>Endpoint Mode</label>
            <select
              value={endpointKind}
              onChange={(e) => setEndpointKind(e.target.value as EndpointKind)}
            >
              <option value="render">Render Website (Shared / Friends)</option>
              <option value="local">Local PC (http://127.0.0.1:1337)</option>
              <option value="custom">Custom OpenAI-Compatible API</option>
            </select>
          </div>

          {endpointKind === 'render' && (
            <div className="field">
              <label>Render Website URL</label>
              <input
                type="url"
                value={renderUrl}
                onChange={(e) => setRenderUrl(e.target.value)}
                placeholder="https://your-app.onrender.com"
                required
              />
            </div>
          )}

          {endpointKind === 'custom' && (
            <>
              <div className="field">
                <label>API Base URL</label>
                <input
                  type="url"
                  value={customUrl}
                  onChange={(e) => setCustomUrl(e.target.value)}
                  placeholder="https://api.example.com/v1"
                  required
                />
              </div>
              <div className="field">
                <label>Model ID</label>
                <input
                  type="text"
                  value={customModel}
                  onChange={(e) => setCustomModel(e.target.value)}
                  placeholder="gpt-4o / qwen3.6-35b..."
                />
              </div>
              <div className="field">
                <label>API Key (optional)</label>
                <input
                  type="password"
                  value={apiKey}
                  onChange={(e) => setApiKey(e.target.value)}
                  placeholder="sk-..."
                />
              </div>
            </>
          )}

          <div className="modal-actions">
            <button type="button" className="btn-ghost" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-accent">
              Save
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
