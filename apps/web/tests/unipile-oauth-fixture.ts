/** Loopback stand-in for Unipile's public User MCP OAuth metadata and account-list tool. */
import { once } from 'node:events'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'

/** Isolated vendor endpoint and observations for the LinkedIn sign-in scenario. */
export interface UnipileOAuthFixture {
  readonly origin: string
  readonly authorizationQuery: () => URLSearchParams | undefined
  readonly calls: () => number
  readonly close: () => Promise<void>
}

/**
 * Start an OAuth server using the provider's advertised scopes, PKCE and public-client registration.
 * @returns the listener and observations; callers close it after their Host and browser.
 */
export async function startUnipileOAuthFixture(): Promise<UnipileOAuthFixture> {
  let origin = ''
  let query: URLSearchParams | undefined
  let calls = 0
  let client: { readonly redirect_uris: string[] } | undefined
  const json = (response: ServerResponse, value: object, status = 200): void => {
    response.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(value))
  }
  const read = async (request: IncomingMessage): Promise<string> => {
    const chunks: Buffer[] = []
    for await (const chunk of request) {
      if (!(chunk instanceof Uint8Array)) throw new Error('Expected request bytes')
      chunks.push(Buffer.from(chunk))
    }
    return Buffer.concat(chunks).toString()
  }
  const handle = async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const url = new URL(request.url, origin)
    if (url.pathname === '/.well-known/oauth-protected-resource/mcp') {
      json(response, { resource: origin + '/mcp', authorization_servers: [origin], bearer_methods_supported: ['header'], scopes_supported: ['mcp:read', 'mcp:write'] })
    } else if (url.pathname === '/.well-known/oauth-authorization-server') {
      json(response, { issuer: origin, authorization_endpoint: origin + '/oauth/authorize', token_endpoint: origin + '/oauth/token',
        registration_endpoint: origin + '/oauth/register', response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'],
        scopes_supported: ['mcp:read', 'mcp:write'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
        authorization_response_iss_parameter_supported: true })
    } else if (url.pathname === '/oauth/register') {
      client = JSON.parse(await read(request)) as { redirect_uris: string[] }
      json(response, { ...client, client_id: 'unipile-fixture-client', token_endpoint_auth_method: 'none' }, 201)
    } else if (url.pathname === '/oauth/authorize') {
      query = url.searchParams
      const registeredRedirect = client?.redirect_uris.includes(query.get('redirect_uri') ?? '')
      if (query.get('code_challenge_method') !== 'S256' || !query.get('code_challenge') || !registeredRedirect) {
        json(response, { error: 'invalid_request' }, 400)
        return
      }
      const callback = new URL(query.get('redirect_uri')!)
      callback.searchParams.set('code', 'unipile-fixture-code')
      callback.searchParams.set('state', query.get('state')!)
      callback.searchParams.set('iss', origin)
      response.writeHead(302, { location: callback.href }).end()
    } else if (url.pathname === '/oauth/token') {
      const form = new URLSearchParams(await read(request))
      if (!form.get('code_verifier')) { json(response, { error: 'invalid_grant' }, 400); return }
      json(response, { access_token: 'unipile-fixture-access', refresh_token: 'unipile-fixture-refresh', token_type: 'Bearer', expires_in: 3600, scope: 'mcp:read mcp:write' })
    } else if (url.pathname === '/mcp') {
      if (request.headers.authorization !== 'Bearer unipile-fixture-access') {
        response.writeHead(401, { 'www-authenticate': `Bearer resource_metadata="${origin}/.well-known/oauth-protected-resource/mcp"` }).end()
        return
      }
      if (request.method !== 'POST') { response.writeHead(405).end(); return }
      const message = JSON.parse(await read(request)) as {
        id?: number | string
        method: string
        params?: { protocolVersion?: string; name?: string }
      }
      if (message.id === undefined) { response.writeHead(202).end(); return }
      const reply = (result: object): void => { json(response, { jsonrpc: '2.0', id: message.id, result }) }
      switch (message.method) {
        case 'initialize': reply({ protocolVersion: message.params?.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'unipile-user-fixture', version: '1.0.0' } }); break
        case 'tools/list': reply({ tools: [{ name: 'list_accounts', description: 'List the fixture LinkedIn accounts.', inputSchema: { type: 'object', properties: {} } }] }); break
        case 'tools/call':
          if (message.params?.name !== 'list_accounts') { json(response, { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Unknown tool' } }); break }
          calls++
          reply({ content: [{ type: 'text', text: JSON.stringify({ items: [{ id: 'fixture-linkedin', type: 'LINKEDIN', name: 'Fixture LinkedIn' }] }) }] })
          break
        case 'ping': reply({}); break
        default: json(response, { jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'Unknown method' } })
      }
    } else response.writeHead(404).end()
  }
  const server = createServer((request, response) => {
    void handle(request, response).catch(() => { if (!response.headersSent) response.writeHead(500).end() })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('Unipile fixture did not bind TCP')
  origin = `http://127.0.0.1:${String(address.port)}`
  return { origin, authorizationQuery: () => query, calls: () => calls,
    close: () => new Promise<void>((resolve, reject) => {
      server.close((error) => { if (error === undefined) resolve(); else reject(error) })
      server.closeAllConnections()
    }),
  }
}
