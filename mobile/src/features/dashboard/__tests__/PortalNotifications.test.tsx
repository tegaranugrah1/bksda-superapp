import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { apiClient } from '@/lib/api/client';
import { usePortalNotifications } from '../PortalNotifications';
jest.mock('@/lib/api/client', () => ({ apiClient: { get: jest.fn(), post: jest.fn() } }));
jest.mock('@/hooks/useReverbRefresh', () => ({ useReverbRefresh: jest.fn() }));
let model!: ReturnType<typeof usePortalNotifications>;
function Consumer() { model = usePortalNotifications(); return null; }
afterEach(() => jest.clearAllMocks());
it('loads the unread count and marks a notification once while a request is pending', async () => {
  const notification = { id: 8, title: 'Dummy notification', type: 'cuti', read_at: null };
  (apiClient.get as jest.Mock).mockResolvedValue({ data: { data: [notification], meta: { unread_count: 4 } } });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<Consumer />); });
  expect(model.unread).toBe(4);
  let finish!: (value: unknown) => void;
  (apiClient.post as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  await act(async () => {
    const pending = model.markRead(notification);
    expect(await model.markRead(notification)).toBe(false);
    (apiClient.get as jest.Mock).mockResolvedValue({ data: { data: [{ ...notification, read_at: '2026-11-19' }], meta: { unread_count: 3 } } });
    finish({ data: { unread_count: 3 } });
    expect(await pending).toBe(true);
  });
  expect(apiClient.post).toHaveBeenCalledTimes(1);
  expect(model.unread).toBe(3); expect(model.items[0].read_at).toBeTruthy();
  act(() => tree.unmount());
});

it.each(['success', 'failure'])('ignores an older notification refresh %s', async outcome => {
  let finish!: (value: unknown) => void;
  let fail!: (error: Error) => void;
  (apiClient.get as jest.Mock).mockReturnValueOnce(new Promise((resolve, reject) => { finish = resolve; fail = reject; }))
    .mockResolvedValueOnce({ data: { data: [{ id: 2, title: 'Dummy latest' }], meta: { unread_count: 2 } } });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<Consumer />); });
  await act(async () => { await model.refresh(); });
  await act(async () => {
    if (outcome === 'success') finish({ data: { data: [{ id: 1 }], meta: { unread_count: 9 } } });
    else fail(new Error('Dummy stale failure'));
  });
  expect(model.items[0].id).toBe(2);
  expect(model.unread).toBe(2);
  expect(model.loading).toBe(false);
  expect(model.error).toBe('');
  act(() => tree.unmount());
});

it('does not continue a notification action after its portal has unmounted', async () => {
  const notification = { id: 8, title: 'Dummy old notice', type: 'cuti' };
  (apiClient.get as jest.Mock).mockResolvedValue({ data: { data: [notification] } });
  let finish!: (value: unknown) => void;
  (apiClient.post as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<Consumer />); });
  const previous = model;
  const pending = previous.markRead(notification);
  act(() => tree.unmount());
  finish({ data: { unread_count: 0 } });
  expect(await pending).toBe(false);
  (apiClient.get as jest.Mock).mockClear();
  await previous.refresh();
  expect(await previous.markRead(notification)).toBe(false);
  expect(apiClient.get).not.toHaveBeenCalled();
  expect(apiClient.post).toHaveBeenCalledTimes(1);
});

it('does not let a snapshot before markRead undo the completed read', async () => {
  const item = { id: 1, title: 'Dummy notice', type: 'cuti', read_at: null };
  let oldRefresh!: (value: unknown) => void;
  (apiClient.get as jest.Mock).mockResolvedValueOnce({ data: { data: [item], meta: { unread_count: 1 } } })
    .mockReturnValueOnce(new Promise(resolve => { oldRefresh = resolve; }))
    .mockResolvedValueOnce({ data: { data: [{ ...item, read_at: '2026-11-19' }], meta: { unread_count: 0 } } });
  (apiClient.post as jest.Mock).mockResolvedValue({ data: { unread_count: 0 } });
  let tree!: renderer.ReactTestRenderer;
  await act(async () => { tree = renderer.create(<Consumer />); });
  let pending!: Promise<void>;
  await act(async () => { pending = model.refresh(); });
  await act(async () => { expect(await model.markRead(item)).toBe(true); });
  await act(async () => { oldRefresh({ data: { data: [item], meta: { unread_count: 1 } } }); await pending; });
  expect(model.unread).toBe(0);
  expect(model.items[0].read_at).toBeTruthy();
  act(() => tree.unmount());
});
