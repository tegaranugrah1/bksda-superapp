import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { apiClient } from '@/lib/api/client';
import { usePortalAssignmentPreview } from '../usePortalAssignmentPreview';

jest.mock('@/lib/api/client', () => ({ apiClient: { get: jest.fn() } }));
let model!: ReturnType<typeof usePortalAssignmentPreview>;
let tree: renderer.ReactTestRenderer;
function Consumer() { model = usePortalAssignmentPreview(); return null; }
beforeEach(() => { jest.clearAllMocks(); act(() => { tree = renderer.create(<Consumer />); }); });
afterEach(() => { act(() => tree.unmount()); });

it('keeps a closed preview closed when its pending detail succeeds', async () => {
  let finish!: (value: unknown) => void;
  (apiClient.get as jest.Mock).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  let pending!: Promise<void>;
  act(() => { pending = model.handleOpenStPreview({ id: 'dummy-A' }); });
  expect(model.selectedPreviewSt?.id).toBe('dummy-A');
  act(() => model.closeStPreview());
  await act(async () => { finish({ data: { data: { id: 'dummy-A', nomor: 'Dummy detail' } } }); await pending; });
  expect(model.selectedPreviewSt).toBeNull();
});

it.each(['success', 'failure'])('keeps the latest selection when an older detail ends with %s', async outcome => {
  let finish!: (value: unknown) => void;
  let fail!: (error: Error) => void;
  (apiClient.get as jest.Mock).mockReturnValueOnce(new Promise((resolve, reject) => { finish = resolve; fail = reject; }))
    .mockResolvedValueOnce({ data: { data: { id: 'dummy-B', nomor: 'Latest detail' } } });
  let first!: Promise<void>;
  act(() => { first = model.handleOpenStPreview({ id: 'dummy-A' }); });
  await act(async () => { await model.handleOpenStPreview({ id: 'dummy-B' }); });
  await act(async () => {
    if (outcome === 'success') finish({ data: { data: { id: 'dummy-A' } } });
    else fail(new Error('Dummy late failure'));
    await first;
  });
  expect(model.selectedPreviewSt).toEqual({ id: 'dummy-B', nomor: 'Latest detail' });
});

it('ignores completion from an unmounted portal and stops its retained open callback', async () => {
  let finish!: (value: unknown) => void;
  (apiClient.get as jest.Mock).mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
  let pending!: Promise<void>;
  const previous = model;
  act(() => { pending = previous.handleOpenStPreview({ id: 'dummy-A' }); });
  act(() => tree.unmount());
  act(() => { tree = renderer.create(<Consumer />); });
  await act(async () => { finish({ data: { data: { id: 'dummy-A' } } }); await pending; await previous.handleOpenStPreview({ id: 'dummy-old' }); });
  expect(model.selectedPreviewSt).toBeNull();
  expect(apiClient.get).toHaveBeenCalledTimes(1);
});
