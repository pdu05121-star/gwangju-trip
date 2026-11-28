// 둘이 같은 데이터를 보도록 여행 상태를 저장하는 Vercel 함수
// Vercel 프로젝트에 Upstash Redis(Storage 탭)를 연결하면 환경변수가 자동으로 들어옵니다.
const KEY = 'gwangju-trip-state';
const MAX_BYTES = 100 * 1024;

function getEnv() {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  return { url, token };
}

async function redis(url, token, command) {
  const r = await fetch(url, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(command),
  });
  if (!r.ok) throw new Error('redis ' + r.status);
  const j = await r.json();
  return j.result;
}

async function readState(url, token) {
  const raw = await redis(url, token, ['GET', KEY]);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch (e) { return null; }
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const { url, token } = getEnv();
  if (!url || !token) {
    res.status(503).json({ error: 'storage not configured' });
    return;
  }

  try {
    if (req.method === 'GET') {
      res.status(200).json(await readState(url, token));
      return;
    }

    if (req.method === 'POST') {
      let incoming = req.body;
      if (typeof incoming === 'string') incoming = JSON.parse(incoming);
      if (!incoming || typeof incoming !== 'object' || !incoming.updatedAt) {
        res.status(400).json({ error: 'bad state' });
        return;
      }
      const text = JSON.stringify(incoming);
      if (text.length > MAX_BYTES) {
        res.status(413).json({ error: 'too large' });
        return;
      }
      // 더 최근에 저장된 게 있으면 그걸 돌려줘서 화면이 그걸 따르게 함
      const current = await readState(url, token);
      if (current && Number(current.updatedAt) > Number(incoming.updatedAt)) {
        res.status(200).json(current);
        return;
      }
      await redis(url, token, ['SET', KEY, text]);
      res.status(200).json(incoming);
      return;
    }

    res.status(405).json({ error: 'method not allowed' });
  } catch (e) {
    res.status(500).json({ error: 'storage error' });
  }
};
