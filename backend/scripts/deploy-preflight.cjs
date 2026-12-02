'use strict';
// Offline configuration inspection. No network, database connection, mail sending, or file mutation.
const path = require('node:path');
const fs = require('node:fs');

function inspect(env, validate) {
  const problems = [];
  if (env.NODE_ENV !== 'production') problems.push('NODE_ENV must be production for the release check.');
  let normalized;
  try { normalized = validate({ ...env }); }
  catch (error) {
    // The validator emits fixed variable names, never configuration values.
    problems.push(error instanceof Error ? error.message : 'CONFIGURATION_INVALID');
  }
  if (normalized && normalized.MAIL_TRANSPORT !== 'resend') problems.push('MAIL_TRANSPORT must be resend for this release.');
  // 보내는 주소와 API Key는 관리자 화면(메일 설정)에서도 저장할 수 있다. 이 점검은 환경변수만 보므로 없으면 알려 주고, 시험 준비 완료로 보지 않는다.
  if (normalized && normalized.MAIL_SENDING_ENABLED !== 'false' && (!normalized.RESEND_API_KEY || !normalized.RESEND_FROM_EMAIL)) {
    problems.push('RESEND_API_KEY / RESEND_FROM_EMAIL not set in the environment: save them in the admin mail settings before testing mail.');
  }
  const paused = normalized?.MAIL_SENDING_ENABLED === 'false';
  if (paused) problems.push('MAIL_SENDING_ENABLED=false: sending and new email verification requests are paused.');
  return { configurationValid: Boolean(normalized), readyForMailTest: problems.length === 0,
    externalServicesVerified: false, mailPaused: paused, problems };
}
function main() {
  const target = path.resolve(__dirname, '../dist/src/config/env.validation.js');
  if (!fs.existsSync(target)) { console.error(JSON.stringify({ code: 'BUILD_REQUIRED' })); process.exitCode = 1; return; }
  const { validateEnvironment } = require(target);
  const result = inspect(process.env, validateEnvironment);
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.readyForMailTest ? 0 : result.configurationValid ? 2 : 1;
}
module.exports = { inspect };
if (require.main === module) main();
