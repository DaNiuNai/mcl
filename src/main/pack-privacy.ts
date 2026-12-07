// Launcher credentials are machine-local. These paths can also be embedded in old client archives.
export function privatePackPath(path: string): boolean {
  const components = path.toLowerCase().split('/')
  return components.some(
    (p) =>
      p === '.git' ||
      p === '.ssh' ||
      p === '.aws' ||
      p === '.env' ||
      p.startsWith('.env.') ||
      /\.(?:key|pem|p12|pfx|keychain|jks)$/.test(p) ||
      /(?:^|[._-])(?:credentials?|secrets?|(?:access|refresh|auth|client)?tokens?|passwords?)(?:[._-]|$)/.test(
        p
      ) ||
      /^(?:launcher_(?:accounts(?:_microsoft_store)?|profiles(?:_microsoft_store)?|credentials)|accounts?|auth_accounts|msa_accounts|usercache|usernamecache)\.(?:json|ini|cfg|dat|txt)$/.test(
        p
      )
  )
}

import { createReadStream } from 'node:fs'
export async function containsCredential(full: string, rel: string): Promise<boolean> {
  if (
    !/^(?:config|defaultconfigs|kubejs|scripts)\/.*\.(?:json5?|toml|ini|cfg|ya?ml|properties|txt|conf|js|ts)$/i.test(
      rel
    )
  )
    return false
  const secret =
    /(?:\b(?:access[_-]?token|refresh[_-]?token|client[_-]?secret|api[_-]?key|password)\b["']?\s*[:=]\s*["']?(?!null\b|false\b|true\b|none\b)[\w+./=-]{8,}|-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----|discord(?:app)?\.com\/api\/webhooks\/\d+\/[\w-]+)/i
  let trailing = ''
  for await (const chunk of createReadStream(full, { encoding: 'utf8' })) {
    const text = trailing + chunk
    if (secret.test(text)) return true
    trailing = text.slice(-256)
  }
  return false
}
