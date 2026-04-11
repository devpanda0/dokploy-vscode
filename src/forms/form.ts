import * as vscode from 'vscode'

export type FieldType = 'text' | 'number' | 'password' | 'select' | 'checkbox' | 'textarea'

export interface FormField {
  id: string
  label: string
  type: FieldType
  value?: string | number | boolean
  placeholder?: string
  description?: string
  required?: boolean
  options?: Array<{ label: string; value: string }>
  /** Visual grouping label that appears above this field */
  group?: string
}

export interface FormConfig {
  title: string
  /** Icon name (codicon) for the panel tab */
  icon?: string
  /** Submit button label */
  submitLabel?: string
  fields: FormField[]
  /** Called when the user submits. Return error message string to keep the form open and display the error. Return void/null on success. */
  onSubmit: (values: Record<string, string | number | boolean>) => Promise<string | void | null>
}

/**
 * Opens a webview tab with a styled form. Returns when the form is closed.
 * Reusable for any edit dialog (domain, env vars, build settings, etc.).
 */
export function openForm(config: FormConfig): vscode.WebviewPanel {
  const panel = vscode.window.createWebviewPanel(
    'dokploy.form',
    config.title,
    vscode.ViewColumn.Active,
    {
      enableScripts: true,
      retainContextWhenHidden: true,
    },
  )

  if (config.icon) {
    panel.iconPath = new vscode.ThemeIcon(config.icon)
  }

  panel.webview.html = renderHtml(config)

  panel.webview.onDidReceiveMessage(async (msg) => {
    if (msg.type === 'submit') {
      try {
        panel.webview.postMessage({ type: 'submitting' })
        const error = await config.onSubmit(msg.values)
        if (error) {
          panel.webview.postMessage({ type: 'error', message: error })
        } else {
          panel.webview.postMessage({ type: 'success' })
          // Close after a short delay so the user sees the success state
          setTimeout(() => {
            try { panel.dispose() } catch {}
          }, 800)
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err)
        panel.webview.postMessage({ type: 'error', message })
      }
    } else if (msg.type === 'cancel') {
      panel.dispose()
    }
  })

  return panel
}

function renderField(field: FormField): string {
  const required = field.required ? ' required' : ''
  const desc = field.description ? `<div class="field-desc">${escape(field.description)}</div>` : ''

  let input = ''
  switch (field.type) {
    case 'text':
      input = `<input type="text" id="f-${field.id}" name="${field.id}" value="${escape(String(field.value ?? ''))}" placeholder="${escape(field.placeholder ?? '')}"${required}>`
      break
    case 'password':
      input = `<input type="password" id="f-${field.id}" name="${field.id}" value="${escape(String(field.value ?? ''))}" placeholder="${escape(field.placeholder ?? '')}"${required}>`
      break
    case 'number':
      input = `<input type="number" id="f-${field.id}" name="${field.id}" value="${escape(String(field.value ?? ''))}" placeholder="${escape(field.placeholder ?? '')}"${required}>`
      break
    case 'textarea':
      input = `<textarea id="f-${field.id}" name="${field.id}" rows="6" placeholder="${escape(field.placeholder ?? '')}"${required}>${escape(String(field.value ?? ''))}</textarea>`
      break
    case 'select': {
      const opts = (field.options ?? []).map((o) =>
        `<option value="${escape(o.value)}"${field.value === o.value ? ' selected' : ''}>${escape(o.label)}</option>`,
      ).join('')
      input = `<select id="f-${field.id}" name="${field.id}"${required}>${opts}</select>`
      break
    }
    case 'checkbox':
      input = `<label class="checkbox-wrap"><input type="checkbox" id="f-${field.id}" name="${field.id}"${field.value ? ' checked' : ''}> <span>${escape(field.label)}</span></label>`
      return `<div class="field field-checkbox">${input}${desc}</div>`
  }

  return `<div class="field"><label for="f-${field.id}">${escape(field.label)}${field.required ? ' <span class="req">*</span>' : ''}</label>${input}${desc}</div>`
}

function escape(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function renderHtml(config: FormConfig): string {
  // Group fields by their group label
  const groups = new Map<string, FormField[]>()
  for (const field of config.fields) {
    const group = field.group ?? ''
    if (!groups.has(group)) groups.set(group, [])
    groups.get(group)!.push(field)
  }

  let body = ''
  for (const [groupName, fields] of groups) {
    if (groupName) body += `<h3 class="group-header">${escape(groupName)}</h3>`
    body += fields.map(renderField).join('')
  }

  const fieldsJson = JSON.stringify(
    config.fields.map((f) => ({ id: f.id, type: f.type })),
  )

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<title>${escape(config.title)}</title>
<style>
  :root {
    --bg: var(--vscode-editor-background);
    --fg: var(--vscode-editor-foreground);
    --border: var(--vscode-input-border, var(--vscode-panel-border));
    --input-bg: var(--vscode-input-background);
    --input-fg: var(--vscode-input-foreground);
    --button-bg: var(--vscode-button-background);
    --button-fg: var(--vscode-button-foreground);
    --button-hover: var(--vscode-button-hoverBackground);
    --button-secondary-bg: var(--vscode-button-secondaryBackground);
    --button-secondary-fg: var(--vscode-button-secondaryForeground);
    --error: var(--vscode-errorForeground);
    --success: var(--vscode-testing-iconPassed, #4ec9b0);
    --muted: var(--vscode-descriptionForeground);
    --focus: var(--vscode-focusBorder);
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 0;
    background: var(--bg);
    color: var(--fg);
    font-family: var(--vscode-font-family);
    font-size: var(--vscode-font-size, 13px);
    height: 100vh;
    display: flex;
    flex-direction: column;
  }
  .container {
    max-width: 640px;
    margin: 0 auto;
    padding: 32px 32px 24px;
    width: 100%;
  }
  h1 {
    font-size: 22px;
    font-weight: 600;
    margin: 0 0 24px 0;
  }
  h3.group-header {
    font-size: 12px;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--muted);
    margin: 28px 0 12px 0;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--border);
  }
  h3.group-header:first-child { margin-top: 0; }
  .field {
    margin-bottom: 16px;
  }
  .field label {
    display: block;
    font-size: 12px;
    font-weight: 500;
    margin-bottom: 6px;
    color: var(--fg);
  }
  .field .req { color: var(--error); }
  .field input[type="text"],
  .field input[type="password"],
  .field input[type="number"],
  .field select,
  .field textarea {
    width: 100%;
    background: var(--input-bg);
    color: var(--input-fg);
    border: 1px solid var(--border);
    padding: 8px 10px;
    font-size: 13px;
    border-radius: 3px;
    font-family: inherit;
    outline: none;
    transition: border-color 0.1s;
  }
  .field textarea {
    font-family: var(--vscode-editor-font-family, Menlo, monospace);
    resize: vertical;
    min-height: 100px;
  }
  .field input:focus,
  .field select:focus,
  .field textarea:focus {
    border-color: var(--focus);
  }
  .field input:invalid {
    border-color: var(--error);
  }
  .field-desc {
    font-size: 11px;
    color: var(--muted);
    margin-top: 4px;
  }
  .field-checkbox {
    margin-bottom: 12px;
  }
  .checkbox-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    cursor: pointer;
    font-weight: 500;
    font-size: 12px;
  }
  .checkbox-wrap input { margin: 0; }
  .actions {
    position: sticky;
    bottom: 0;
    background: var(--bg);
    padding: 16px 32px;
    border-top: 1px solid var(--border);
    display: flex;
    gap: 8px;
    justify-content: flex-end;
  }
  .actions .spacer { flex: 1; }
  button {
    background: var(--button-bg);
    color: var(--button-fg);
    border: none;
    padding: 8px 18px;
    font-size: 13px;
    font-weight: 500;
    border-radius: 3px;
    cursor: pointer;
    font-family: inherit;
  }
  button:hover:not(:disabled) {
    background: var(--button-hover);
  }
  button:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
  button.secondary {
    background: var(--button-secondary-bg);
    color: var(--button-secondary-fg);
  }
  #status {
    font-size: 12px;
    color: var(--muted);
    align-self: center;
    margin-right: 12px;
  }
  #status.error { color: var(--error); }
  #status.success { color: var(--success); }
</style>
</head>
<body>
<form id="form">
  <div class="container">
    <h1>${escape(config.title)}</h1>
    ${body}
  </div>
  <div class="actions">
    <span id="status"></span>
    <div class="spacer"></div>
    <button type="button" class="secondary" id="cancel">Cancel</button>
    <button type="submit" id="submit">${escape(config.submitLabel ?? 'Save')}</button>
  </div>
</form>
<script>
  const vscode = acquireVsCodeApi();
  const form = document.getElementById('form');
  const status = document.getElementById('status');
  const submitBtn = document.getElementById('submit');
  const cancelBtn = document.getElementById('cancel');
  const fields = ${fieldsJson};

  function collectValues() {
    const values = {};
    for (const f of fields) {
      const el = document.getElementById('f-' + f.id);
      if (!el) continue;
      if (f.type === 'checkbox') values[f.id] = el.checked;
      else if (f.type === 'number') values[f.id] = el.value === '' ? null : Number(el.value);
      else values[f.id] = el.value;
    }
    return values;
  }

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    if (!form.reportValidity()) return;
    submitBtn.disabled = true;
    cancelBtn.disabled = true;
    status.className = '';
    status.textContent = 'Saving...';
    vscode.postMessage({ type: 'submit', values: collectValues() });
  });

  cancelBtn.addEventListener('click', () => {
    vscode.postMessage({ type: 'cancel' });
  });

  window.addEventListener('message', (event) => {
    const msg = event.data;
    if (msg.type === 'submitting') {
      status.className = '';
      status.textContent = 'Saving...';
    } else if (msg.type === 'error') {
      status.className = 'error';
      status.textContent = msg.message;
      submitBtn.disabled = false;
      cancelBtn.disabled = false;
    } else if (msg.type === 'success') {
      status.className = 'success';
      status.textContent = 'Saved';
    }
  });

  // Focus the first input
  const firstInput = form.querySelector('input, select, textarea');
  if (firstInput) firstInput.focus();
</script>
</body>
</html>`
}
