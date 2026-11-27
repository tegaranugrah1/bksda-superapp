import test from 'node:test';
import assert from 'node:assert/strict';
import module from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const srcRoot = path.resolve(import.meta.dirname, '..', 'src');

// Mock package imports yang tidak terpasang lokal (node_modules kosong) saat menguji TypeScript asli via Node 24.
module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === 'axios' || specifier === 'ioredis') {
      return { shortCircuit: true, url: `mock:${specifier}` };
    }
    if (specifier.startsWith('.')) {
      const parentPath = context.parentURL?.startsWith('file:')
        ? path.dirname(new URL(context.parentURL).pathname.replace(/^\/([A-Za-z]:)/, '$1'))
        : srcRoot;
      const candidateTs = path.resolve(parentPath, `${specifier}.ts`);
      if (!specifier.endsWith('.ts') && !specifier.endsWith('.js')) {
        return { shortCircuit: true, url: pathToFileURL(candidateTs).href };
      }
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url === 'mock:axios') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `export default { create: () => ({ post: async () => { throw new Error('unmocked'); }, get: async () => { throw new Error('unmocked'); } }) };`,
      };
    }
    if (url === 'mock:ioredis') {
      return {
        shortCircuit: true,
        format: 'module',
        source: `export default class RedisMock {}`,
      };
    }
    if (url.endsWith('/gateway/evolution.ts')) {
      return {
        shortCircuit: true,
        format: 'module',
        source: `export class EvolutionGateway { async sendMessage() {} }`,
      };
    }
    if (url.endsWith('/nlu/gemini.ts')) {
      return {
        shortCircuit: true,
        format: 'module',
        source: `export class GeminiNluService { async parseUserMessage() { return { intent: 'UNKNOWN', data: {} }; } }`,
      };
    }
    return nextLoad(url, context);
  },
});

const { SuperAppClient, SuperAppMaintenanceError } = await import(pathToFileURL(path.join(srcRoot, 'superapp', 'client.ts')).href);
const { ConversationStateMachine } = await import(pathToFileURL(path.join(srcRoot, 'conversation', 'stateMachine.ts')).href);

function createFakeRedis(initial = {}) {
  const kv = new Map(Object.entries(initial));
  const lists = new Map();
  return {
    kv,
    async rpush(k, v) {
      const arr = lists.get(k) || [];
      arr.push(v);
      lists.set(k, arr);
      return arr.length;
    },
    async expire() { return 1; },
    async lrange(k) { return [...(lists.get(k) || [])]; },
    async del(k) {
      lists.delete(k);
      return kv.delete(k) ? 1 : 0;
    },
    async get(k) { return kv.has(k) ? kv.get(k) : null; },
    async set(k, v, ...args) {
      if (args.includes('NX') && kv.has(k)) return null;
      kv.set(k, v);
      return 'OK';
    },
    async eval(_script, _numKeys, key, expected) {
      if (kv.get(key) === expected) {
        kv.delete(key);
        return 1;
      }
      return 0;
    },
  };
}

test('SuperAppClient melempar SuperAppMaintenanceError pada HTTP 503 dengan zero retry mutasi', async () => {
  let postCalls = 0;
  const fakeAxios = {
    async post() {
      postCalls += 1;
      const err = new Error('Service Unavailable');
      err.response = { status: 503, data: { code: 'DR_RECOVERY_LOCKED', message: 'Layanan sedang dalam pemulihan DR.' } };
      throw err;
    },
    async get() {
      const err = new Error('Service Unavailable');
      err.response = { status: 503, data: { code: 'DR_RECOVERY_LOCKED' } };
      throw err;
    },
  };

  const client = new SuperAppClient(fakeAxios);
  await assert.rejects(
    () => client.submitLeaveRequest({
      nip: '199001012020011001',
      tanggal_mulai: '2026-11-28',
      tanggal_selesai: '2026-11-29',
      alasan_cuti: 'Urusan keluarga',
      idempotency_key: 'wa_cuti_test_1',
    }),
    (err) => err instanceof SuperAppMaintenanceError && err.statusCode === 503 && err.reasonCode === 'DR_RECOVERY_LOCKED'
  );
  assert.equal(postCalls, 1, 'Mutasi HTTP 503 wajib zero retry (tepat 1 panggilan HTTP).');
});

test('ConversationStateMachine mempertahankan sesi & idempotency_key saat verifyPhone atau mutasi 503', async () => {
  const phone = '6281234567890';
  const sessionKey = `session:user:${phone}`;
  const pendingLeave = {
    state: 'AWAITING_LEAVE_CONFIRMATION',
    employee: { id: 10, nip: '199001012020011001', nama_lengkap: 'Pegawai Uji' },
    pendingData: {
      nip: '199001012020011001',
      tanggal_mulai: '2026-12-01',
      tanggal_selesai: '2026-12-02',
      alasan_cuti: 'Cuti Uji',
      idempotency_key: 'wa_6281234567890_2026-12-01_2026-12-02',
    },
    updatedAt: Date.now(),
  };

  // Kasus 1: verifyPhone mengembalikan 503 -> sesi tertunda TIDAK boleh dihapus
  const redis1 = createFakeRedis({ [sessionKey]: JSON.stringify(pendingLeave) });
  const sent1 = [];
  const fakeAxios503 = {
    async post() {
      const e = new Error('503');
      e.response = { status: 503, data: { code: 'DR_RECOVERY_LOCKED' } };
      throw e;
    },
    async get() { return { data: {} }; },
  };
  const sm1 = new ConversationStateMachine({
    redis: redis1,
    superapp: new SuperAppClient(fakeAxios503),
    gateway: { async sendMessage(_to, text) { sent1.push(text); } },
    nlu: { async parseUserMessage() { return { intent: 'KONFIRMASI_YA', data: {} }; } },
    debounceMs: 0,
  });

  await sm1.handleIncomingMessage(`${phone}@s.whatsapp.net`, 'YA');
  assert.equal(redis1.kv.has(sessionKey), true, 'SessionKey wajib dipertahankan saat verifyPhone 503.');
  assert.equal(JSON.parse(redis1.kv.get(sessionKey)).pendingData.idempotency_key, pendingLeave.pendingData.idempotency_key);
  assert.match(sent1[0], /pemeliharaan keamanan sementara/i);

  // Kasus 2: verifyPhone OK lalu submitLeaveRequest & createDraftSuratTugas mengembalikan 503 -> rawSession + idempotency_key dipulihkan pasca compareDelete
  let leaveAttempts = 0;
  const redis2 = createFakeRedis({ [sessionKey]: JSON.stringify(pendingLeave) });
  const sent2 = [];
  const sm2 = new ConversationStateMachine({
    redis: redis2,
    superapp: new SuperAppClient({
      async post(url) {
        if (url === '/auth/verify-phone') {
          return { data: { data: pendingLeave.employee } };
        }
        leaveAttempts += 1;
        const e = new Error('503');
        e.response = { status: 503, data: { code: 'DR_RECOVERY_LOCKED' } };
        throw e;
      },
      async get() { return { data: {} }; },
    }),
    gateway: { async sendMessage(_to, text) { sent2.push(text); } },
    nlu: { async parseUserMessage() { return { intent: 'KONFIRMASI_YA', data: {} }; } },
    debounceMs: 0,
  });

  await sm2.handleIncomingMessage(`${phone}@s.whatsapp.net`, 'YA');
  assert.equal(leaveAttempts, 1, 'submitLeaveRequest wajib zero retry saat 503.');
  assert.equal(redis2.kv.has(sessionKey), true, 'Session Cuti wajib dipulihkan setelah compareDelete saat 503.');
  const restoredLeave = JSON.parse(redis2.kv.get(sessionKey));
  assert.equal(restoredLeave.state, 'AWAITING_LEAVE_CONFIRMATION');
  assert.equal(restoredLeave.pendingData.idempotency_key, 'wa_6281234567890_2026-12-01_2026-12-02');
  assert.match(sent2[0], /pemeliharaan keamanan sementara/i);

  // Kasus 3: AWAITING_ST_CONFIRMATION 503 -> ST session & idempotency_key tetap pulih
  const pendingSt = {
    state: 'AWAITING_ST_CONFIRMATION',
    employee: pendingLeave.employee,
    pendingData: {
      maksud_tujuan: 'Patroli',
      tempat_tujuan: 'Berau',
      tanggal_mulai: '2026-12-05',
      tanggal_selesai: '2026-12-06',
      idempotency_key: 'wa_st_6281234567890_2026-12-05_2026-12-06',
    },
    updatedAt: Date.now(),
  };
  let stAttempts = 0;
  const redis3 = createFakeRedis({ [sessionKey]: JSON.stringify(pendingSt) });
  const sent3 = [];
  const sm3 = new ConversationStateMachine({
    redis: redis3,
    superapp: new SuperAppClient({
      async post(url) {
        if (url === '/auth/verify-phone') {
          return { data: { data: pendingSt.employee } };
        }
        stAttempts += 1;
        const e = new Error('503');
        e.response = { status: 503, data: { code: 'DR_RECOVERY_LOCKED' } };
        throw e;
      },
      async get() { return { data: {} }; },
    }),
    gateway: { async sendMessage(_to, text) { sent3.push(text); } },
    nlu: { async parseUserMessage() { return { intent: 'KONFIRMASI_YA', data: {} }; } },
    debounceMs: 0,
  });

  await sm3.handleIncomingMessage(`${phone}@s.whatsapp.net`, 'YA');
  assert.equal(stAttempts, 1, 'createDraftSuratTugas wajib zero retry saat 503.');
  assert.equal(redis3.kv.has(sessionKey), true, 'Session ST wajib dipulihkan saat 503.');
  assert.equal(JSON.parse(redis3.kv.get(sessionKey)).pendingData.idempotency_key, 'wa_st_6281234567890_2026-12-05_2026-12-06');
  assert.match(sent3[0], /pemeliharaan keamanan sementara/i);
});
