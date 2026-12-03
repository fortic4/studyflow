/**
 * StudyFlow Cloud Deployment Configuration
 * For GitHub Pages + Render / Koyeb split architecture:
 * - In GitHub Actions, vars.STUDYFLOW_API_URL automatically overwrites apiBaseUrl if configured.
 * - You can also override it anytime in the browser via ?api=https://your-service.onrender.com
 *   or by clicking the "API" status indicator in the top navigation bar.
 */
window.STUDYFLOW_CONFIG = window.STUDYFLOW_CONFIG || {
  apiBaseUrl: 'https://studyflow-api-linw.onrender.com',
};
