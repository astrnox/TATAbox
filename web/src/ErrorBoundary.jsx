/**
 * React 错误边界：捕获壳/适配层渲染异常，提供可恢复 UI（重试 / 回首页 / 切回旧版页面 / 刷新）
 */
import React from 'react';
import { getLegacyHref } from './legacy/legacyEntry.js';

export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
    this.handleReset = this.handleReset.bind(this);
    this.handleGoHome = this.handleGoHome.bind(this);
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    console.error('[react-shell] 错误边界捕获渲染异常:', error, info);
  }

  handleReset() {
    this.setState({ error: null });
  }

  handleGoHome() {
    this.setState({ error: null });
    try { window.location.hash = '#/'; } catch (e) { /* 忽略 */ }
  }

  render() {
    if (this.state.error) {
      const message = String((this.state.error && this.state.error.message) || this.state.error || '未知错误');
      let legacyHref = 'legacy.html#/';
      try {
        legacyHref = getLegacyHref(typeof window !== 'undefined' ? (window.location.hash || '#/').replace(/^#/, '') : '/');
      } catch (e) { /* 忽略 */ }
      return (
        <div className="shell-error-boundary" role="alert">
          <div className="shell-error-card">
            <h1 className="shell-error-title">TATABOX 页面出现异常</h1>
            <p className="shell-error-desc">React 轻壳捕获到渲染错误。可以重试、返回首页，或切回旧版页面继续使用。</p>
            <pre className="shell-error-detail">{message}</pre>
            <div className="shell-error-actions">
              <button type="button" className="shell-btn shell-btn--primary" onClick={this.handleReset}>重试</button>
              <button type="button" className="shell-btn" onClick={this.handleGoHome}>返回首页</button>
              <a className="shell-btn" href={legacyHref}>打开旧版页面</a>
              <button type="button" className="shell-btn" onClick={() => window.location.reload()}>刷新页面</button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
