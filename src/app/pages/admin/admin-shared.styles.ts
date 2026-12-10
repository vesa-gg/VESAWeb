/** Styles shared by the admin tabs (panels, tables, small forms). */
export const ADMIN_SHARED_STYLES = `
  .panel-block {
    background: var(--vesa-panel);
    border: 1px solid var(--vesa-line);
    border-radius: 6px;
    margin-bottom: 24px;
    overflow: hidden;
  }
  .panel-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 16px;
    padding: 18px 22px;
    border-bottom: 1px solid var(--vesa-line);
  }
  .panel-head h3 {
    font-family: var(--font-display);
    font-size: 19px;
    font-weight: 600;
    letter-spacing: 0.08em;
    text-transform: uppercase;
    margin: 0;
    color: var(--vesa-text);
  }
  .panel-head .hint {
    font-family: var(--font-mono);
    font-size: 10px;
    letter-spacing: 0.16em;
    text-transform: uppercase;
    color: var(--vesa-faint);
  }
  .panel-body { padding: 20px 22px; }
  .panel-body > p.note {
    color: var(--vesa-dim);
    font-size: 13px;
    margin: 0 0 16px;
  }

  table.admin-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 13px;
  }
  .admin-table th {
    text-align: left;
    font-family: var(--font-mono);
    font-size: 10px;
    font-weight: 400;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--vesa-faint);
    padding: 10px 22px;
    border-bottom: 1px solid var(--vesa-line);
  }
  .admin-table td {
    padding: 12px 22px;
    border-bottom: 1px solid var(--vesa-line);
    color: var(--vesa-text);
    vertical-align: middle;
  }
  .admin-table tr:last-child td { border-bottom: none; }
  .admin-table tr.selected td { background: var(--vesa-raised); }
  .admin-table .muted { color: var(--vesa-dim); }
  .admin-table .num {
    font-family: var(--font-mono);
    font-variant-numeric: tabular-nums;
  }
  .admin-table .actions {
    display: flex;
    gap: 8px;
    justify-content: flex-end;
    white-space: nowrap;
  }
  .empty {
    padding: 22px;
    color: var(--vesa-dim);
    font-size: 13px;
  }

  .form-row {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: flex-end;
  }
  .field {
    display: flex;
    flex-direction: column;
    gap: 6px;
    flex: 1;
    min-width: 160px;
  }
  .field label {
    font-family: var(--font-mono);
    font-size: 10px;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--vesa-faint);
  }
  .field input, .field select {
    background: var(--vesa-void);
    border: 1px solid var(--vesa-line-strong);
    border-radius: 4px;
    color: var(--vesa-text);
    font: inherit;
    font-size: 13px;
    padding: 9px 12px;
  }
  .field input:focus, .field select:focus {
    outline: none;
    border-color: var(--vesa-blue);
  }

  .mini-btn {
    font-family: var(--font-mono);
    font-size: 10px;
    letter-spacing: 0.14em;
    text-transform: uppercase;
    background: transparent;
    border: 1px solid var(--vesa-line-strong);
    border-radius: 4px;
    color: var(--vesa-dim);
    padding: 6px 10px;
    cursor: pointer;
  }
  .mini-btn:hover, .mini-btn:focus-visible { color: var(--vesa-text); border-color: var(--vesa-blue); }
  .mini-btn.danger:hover, .mini-btn.danger:focus-visible { border-color: var(--vesa-red); color: var(--vesa-red); }

  @media (max-width: 760px) {
    .admin-table th, .admin-table td { padding: 10px 14px; }
    .hide-sm { display: none; }
  }
`;
