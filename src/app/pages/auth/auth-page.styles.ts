/** Styles shared by the sign-in pages (centered card on the void background). */
export const AUTH_PAGE_STYLES = `
  .auth-page {
    min-height: calc(100vh - 100px);
    display: flex;
    flex-direction: column;
    align-items: center;
    padding: 56px 20px 72px;
    background: var(--vesa-void);
    color: var(--vesa-text);
  }
  .preview-note {
    display: flex;
    align-items: center;
    gap: 10px;
    max-width: 460px;
    width: 100%;
    margin-bottom: 16px;
    font-size: 12px;
    color: var(--vesa-dim);
  }
  .card {
    width: 100%;
    max-width: 460px;
    background: var(--vesa-panel);
    border: 1px solid var(--vesa-line);
    border-radius: 8px;
    padding: 32px 28px;
  }
  .card.center { text-align: center; }
  .eyebrow {
    font-family: var(--font-mono);
    font-size: 11px;
    letter-spacing: 0.18em;
    text-transform: uppercase;
    color: var(--vesa-faint);
    margin: 0 0 12px;
  }
  .eyebrow .tick { color: var(--vesa-red); }
  h1 {
    font-family: var(--font-display);
    font-size: 28px;
    font-weight: 700;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    line-height: 1.1;
    margin: 0 0 10px;
  }
  .lede {
    color: var(--vesa-dim);
    font-size: 14px;
    line-height: 1.55;
    margin: 0 0 22px;
  }
  .actions {
    display: flex;
    gap: 10px;
    justify-content: flex-end;
    flex-wrap: wrap;
    margin-top: 24px;
  }
  .card.center .actions { justify-content: center; }
  .fine {
    font-size: 12px;
    color: var(--vesa-faint);
    line-height: 1.5;
    margin: 18px 0 0;
  }
`;
