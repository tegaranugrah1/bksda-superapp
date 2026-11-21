import React from 'react';
import { Text, TouchableOpacity } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import AssetCard from '../AssetCard';
import { AssetListItem } from '../../types';

jest.mock('@/hooks/useAppTheme', () => ({
  useAppTheme: () => ({
    colors: {
      card: '#ffffff',
      border: '#e2e8f0',
      muted: '#f1f5f9',
      foreground: '#09090b',
      mutedForeground: '#64748b',
    },
    spacing: { lg: 16, md: 12, sm: 8, xs: 4 },
    radius: { xl: 12, sm: 4 },
    typography: {
      fontFamilies: { sans: 'System' },
      fontWeights: { bold: '700', semibold: '600', medium: '500' },
      fontSizes: { xs: 12, sm: 14, md: 16 },
    },
  }),
}));

jest.mock('@/lib/api/client', () => ({
  apiClient: { defaults: { baseURL: 'https://dummy.example.test/api' } },
}));

/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('@/components/BmnPhotoImage', () => ({
  BmnPhotoImage: (props: any) => require('react').createElement('Photo', props),
}));
/* eslint-enable @typescript-eslint/no-require-imports */

function collectTexts(root: any): string[] {
  return root
    .findAllByType(Text)
    .flatMap((n: any) => (Array.isArray(n.props.children) ? n.props.children : [n.props.children]))
    .filter((c: any) => typeof c === 'string' || typeof c === 'number')
    .map(String);
}

describe('AssetCard', () => {
  const geoUrl = 'https://dummy.example.test/api/bmn/assets/1/photo/geotag/view?v=1';
  const frontUrl = 'https://dummy.example.test/api/bmn/assets/1/photo/depan/view?v=1';

  const baseAsset: AssetListItem = {
    id: 1,
    nama_barang: 'Laptop Asus ROG',
    kode_barang: 'BMN-001',
    nup: 5,
    merk_tipe: 'ROG Zephyrus G14',
    kondisi: 'Baik',
    nilai_perolehan: 25000000,
    lokasi_ruang: 'Seksi Wilayah I',
    is_verified: true,
    foto_geotag_url: geoUrl,
    foto_depan_url: frontUrl,
  };

  it('renders grid photo card by default with primary photo, price, metadata, and badges', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<AssetCard asset={baseAsset} onPress={jest.fn()} />);
    });

    const photo = tree.root.findByType('Photo' as any);
    expect(photo.props.source).toEqual({ uri: geoUrl });

    const texts = collectTexts(tree.root);
    expect(texts).toContain('Laptop Asus ROG');
    expect(texts).toContain('BMN-001 / NUP 5');
    expect(texts).toContain('ROG Zephyrus G14');
    expect(texts).toContain('Rp 25.000.000');
    expect(texts).toContain('Seksi Wilayah I');
    expect(texts).toContain('Baik');
    expect(texts).toContain('Terverifikasi');

    act(() => tree.unmount());
  });

  it('falls back to the next candidate photo on error and shows load failure when exhausted', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<AssetCard asset={baseAsset} onPress={jest.fn()} />);
    });

    const getPhoto = () => tree.root.findByType('Photo' as any);
    expect(getPhoto().props.source.uri).toBe(geoUrl);

    act(() => {
      getPhoto().props.onError();
    });
    expect(getPhoto().props.source.uri).toBe(frontUrl);

    act(() => {
      getPhoto().props.onError();
    });
    expect(tree.root.findAllByType('Photo' as any)).toHaveLength(0);
    expect(collectTexts(tree.root)).toContain('Foto tidak dapat dimuat');

    act(() => tree.unmount());
  });

  it('skips missing backend photo files via photo_availability and handles empty photo state', () => {
    const missingAsset: AssetListItem = {
      ...baseAsset,
      foto_geotag_url: null,
      foto_depan_url: frontUrl,
      photo_availability: { depan: false },
    };

    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<AssetCard asset={missingAsset} onPress={jest.fn()} />);
    });
    expect(tree.root.findAllByType('Photo' as any)).toHaveLength(0);
    expect(collectTexts(tree.root)).toContain('Berkas foto tidak ditemukan');

    const noPhotoAsset: AssetListItem = {
      ...baseAsset,
      foto_geotag_url: null,
      foto_depan_url: null,
    };
    act(() => {
      tree.update(<AssetCard asset={noPhotoAsset} onPress={jest.fn()} />);
    });
    expect(collectTexts(tree.root)).toContain('Belum ada foto');

    act(() => tree.unmount());
  });

  it('renders plate badge, active loan pill, and triggers onPress', () => {
    const handlePress = jest.fn();
    const vehicleAsset: AssetListItem = {
      ...baseAsset,
      no_polisi: 'B 1234 SQA',
      active_loan: {
        id: 99,
        borrower_name: 'Andi',
        status: 'dipinjam',
      },
    };

    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<AssetCard asset={vehicleAsset} onPress={handlePress} />);
    });

    const texts = collectTexts(tree.root);
    expect(texts).toContain('B 1234 SQA');
    expect(texts).toContain('Dipinjam');

    const touchable = tree.root.findByType(TouchableOpacity);
    act(() => {
      touchable.props.onPress();
    });
    expect(handlePress).toHaveBeenCalledTimes(1);

    act(() => tree.unmount());
  });

  it('renders horizontal list variant cleanly', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<AssetCard asset={baseAsset} variant="list" onPress={jest.fn()} />);
    });

    const photo = tree.root.findByType('Photo' as any);
    expect(photo.props.source.uri).toBe(geoUrl);
    expect(collectTexts(tree.root)).toContain('Laptop Asus ROG');

    act(() => tree.unmount());
  });
});
