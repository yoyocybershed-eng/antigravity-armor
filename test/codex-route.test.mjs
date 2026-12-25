import assert from 'node:assert/strict'
import { resolveUpstreamTarget } from '../src/layers/divert.mjs'

const DEFAULT_UPSTREAM = 'https://daily-cloudcode-pa.googleapis.com'

export function testCodexBackendRoutesToChatgpt() {
  const r1 = resolveUpstreamTarget('/v1/responses/models?client_version=0.122.0', DEFAULT_UPSTREAM)
  assert.deepEqual(r1, {
    host: 'chatgpt.com',
    path: '/backend-api/codex/models?client_version=0.122.0',
    tag: 'CODEX-ROUTE',
  })

  const r2 = resolveUpstreamTarget('/v1/responses//responses', DEFAULT_UPSTREAM)
  assert.deepEqual(r2, {
    host: 'chatgpt.com',
    path: '/backend-api/codex/responses',
    tag: 'CODEX-ROUTE',
  })
}

export function testOpenAiV1RoutesToApiOpenai() {
  const r = resolveUpstreamTarget('/v1/chat/completions', DEFAULT_UPSTREAM)
  assert.deepEqual(r, {
    host: 'api.openai.com',
    path: '/v1/chat/completions',
    tag: 'OPENAI-ROUTE',
  })
}

export function testAgyInternalRoutesToDefaultUpstream() {
  const r = resolveUpstreamTarget('//v1internal:loadCodeAssist', DEFAULT_UPSTREAM)
  assert.deepEqual(r, {
    host: 'daily-cloudcode-pa.googleapis.com',
    path: '//v1internal:loadCodeAssist',
    tag: null,
  })
}
