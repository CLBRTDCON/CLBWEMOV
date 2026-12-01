// Only public metadata is eligible. Never cache playback resolutions or account endpoints.
const policies = new Map([
  ['/api/catalog', [900, 86400]],
  ['/api/platform-catalog', [1800, 86400]],
  ['/api/series/catalog', [1800, 86400]],
  ['/api/series/detail', [1800, 86400]],
  ['/api/anime/catalog', [1800, 86400]],
  ['/api/anime/detail', [1800, 86400]],
  ['/api/ficha/title', [1800, 86400]],
  ['/api/catalognet/catalog', [900, 86400]],
  ['/api/catalognet/detail', [900, 86400]],
  ['/api/documentaries/catalog', [1800, 86400]],
  ['/api/documentaries/detail', [1800, 86400]],
  ['/api/releases', [900, 86400]],
  ['/api/kids/catalog', [1800, 86400]],
  ['/api/kids/detail', [1800, 86400]],
  ['/api/tv/catalog', [600, 3600]],
  ['/api/tv/filters', [600, 3600]],
  ['/api/movie', [1800, 86400]],
]);
export function publicMetadata(req, res) {
  if (req.method !== 'GET') return;
  const policy = policies.get(new URL(req.url, 'http://clb.invalid').pathname);
  if (!policy) return;
  const writeHead = res.writeHead;
  res.writeHead = function (status, ...args) {
    const cookies = args[0] && typeof args[0] === 'object' && Object.keys(args[0]).some(name => name.toLowerCase() === 'set-cookie');
    if (status === 200 && !cookies && !this.getHeader('Set-Cookie')) {
      this.setHeader('Vercel-CDN-Cache-Control', `public, s-maxage=${policy[0]}, stale-while-revalidate=${policy[1]}`);
    }
    return writeHead.call(this, status, ...args);
  };
}
