const encoder = new TextEncoder()
const decoder = new TextDecoder()
const SESSION_SECONDS = 60 * 60 * 24 * 7
const MAX_FILE_BYTES = 15 * 1024 * 1024
const SAFE_ID = /^[a-zA-Z0-9-]{1,80}$/

function b64(bytes) {
  let binary = ''
  for (const byte of bytes) binary += String.fromCharCode(byte)
  return btoa(binary)
}

function fromB64(value) {
  const binary = atob(value)
  return Uint8Array.from(binary, (character) => character.charCodeAt(0))
}

function base64Url(bytes) {
  return b64(bytes).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '')
}

function derElement(tag, value) {
  const length = value.length
  let encodedLength
  if (length < 128) {
    encodedLength = Uint8Array.of(length)
  } else {
    const byteCount = Math.ceil(Math.log2(length + 1) / 8)
    encodedLength = new Uint8Array(byteCount + 1)
    encodedLength[0] = 0x80 | byteCount
    for (let index = 0; index < byteCount; index += 1) {
      encodedLength[index + 1] = (length >> ((byteCount - index - 1) * 8)) & 0xff
    }
  }
  const result = new Uint8Array(1 + encodedLength.length + value.length)
  result[0] = tag
  result.set(encodedLength, 1)
  result.set(value, 1 + encodedLength.length)
  return result
}

function joinBytes(...values) {
  const result = new Uint8Array(values.reduce((total, value) => total + value.length, 0))
  let offset = 0
  for (const value of values) {
    result.set(value, offset)
    offset += value.length
  }
  return result
}

function rsaPkcs1ToPkcs8(privateKey) {
  const algorithm = Uint8Array.of(0x30, 0x0d, 0x06, 0x09, 0x2a, 0x86, 0x48, 0x86, 0xf7, 0x0d, 0x01, 0x01, 0x01, 0x05, 0x00)
  const contents = joinBytes(Uint8Array.of(0x02, 0x01, 0x00), algorithm, derElement(0x04, privateKey))
  return derElement(0x30, contents)
}

function json(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
  })
}

function isAllowedOrigin(origin, env) {
  return (env.APP_ORIGIN || '').split(',').map((item) => item.trim()).includes(origin)
}

function cors(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
    'X-Content-Type-Options': 'nosniff',
  }
}

async function hmac(secret, value) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  return new Uint8Array(await crypto.subtle.sign('HMAC', key, encoder.encode(value)))
}

async function deriveHash(value, salt) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(value), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({
    name: 'PBKDF2',
    salt: fromB64(salt),
    iterations: 90000,
    hash: 'SHA-256',
  }, key, 256)
  return b64(new Uint8Array(bits))
}

function equal(left, right) {
  if (typeof left !== 'string' || typeof right !== 'string' || left.length !== right.length) return false
  let diff = 0
  for (let i = 0; i < left.length; i += 1) diff |= left.charCodeAt(i) ^ right.charCodeAt(i)
  return diff === 0
}

async function emailId(env, email) {
  return base64Url(await hmac(env.INDEX_HMAC_SECRET, email.trim().toLocaleLowerCase('en-US')))
}

async function sign(env, encoded) {
  return base64Url(await hmac(env.SESSION_SIGNING_SECRET, encoded))
}

async function createSession(env, user, recovery = false) {
  const payload = {
    sub: user.id,
    emailId: user.emailId,
    recovery,
    exp: Date.now() + SESSION_SECONDS * 1000,
  }
  const data = base64Url(encoder.encode(JSON.stringify(payload)))
  return `${data}.${await sign(env, data)}`
}

async function session(request, env) {
  const auth = request.headers.get('Authorization') || ''
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : ''
  const [payload, supplied, extra] = token.split('.')
  if (!payload || !supplied || extra || !equal(await sign(env, payload), supplied)) return null
  try {
    const data = JSON.parse(decoder.decode(fromB64(payload.replaceAll('-', '+').replaceAll('_', '/'))))
    if (!data.sub || typeof data.exp !== 'number' || data.exp <= Date.now()) return null
    return data
  } catch {
    return null
  }
}

async function createAppJwt(env) {
  const now = Math.floor(Date.now() / 1000)
  const header = base64Url(encoder.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })))
  const body = base64Url(encoder.encode(JSON.stringify({ iat: now - 30, exp: now + 540, iss: env.GITHUB_APP_ID })))
  const input = `${header}.${body}`
  const pem = env.GITHUB_APP_PRIVATE_KEY.replace(/\\n/g, '\n')
  const isPkcs1 = pem.includes('BEGIN RSA PRIVATE KEY')
  const keyBytes = fromB64(pem.replace(/-----BEGIN (?:RSA )?PRIVATE KEY-----|-----END (?:RSA )?PRIVATE KEY-----|\s/g, ''))
  const pkcs8Bytes = isPkcs1 ? rsaPkcs1ToPkcs8(keyBytes) : keyBytes
  const key = await crypto.subtle.importKey('pkcs8', pkcs8Bytes, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign'])
  const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(input))
  return `${input}.${base64Url(new Uint8Array(signature))}`
}

let tokenCache = { value: '', expiresAt: 0 }

async function installationToken(env) {
  if (tokenCache.value && tokenCache.expiresAt > Date.now() + 60_000) return tokenCache.value
  const jwt = await createAppJwt(env)
  const response = await fetch(`https://api.github.com/app/installations/${env.GITHUB_INSTALLATION_ID}/access_tokens`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${jwt}`,
      'User-Agent': 'MyWorld-Vault-API',
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  })
  if (!response.ok) {
    const detail = await response.text()
    throw new Error(`GitHub App authentication failed (${response.status}): ${detail.slice(0, 500)}`)
  }
  const body = await response.json()
  tokenCache = { value: body.token, expiresAt: Date.parse(body.expires_at) }
  return tokenCache.value
}

async function github(env, path, init = {}) {
  const token = await installationToken(env)
  return fetch(`https://api.github.com/repos/${encodeURIComponent(env.GITHUB_OWNER)}/${encodeURIComponent(env.GITHUB_REPO)}/contents/${path
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${token}`,
      'User-Agent': 'MyWorld-Vault-API',
      Accept: init.raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...init.headers,
    },
  })
}

async function readFile(env, path, raw = false) {
  const response = await github(env, path, { raw })
  if (response.status === 404) return null
  if (!response.ok) throw new Error(`GitHub data read failed (${response.status}).`)
  if (raw) return new Uint8Array(await response.arrayBuffer())
  const result = await response.json()
  if (!result.content || result.encoding !== 'base64') throw new Error('GitHub returned an invalid file.')
  return fromB64(result.content.replace(/\s/g, ''))
}

async function writeFile(env, path, bytes, message) {
  const existing = await github(env, path)
  let sha
  if (existing.ok) sha = (await existing.json()).sha
  else if (existing.status !== 404) throw new Error(`GitHub file check failed (${existing.status}).`)
  const response = await github(env, path, {
    method: 'PUT',
    body: JSON.stringify({ message: `MyWorld: ${message}`, content: b64(bytes), ...(sha ? { sha } : {}) }),
  })
  if (!response.ok) throw new Error(response.status === 409 || response.status === 422
    ? 'Data se mezitím změnila. Obnovte stránku a zkuste znovu.'
    : `GitHub data write failed (${response.status}).`)
}

async function removeFile(env, path, message) {
  const existing = await github(env, path)
  if (existing.status === 404) return
  if (!existing.ok) throw new Error(`GitHub file check failed (${existing.status}).`)
  const { sha } = await existing.json()
  const response = await github(env, path, {
    method: 'DELETE',
    body: JSON.stringify({ message: `MyWorld: ${message}`, sha }),
  })
  if (!response.ok) throw new Error(`GitHub data delete failed (${response.status}).`)
}

async function removeTree(env, path) {
  const response = await github(env, path)
  if (response.status === 404) return
  if (!response.ok) throw new Error(`GitHub directory read failed (${response.status}).`)
  const entries = await response.json()
  for (const entry of entries) {
    if (entry.type === 'dir') await removeTree(env, entry.path)
    else if (entry.type === 'file') await removeFile(env, entry.path, 'delete account data')
  }
}

async function findNearbyPublicPlaces(latitude, longitude) {
  const query = `[out:json][timeout:25];(nwr(around:10000,${latitude},${longitude})["tourism"~"^(museum|attraction)$"]["access"!~"^(private|no|customers|permit|destination|delivery|locked)$"]["abandoned"!="yes"]["disused"!="yes"];nwr(around:10000,${latitude},${longitude})["historic"~"^(industrial|ruins|castle|monument|archaeological_site)$"]["access"~"^(yes|permissive|public)$"]["abandoned"!="yes"]["disused"!="yes"];);out center tags;`
  let lastError = null
  for (const endpoint of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'User-Agent': 'MyWorld-Discovery/1.0 (https://vufdux3-pixel.github.io/my-world/)',
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        },
        body: new URLSearchParams({ data: query }),
      })
      if (!response.ok || !response.headers.get('content-type')?.includes('json')) {
        lastError = new Error(`OpenStreetMap service returned ${response.status}.`)
        continue
      }

      const result = await response.json()
      if (!Array.isArray(result.elements)) {
        lastError = new Error('OpenStreetMap service returned an invalid response.')
        continue
      }
      return result.elements
        .map((element) => {
          const tags = element.tags || {}
          const name = tags.name || tags['name:cs']
          const resultLatitude = element.lat ?? element.center?.lat
          const resultLongitude = element.lon ?? element.center?.lon
          if (!name || !Number.isFinite(resultLatitude) || !Number.isFinite(resultLongitude)) return null

          const access = tags.access || ''
          if (['private', 'no', 'customers', 'permit', 'destination', 'delivery', 'locked'].includes(access)
            || tags.abandoned === 'yes' || tags.disused === 'yes') return null

          const category = tags.tourism === 'museum'
            ? 'Muzeum'
            : tags.tourism === 'attraction'
              ? 'Atrakce'
              : tags.historic === 'industrial'
                ? 'Industriální dědictví'
                : tags.historic === 'ruins'
                  ? 'Veřejně přístupné ruiny'
                  : 'Památka'
          return {
            id: `${element.type}/${element.id}`,
            name,
            detail: `${category}${tags['addr:city'] ? ` · ${tags['addr:city']}` : ''}`,
            latitude: resultLatitude,
            longitude: resultLongitude,
            sourceUrl: `https://www.openstreetmap.org/${element.type}/${element.id}`,
            accessStatus: ['yes', 'permissive', 'public'].includes(access)
              ? 'public-tagged'
              : 'verify-before-visit',
          }
        })
        .filter(Boolean)
        .slice(0, 80)
    } catch (error) {
      lastError = error
    }
  }
  throw new Error(`Online vyhledávání míst je momentálně nedostupné${lastError instanceof Error ? `: ${lastError.message}` : '.'}`)
}

async function readJson(env, path) {
  const bytes = await readFile(env, path)
  return bytes ? JSON.parse(decoder.decode(bytes)) : null
}

async function writeJson(env, path, data, message) {
  await writeFile(env, path, encoder.encode(JSON.stringify(data)), message)
}

function validEmail(value) {
  return typeof value === 'string' && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim())
}

function validPassword(value) {
  return typeof value === 'string' && value.length >= 12 && value.length <= 256
}

async function accountPath(env, email) {
  return `.myworld/accounts/${await emailId(env, email)}.json`
}

async function authenticate(request, env, mode) {
  const body = await request.json()
  const email = String(body.email || '').trim()
  if (!validEmail(email)) return json({ error: 'Zadejte platný e-mail.' }, 400)
  const path = await accountPath(env, email)
  const account = await readJson(env, path)

  if (mode === 'register') {
    const username = String(body.username || '').trim()
    if (username.length < 2 || username.length > 24) return json({ error: 'Uživatelské jméno musí mít 2 až 24 znaků.' }, 400)
    if (!validPassword(body.password)) return json({ error: 'Heslo musí mít alespoň 12 znaků.' }, 400)
    if (account) return json({ error: 'Tento e-mail už má účet. Zkuste se přihlásit.' }, 409)
    if (!/^[A-Za-z0-9+/]{22}==$/.test(body.recoverySalt || '')
      || !/^[A-Za-z0-9+/]{43}=$/.test(body.recoveryVerifier || '')
      || !body.envelope || typeof body.ciphertext !== 'string' || body.ciphertext.length > 3_000_000) {
      return json({ error: 'Registrace obsahuje neplatná šifrovací data.' }, 400)
    }
    const user = {
      id: crypto.randomUUID(),
      emailId: await emailId(env, email),
      passwordSalt: b64(crypto.getRandomValues(new Uint8Array(16))),
      recoverySalt: body.recoverySalt,
      recoveryVerifier: body.recoveryVerifier,
      createdAt: new Date().toISOString(),
    }
    user.passwordHash = await deriveHash(body.password, user.passwordSalt)
    await writeJson(env, `.myworld/keys/${user.id}.json`, body.envelope, 'save encrypted account key')
    await writeFile(env, `.myworld/vaults/${user.id}.enc`, encoder.encode(body.ciphertext), 'create encrypted account data')
    await writeJson(env, path, user, 'create account credentials')
    const token = await createSession(env, user)
    return json({ account: { id: user.id, email }, session: token })
  }

  if (mode === 'recover') {
    const code = String(body.recoveryCode || '').replaceAll('-', '').replace(/\s/g, '').toUpperCase()
    if (!account || !/^[A-Z2-9]{24}$/.test(code) || !account.recoverySalt || !account.recoveryVerifier) {
      return json({ error: 'E-mail nebo obnovovací kód není správný.' }, 401)
    }
    const verifier = await deriveHash(code, account.recoverySalt)
    if (!equal(verifier, account.recoveryVerifier)) return json({ error: 'E-mail nebo obnovovací kód není správný.' }, 401)
    const token = await createSession(env, account, true)
    return json({ account: { id: account.id, email }, session: token })
  }

  if (!account || !validPassword(body.password)) return json({ error: 'E-mail nebo heslo není správné.' }, 401)
  const passwordHash = await deriveHash(body.password, account.passwordSalt)
  if (!equal(passwordHash, account.passwordHash)) return json({ error: 'E-mail nebo heslo není správné.' }, 401)
  const token = await createSession(env, account)
  return json({ account: { id: account.id, email }, session: token })
}

async function requireMember(env, groupId, userId) {
  const group = await readJson(env, `.myworld/shared/${groupId}/access.json`)
  if (!group || !group.members.includes(userId)) return null
  return group
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || ''
    if (!isAllowedOrigin(origin, env)) return json({ error: 'Origin is not allowed.' }, 403)
    const headers = cors(origin)
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers })

    try {
      const url = new URL(request.url)
      const path = url.pathname
      if (!path.startsWith('/api/v1/')) return json({ error: 'Not found.' }, 404, headers)

      if (['/api/v1/auth/register', '/api/v1/auth/login', '/api/v1/auth/recover'].includes(path)
        && request.method === 'POST') {
        const limiter = env.AUTH_RATE_LIMITER
        if (!limiter) return json({ error: 'Přihlašovací ochrana není nakonfigurovaná.' }, 503, headers)
        const ip = request.headers.get('CF-Connecting-IP')
        if (!ip) return json({ error: 'Nelze ověřit zdroj připojení.' }, 400, headers)
        const limit = await limiter.limit({ key: ip })
        if (!limit.success) return json({ error: 'Příliš mnoho pokusů. Počkejte chvíli a zkuste to znovu.' }, 429, headers)
      }

      if (path === '/api/v1/auth/register' && request.method === 'POST') {
        const response = await authenticate(request, env, 'register')
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value)
        return response
      }
      if (path === '/api/v1/auth/login' && request.method === 'POST') {
        const response = await authenticate(request, env, 'login')
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value)
        return response
      }
      if (path === '/api/v1/auth/recover' && request.method === 'POST') {
        const response = await authenticate(request, env, 'recover')
        for (const [name, value] of Object.entries(headers)) response.headers.set(name, value)
        return response
      }

      if (path === '/api/v1/discover' && request.method === 'GET') {
        const latitudeValue = url.searchParams.get('lat')
        const longitudeValue = url.searchParams.get('lon')
        const latitude = Number(latitudeValue)
        const longitude = Number(longitudeValue)
        if (latitudeValue === null || longitudeValue === null
          || !Number.isFinite(latitude) || latitude < -90 || latitude > 90
          || !Number.isFinite(longitude) || longitude < -180 || longitude > 180) {
          return json({ error: 'Zadejte platné souřadnice oblasti.' }, 400, headers)
        }

        const limiter = env.DISCOVERY_RATE_LIMITER
        if (!limiter) return json({ error: 'Ochrana online vyhledávání není nakonfigurovaná.' }, 503, headers)
        const ip = request.headers.get('CF-Connecting-IP')
        if (!ip) return json({ error: 'Nelze ověřit zdroj připojení.' }, 400, headers)
        const limit = await limiter.limit({ key: ip })
        if (!limit.success) return json({ error: 'Online vyhledávání je dočasně omezené. Zkuste to za minutu.' }, 429, headers)

        try {
          const places = await findNearbyPublicPlaces(latitude, longitude)
          return json({ places }, 200, headers)
        } catch (error) {
          console.error('MyWorld online discovery failed:', error)
          return json({ error: 'Online databáze míst je momentálně nedostupná. Zkuste hledání později.' }, 503, headers)
        }
      }

      const auth = await session(request, env)
      if (!auth) return json({ error: 'Přihlášení vypršelo. Přihlaste se znovu.' }, 401, headers)

      if (path === '/api/v1/auth/logout' && request.method === 'POST') return json({ ok: true }, 200, headers)
      if (path === '/api/v1/auth/account' && request.method === 'DELETE') {
        const accountFile = `.myworld/accounts/${auth.emailId}.json`
        const user = await readJson(env, accountFile)
        if (!user || user.id !== auth.sub) return json({ error: 'Účet nebyl nalezen.' }, 404, headers)

        const sharedResponse = await github(env, '.myworld/shared')
        if (sharedResponse.ok) {
          const entries = await sharedResponse.json()
          for (const entry of entries) {
            if (entry.type !== 'dir' || !SAFE_ID.test(entry.name)) continue
            const groupPath = `.myworld/shared/${entry.name}`
            const group = await readJson(env, `${groupPath}/access.json`)
            if (!group) continue
            const isMember = group.members.includes(auth.sub)
            const hasInvite = group.invites.some((invite) => invite.userId === auth.sub)
            if (!isMember && !hasInvite) continue
            if (group.ownerId === auth.sub) {
              await removeTree(env, groupPath)
              continue
            }
            group.members = group.members.filter((member) => member !== auth.sub)
            group.invites = group.invites.filter((invite) => invite.userId !== auth.sub)
            if (isMember) await removeFile(env, `${groupPath}/keys/${auth.sub}.json`, 'remove account calendar key')
            await writeJson(env, `${groupPath}/access.json`, group, 'remove account from shared calendar')
          }
        } else if (sharedResponse.status !== 404) {
          throw new Error(`GitHub calendar list failed (${sharedResponse.status}).`)
        }

        await removeTree(env, `.myworld/files/${auth.sub}`)
        await removeFile(env, `.myworld/vaults/${auth.sub}.enc`, 'delete account vault')
        await removeFile(env, `.myworld/keys/${auth.sub}.json`, 'delete account key')
        await removeFile(env, accountFile, 'delete account credentials')
        return json({ ok: true }, 200, headers)
      }
      if (path === '/api/v1/auth/password' && request.method === 'PUT') {
        if (!auth.recovery) return json({ error: 'Změna hesla vyžaduje obnovovací kód.' }, 403, headers)
        const body = await request.json()
        if (!validPassword(body.password) || !body.envelope) return json({ error: 'Nové heslo musí mít alespoň 12 znaků.' }, 400, headers)
        const accountFile = `.myworld/accounts/${auth.emailId}.json`
        const user = await readJson(env, accountFile)
        if (!user || user.id !== auth.sub) return json({ error: 'Účet nebyl nalezen.' }, 404, headers)
        user.passwordSalt = b64(crypto.getRandomValues(new Uint8Array(16)))
        user.passwordHash = await deriveHash(body.password, user.passwordSalt)
        await writeJson(env, `.myworld/keys/${user.id}.json`, body.envelope, 'update encrypted account key')
        await writeJson(env, accountFile, user, 'update account password')
        return json({ ok: true, session: await createSession(env, user) }, 200, headers)
      }

      if (path === '/api/v1/key' && request.method === 'GET') {
        const envelope = await readJson(env, `.myworld/keys/${auth.sub}.json`)
        if (!envelope) return json({ error: 'Klíč účtu nebyl nalezen.' }, 404, headers)
        return json({ envelope }, 200, headers)
      }

      if (path === '/api/v1/vault') {
        const vaultPath = `.myworld/vaults/${auth.sub}.enc`
        if (request.method === 'GET') {
          const bytes = await readFile(env, vaultPath)
          if (!bytes) return json({ error: 'Šifrovaná mapa nebyla nalezena.' }, 404, headers)
          return json({ ciphertext: decoder.decode(bytes) }, 200, headers)
        }
        if (request.method === 'PUT') {
          const body = await request.json()
          if (typeof body.ciphertext !== 'string' || body.ciphertext.length > 3_000_000) {
            return json({ error: 'Šifrovaná mapa je neplatná nebo příliš velká.' }, 413, headers)
          }
          await writeFile(env, vaultPath, encoder.encode(body.ciphertext), 'update encrypted account data')
          return json({ ok: true }, 200, headers)
        }
      }

      const fileMatch = path.match(/^\/api\/v1\/files\/([a-zA-Z0-9-]{1,80})$/)
      if (fileMatch) {
        const filePath = `.myworld/files/${auth.sub}/${fileMatch[1]}.enc`
        if (request.method === 'GET') {
          const bytes = await readFile(env, filePath)
          if (!bytes) return json({ error: 'Soubor nebyl nalezen.' }, 404, headers)
          return json({ ciphertext: decoder.decode(bytes) }, 200, headers)
        }
        if (request.method === 'PUT') {
          const body = await request.json()
          if (typeof body.ciphertext !== 'string' || body.ciphertext.length > MAX_FILE_BYTES * 2) {
            return json({ error: 'Šifrovaný soubor je neplatný nebo větší než 15 MB.' }, 413, headers)
          }
          await writeFile(env, filePath, encoder.encode(body.ciphertext), 'save encrypted attachment')
          return json({ ok: true }, 200, headers)
        }
        if (request.method === 'DELETE') {
          await removeFile(env, filePath, 'delete encrypted attachment')
          return json({ ok: true }, 200, headers)
        }
      }

      if (path === '/api/v1/shared' && request.method === 'GET') {
        const response = await github(env, '.myworld/shared')
        if (response.status === 404) return json({ calendars: [] }, 200, headers)
        if (!response.ok) throw new Error(`GitHub calendar list failed (${response.status}).`)
        const entries = await response.json()
        const calendars = []
        for (const entry of entries) {
          if (entry.type !== 'dir' || !SAFE_ID.test(entry.name)) continue
          const group = await readJson(env, `.myworld/shared/${entry.name}/access.json`)
          if (group?.members.includes(auth.sub)) {
            calendars.push({
              id: group.id,
              ownerId: group.ownerId,
              memberIds: group.members,
            })
          }
        }
        return json({ calendars }, 200, headers)
      }

      if (path === '/api/v1/shared' && request.method === 'POST') {
        const body = await request.json()
        if (!SAFE_ID.test(body.id || '') || typeof body.ciphertext !== 'string' || typeof body.wrappedKey !== 'string') {
          return json({ error: 'Neplatný sdílený kalendář.' }, 400, headers)
        }
        const groupPath = `.myworld/shared/${body.id}`
        if (await readJson(env, `${groupPath}/access.json`)) return json({ error: 'Kalendář už existuje.' }, 409, headers)
        await writeFile(env, `${groupPath}/data.enc`, encoder.encode(body.ciphertext), 'create encrypted shared calendar')
        await writeJson(env, `${groupPath}/keys/${auth.sub}.json`, { wrappedKey: body.wrappedKey }, 'save shared calendar key')
        await writeJson(env, `${groupPath}/access.json`, {
          id: body.id,
          ownerId: auth.sub,
          members: [auth.sub],
          invites: [],
        }, 'create shared calendar access')
        return json({ ok: true }, 201, headers)
      }

      const sharedRoute = path.match(/^\/api\/v1\/shared\/([a-zA-Z0-9-]{1,80})(?:\/(data|key|invites))?$/)
      if (sharedRoute) {
        const [, groupId, action] = sharedRoute
        const group = await requireMember(env, groupId, auth.sub)
        if (!group) return json({ error: 'K tomuto sdílenému kalendáři nemáte přístup.' }, 403, headers)
        if (action === 'data') {
          const dataPath = `.myworld/shared/${groupId}/data.enc`
          if (request.method === 'GET') {
            const bytes = await readFile(env, dataPath)
            if (!bytes) return json({ error: 'Sdílený kalendář nebyl nalezen.' }, 404, headers)
            return json({ ciphertext: decoder.decode(bytes) }, 200, headers)
          }
          if (request.method === 'PUT') {
            const body = await request.json()
            if (typeof body.ciphertext !== 'string' || body.ciphertext.length > 3_000_000) return json({ error: 'Neplatný obsah kalendáře.' }, 413, headers)
            await writeFile(env, dataPath, encoder.encode(body.ciphertext), 'update encrypted shared calendar')
            return json({ ok: true }, 200, headers)
          }
        }
        if (action === 'key') {
          const keyPath = `.myworld/shared/${groupId}/keys/${auth.sub}.json`
          if (request.method === 'GET') {
            const key = await readJson(env, keyPath)
            if (!key) return json({ error: 'Klíč sdíleného kalendáře nebyl nalezen.' }, 404, headers)
            return json(key, 200, headers)
          }
          if (request.method === 'PUT') {
            const body = await request.json()
            if (typeof body.wrappedKey !== 'string') return json({ error: 'Neplatný klíč.' }, 400, headers)
            await writeJson(env, keyPath, { wrappedKey: body.wrappedKey }, 'save shared calendar key')
            return json({ ok: true }, 200, headers)
          }
        }
        if (action === 'invites' && request.method === 'POST') {
          if (group.ownerId !== auth.sub) return json({ error: 'Pozvánky může vytvářet pouze vlastník kalendáře.' }, 403, headers)
          const body = await request.json()
          if (!validEmail(body.email)) return json({ error: 'Zadejte platný e-mail pozvaného účtu.' }, 400, headers)
          const invited = await readJson(env, await accountPath(env, body.email))
          if (!invited) return json({ error: 'Účet s tímto e-mailem ještě není zaregistrován.' }, 404, headers)
          const code = base64Url(crypto.getRandomValues(new Uint8Array(24)))
          group.invites.push({ codeHash: base64Url(await hmac(env.SESSION_SIGNING_SECRET, code)), userId: invited.id })
          await writeJson(env, `.myworld/shared/${groupId}/access.json`, group, 'invite account to calendar')
          return json({ inviteCode: code }, 201, headers)
        }
        if (!action && request.method === 'GET') {
          return json({
            calendar: {
              id: group.id,
              ownerId: group.ownerId,
              memberIds: group.members,
            },
          }, 200, headers)
        }
        return json({ error: 'Method not allowed.' }, 405, headers)
      }

      const acceptRoute = path.match(/^\/api\/v1\/shared\/invites\/([A-Za-z0-9_-]{20,80})\/accept$/)
      if (acceptRoute && request.method === 'POST') {
        const codeHash = base64Url(await hmac(env.SESSION_SIGNING_SECRET, acceptRoute[1]))
        const response = await github(env, '.myworld/shared')
        if (!response.ok && response.status !== 404) throw new Error(`GitHub calendar list failed (${response.status}).`)
        const entries = response.status === 404 ? [] : await response.json()
        for (const entry of entries) {
          if (entry.type !== 'dir' || !SAFE_ID.test(entry.name)) continue
          const accessPath = `.myworld/shared/${entry.name}/access.json`
          const group = await readJson(env, accessPath)
          const inviteIndex = group?.invites.findIndex((invite) =>
            invite.userId === auth.sub && equal(invite.codeHash, codeHash))
          if (inviteIndex === undefined || inviteIndex < 0) continue
          group.members = [...new Set([...group.members, auth.sub])]
          group.invites.splice(inviteIndex, 1)
          await writeJson(env, accessPath, group, 'accept calendar invitation')
          const key = await readJson(env, `.myworld/shared/${entry.name}/keys/${group.ownerId}.json`)
          const data = await readFile(env, `.myworld/shared/${entry.name}/data.enc`)
          return json({
            calendar: {
              id: group.id,
              ownerId: group.ownerId,
              memberIds: group.members,
            },
            ownerWrappedKey: key?.wrappedKey,
            ciphertext: data ? decoder.decode(data) : null,
          }, 200, headers)
        }
        return json({ error: 'Pozvánka je neplatná, vypršela nebo patří jinému účtu.' }, 404, headers)
      }

      return json({ error: 'Not found.' }, 404, headers)
    } catch (error) {
      console.error('MyWorld API error:', error)
      return json({ error: error instanceof Error ? error.message : 'Požadavek se nezdařil.' }, 500, headers)
    }
  },
}
