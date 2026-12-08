import { createSocket } from 'node:dgram'
import { isIP } from 'node:net'
import type { Server } from '../../shared/launcher'

export function serverAddress(value: string): string {
  const raw = value.trim()
  const match = /^(\[[0-9a-fA-F:]+\]|[a-zA-Z0-9.-]+)(?::(\d{1,5}))?$/.exec(raw)
  if (!match || raw.length > 259 || (match[2] && (+match[2] <= 0 || +match[2] > 65535))) {
    throw new Error('请输入有效的服务器地址，例如 play.example.com:25565。')
  }
  if (match[1].startsWith('[') && !isIP(match[1].slice(1, -1))) throw new Error('IPv6 地址无效。')
  return raw
}

export function discoverLan(): Promise<Server[]> {
  return new Promise((resolve, reject) => {
    const servers = new Map<string, Server>()
    const socket = createSocket({ type: 'udp4', reuseAddr: true })
    const finish = (error?: Error): void => {
      clearTimeout(timer)
      socket.close()
      if (error) reject(new Error('无法监听局域网广播：' + error.message))
      else resolve([...servers.values()])
    }
    const timer = setTimeout(finish, 3500)
    socket.once('error', finish)
    socket.on('message', (message, remote) => {
      const match = /\[MOTD\](.{0,256})\[\/MOTD\]\[AD\](\d{1,5})\[\/AD\]/s.exec(
        message.toString('utf8', 0, 1200)
      )
      if (match && +match[2] > 0 && +match[2] <= 65535 && servers.size < 100) {
        const address = remote.address + ':' + match[2]
        servers.set(address, { name: match[1] || remote.address, address })
      }
    })
    socket.bind(4445, () => {
      try {
        socket.addMembership('224.0.2.60')
      } catch (error) {
        finish(error as Error)
      }
    })
  })
}
