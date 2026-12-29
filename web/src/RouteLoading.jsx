import React from 'react';

export default function RouteLoading({ label }) {
  return (
    <div className="shell-route-status" role="status" aria-live="polite">
      <span className="shell-spinner" aria-hidden="true" />
      <span className="shell-route-status-text">{label || '加载中…'}</span>
    </div>
  );
}
