const GITHUB = 'https://api.github.com';
const BRANCH = 'main';
const TOKEN_SECONDS = 540;
const GITHUB_TIMEOUT_MS = 10_000;
const DEPLOY_WORKFLOWS = ['pages.yml', 'cloudflare.yml'];

const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const base64url = (bytes) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const encodeJson = (value) => base64url(new TextEncoder().encode(JSON.stringify(value)));
const hasApp = (env) => Boolean(env.GITHUB_APP_ID && env.GITHUB_APP_PRIVATE_KEY && env.GITHUB_REPO);

async function appJwt(env) {
  const der = fromBase64(env.GITHUB_APP_PRIVATE_KEY.replace(/-----[^-]+-----/g, '').replace(/\s/g, ''));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${encodeJson({ alg: 'RS256', typ: 'JWT' })}.${encodeJson({ iat: now - 60, exp: now + TOKEN_SECONDS, iss: env.GITHUB_APP_ID })}`;
  const signature = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(unsigned)));
  return `${unsigned}.${base64url(signature)}`;
}

async function github(path, token, init = {}) {
  const response = await fetch(`${GITHUB}${path}`, {
    ...init,
    signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'User-Agent': 'flowwood-website', 'X-GitHub-Api-Version': '2022-11-28', ...init.headers },
  });
  if (!response.ok) throw new Error(`GitHub ${response.status} ${path}`);
  return response;
}

async function installationToken(env) {
  const jwt = await appJwt(env);
  const installation = await (await github(`/repos/${env.GITHUB_REPO}/installation`, jwt)).json();
  const { token } = await (await github(`/app/installations/${installation.id}/access_tokens`, jwt, { method: 'POST' })).json();
  return token;
}

export async function dispatchRebuild(env, reason) {
  if (!hasApp(env)) {
    console.log(`rebuild not dispatched (no GitHub App configured): ${reason}`);
    return;
  }
  const token = await installationToken(env);
  const dispatch = (workflow) => github(`/repos/${env.GITHUB_REPO}/actions/workflows/${workflow}/dispatches`, token, { method: 'POST', body: JSON.stringify({ ref: BRANCH }) });
  await Promise.all(DEPLOY_WORKFLOWS.map(dispatch));
  console.log(`rebuild dispatched: ${reason}`);
}
