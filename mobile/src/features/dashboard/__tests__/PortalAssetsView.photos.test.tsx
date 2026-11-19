import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { Text } from 'react-native';
import { PortalAssetsView } from '../PortalAssetsView';

jest.mock('@/lib/api/client', () => ({ apiClient: { defaults: { baseURL: 'https://dummy.example.test/api' } } }));
jest.mock('@/components/BmnPhotoImage', () => ({ BmnPhotoImage: (props: any) => require('react').createElement('Photo', props) }));
jest.mock('@/components/ui/GlassCard', () => ({ GlassCard: (props: any) => require('react').createElement('Card', props, props.children) }));

const geo = 'https://dummy.example.test/api/bmn/assets/1/photo/geotag/view?v=1';
const front = 'https://dummy.example.test/api/bmn/assets/1/photo/depan/view?v=1';
const metrics = new Proxy({}, { get: () => 16 });
const props: any = {
  styles: {}, colors: new Proxy({}, { get: () => '#123456' }), r: { size: metrics, type: metrics, space: metrics, radius: metrics }, shadowXs: {},
  activeLoansList: [], bmnActiveTab: 'aset', bmnSearchQuery: '', bmnCategoryFilter: 'all', loanCheckNowTs: Date.now(), isLoanOverdue: () => false,
};
function Consumer({ asset, mode }: { asset: any; mode: 'grid' | 'list' }) {
  const [failed, setFailed] = React.useState({});
  return <PortalAssetsView {...props} bmnViewMode={mode} myAssetsList={[asset]} failedBmnThumbs={failed} setFailedBmnThumbs={setFailed} />;
}

it.each(['grid', 'list'] as const)('tries the next photo and retries changed URLs in %s', mode => {
  const asset = { id: 1, nama_barang: 'Dummy asset', foto_geotag_url: geo, foto_depan_url: front };
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<Consumer asset={asset} mode={mode} />); });
  const photo = () => tree.root.findByType('Photo' as any);
  expect(photo().props.source.uri).toBe(geo);
  act(() => photo().props.onError());
  expect(photo().props.source.uri).toBe(front);
  act(() => photo().props.onError());
  expect(tree.root.findAllByType('Photo' as any)).toHaveLength(0);
  if (mode === 'grid') expect(tree.root.findAllByType(Text).some(node => node.props.children === 'Foto tidak dapat dimuat')).toBe(true);
  act(() => tree.update(<Consumer asset={{ ...asset, foto_depan_url: front.replace('v=1', 'v=2') }} mode={mode} />));
  expect(photo().props.source.uri).toBe(front.replace('v=1', 'v=2'));
  act(() => tree.unmount());
});

it('distinguishes an asset without photo references from a load failure', () => {
  let tree!: renderer.ReactTestRenderer;
  act(() => { tree = renderer.create(<Consumer asset={{ id: 1, nama_barang: 'Dummy empty asset' }} mode="grid" />); });
  expect(tree.root.findAllByType(Text).some(node => node.props.children === 'Belum ada foto')).toBe(true);
  expect(tree.root.findAllByType('Photo' as any)).toHaveLength(0);
  act(() => tree.unmount());
});
