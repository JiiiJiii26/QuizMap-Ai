// Centralized API client with credentials support
export async function api(method, url, body) {
  let res;
  try {
    res = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw Object.assign(new Error('Connection lost. Please check your network and try again.'), { network: true });
  }

  const text = await res.text();
  let json = {};
  try {
    json = JSON.parse(text);
  } catch {
    // response was not JSON
  }

  if (!res.ok) {
    const err = new Error(json.error || 'Something went wrong.');
    err.status = res.status;
    err.details = json.details;
    throw err;
  }

  return json;
}

export const get = (url) => api('GET', url);
export const post = (url, body) => api('POST', url, body || {});
export const patch = (url, body) => api('PATCH', url, body);
export const put = (url, body) => api('PUT', url, body);
export const del = (url) => api('DELETE', url);

export function fmt(s) {
  return String(s ?? '')
    .replace(/(^|[\s(,=])-(?=[\dxy(])/g, '$1−')
    .replace(/ - /g, ' − ');
}

export function cleanAiText(s) {
  return fmt(
    String(s ?? '')
      .replace(/\$([^$]+)\$/g, '$1')
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/\*([^*]+)\*/g, '$1'),
  );
}

export function when(iso) {
  if (!iso) return '-';
  try {
    return new Date(iso).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
  } catch {
    return iso;
  }
}

export function heatStyle(pct) {
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  const hue = Math.round((p / 100) * 125); // 0 (red) -> 125 (green)
  return {
    background: `hsl(${hue} 70% 88%)`,
    color: `hsl(${hue} 60% 22%)`,
  };
}
