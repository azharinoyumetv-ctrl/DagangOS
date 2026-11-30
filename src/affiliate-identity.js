const diditApi = 'https://verification.didit.me/v3/session/';
const uuidPattern = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const approved = status => typeof status === 'string' && status.toLowerCase() === 'approved';

export function identityConfigured(env, url) {
  const environment = env.DIDIT_AFFILIATE_ENVIRONMENT || 'live';
  const production = ['dagangos.com', 'www.dagangos.com'].includes(url.hostname);
  const preview = !production && url.hostname === env.DIDIT_AFFILIATE_SANDBOX_HOST;
  return Boolean(env.DIDIT_AFFILIATE_API_KEY && uuidPattern.test(env.DIDIT_AFFILIATE_WORKFLOW_ID || '')
    && (environment === 'live' || (environment === 'sandbox' && preview)));
}

async function requestIdentity(apiKey, url, body) {
  const headers = { 'x-api-key': apiKey, Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  const response = await fetch(url, {
    method: body ? 'POST' : 'GET', headers, body: body && JSON.stringify(body),
    redirect: 'manual', signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('Identity verification service is unavailable');
  return response.json();
}

function hostedUrl(value) {
  const url = new URL(value);
  if (url.origin !== 'https://verify.didit.me' || url.username || url.password
    || !/^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?session\/[A-Za-z0-9_-]+\/?$/i.test(url.pathname)) {
    throw new Error('Invalid hosted identity verification link');
  }
  return url.href;
}

function assertSession(data, env, affiliateId) {
  if (!uuidPattern.test(data?.session_id || '') || data.vendor_data !== affiliateId
    || data.workflow_id !== env.DIDIT_AFFILIATE_WORKFLOW_ID) {
    throw new Error('Identity verification session does not match the application');
  }
}

export async function createIdentitySession(env, affiliateId, callback) {
  const data = await requestIdentity(env.DIDIT_AFFILIATE_API_KEY, diditApi, {
    workflow_id: env.DIDIT_AFFILIATE_WORKFLOW_ID, vendor_data: affiliateId,
    callback, callback_method: 'initiator', language: 'id',
    // Didit rejects sandbox scenarios on live applications.
    ...(env.DIDIT_AFFILIATE_ENVIRONMENT === 'sandbox' ? { sandbox_scenario: 'approve' } : {}),
  });
  assertSession(data, env, affiliateId);
  return { id: data.session_id, url: hostedUrl(data.url) };
}

export async function readIdentitySession(env, affiliateId, sessionId) {
  if (!uuidPattern.test(sessionId)) throw new Error('Invalid identity verification session');
  const data = await requestIdentity(env.DIDIT_AFFILIATE_API_KEY, `${diditApi}${sessionId}/decision/`);
  assertSession(data, env, affiliateId);
  if (data.session_id !== sessionId || data.session_kind !== 'user' || typeof data.status !== 'string'
    || data.environment !== (env.DIDIT_AFFILIATE_ENVIRONMENT || 'live')) {
    throw new Error('Identity verification decision does not match the session');
  }
  const status = data.status.toLowerCase().replaceAll('_', ' ');
  if (approved(status)) {
    const verified = ['liveness_checks', 'face_matches'].every(check =>
      Array.isArray(data[check]) && data[check].some(result => approved(result?.status)));
    const document = Array.isArray(data.id_verifications) && data.id_verifications.find(result => approved(result?.status));
    const name = typeof document?.full_name === 'string' ? document.full_name.trim() : '';
    return verified && name && name.length <= 100 && !/[\x00-\x1f\x7f]/.test(name)
      ? { status: 'verified', name } : { status: 'unconfirmed' };
  }
  if (['not started', 'in progress', 'resubmitted', 'awaiting user'].includes(status)) {
    return { status: 'in progress', url: hostedUrl(data.session_url) };
  }
  if (['expired', 'abandoned', 'kyc expired'].includes(status)) return { status: 'expired' };
  if (status === 'in review') return { status: 'review' };
  if (status === 'declined') return { status: 'declined' };
  return { status: 'unconfirmed' };
}
