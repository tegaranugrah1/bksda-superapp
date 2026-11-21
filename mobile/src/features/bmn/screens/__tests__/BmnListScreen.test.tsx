import React from 'react';
import { ActivityIndicator, Dimensions, FlatList } from 'react-native';
import renderer, { act } from 'react-test-renderer';
import BmnListScreen from '../BmnListScreen';
import { useAssets } from '../../useAssets';
import { useForegroundRefresh } from '@/hooks/useForegroundRefresh';
import { getResponsivePortalMetrics } from '@/theme/ThemeContext';

jest.mock('@/lib/api/client', () => ({
  apiClient: { defaults: { baseURL: 'https://dummy.example.test/api' } },
}));

/* eslint-disable @typescript-eslint/no-require-imports */
jest.mock('@/components/BmnPhotoImage', () => ({
  BmnPhotoImage: (props: any) => require('react').createElement('Photo', props),
}));
/* eslint-enable @typescript-eslint/no-require-imports */

// Mock navigation
jest.mock('@react-navigation/native', () => ({
  useNavigation: () => ({
    navigate: jest.fn(),
  }),
}));

// Mock theme hook
jest.mock('@/hooks/useAppTheme', () => ({
  useAppTheme: () => ({
    colors: {
      background: '#ffffff',
      primary: '#16a34a',
      foreground: '#09090b',
      muted: '#f1f5f9',
      border: '#e2e8f0',
      card: '#ffffff',
      mutedForeground: '#64748b',
    },
    spacing: {
      xs: 4,
      sm: 8,
      md: 12,
      lg: 16,
      xl: 20,
    },
    radius: {
      sm: 4,
      md: 6,
      lg: 8,
      xl: 12,
      full: 9999,
    },
    typography: {
      fontFamilies: {
        sans: 'System',
      },
      fontWeights: {
        bold: '700',
        semibold: '600',
        medium: '500',
      },
      fontSizes: {
        xs: 12,
        sm: 14,
        md: 16,
        lg: 18,
        xl: 20,
      },
    },
  }),
}));

jest.mock('@/hooks/useForegroundRefresh', () => ({
  useForegroundRefresh: jest.fn(),
}));

// Mock useAssets hook
jest.mock('../../useAssets', () => ({
  useAssets: jest.fn(),
}));

describe('BmnListScreen', () => {
  const mockRefetch = jest.fn();
  const mockFetchNextPage = jest.fn();

  const mockAssets = [
    {
      id: 1,
      nama_barang: 'Laptop Asus',
      kode_barang: 'BMN-001',
      nup: 1,
      kondisi: 'Baik',
      lokasi: 'Seksi Wilayah I',
      is_verified: true,
      foto_geotag_url: 'https://dummy.example.test/api/bmn/assets/1/photo/geotag/view?v=1',
    },
    {
      id: 2,
      nama_barang: 'Mobil Toyota',
      kode_barang: 'BMN-002',
      nup: 2,
      no_polisi: 'B 1234 SQA',
      kondisi: 'Baik',
      lokasi: 'Seksi Wilayah II',
      is_verified: false,
    },
  ];

  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
  });

  afterEach(() => {
    jest.runOnlyPendingTimers();
    jest.useRealTimers();
  });

  it('renders list header and search bar correctly', () => {
    (useAssets as jest.Mock).mockReturnValue({
      items: [],
      isLoading: false,
      isRefreshing: false,
      isFetchingNextPage: false,
      error: undefined,
      refetch: mockRefetch,
      fetchNextPage: mockFetchNextPage,
      hasNextPage: false,
    });

    let tree: any;
    act(() => {
      tree = renderer.create(<BmnListScreen />);
    });

    const root = tree.root;

    // Check title and subtitle
    const textNodes = root.findAllByType('Text');
    const texts = textNodes.map((n: any) => n.props.children);

    expect(texts).toContain('Data Aset');
    expect(texts).toContain('Katalog seluruh Barang Milik Negara.');

    act(() => {
      tree.unmount();
    });
  });

  it('renders asset card items correctly', () => {
    (useAssets as jest.Mock).mockReturnValue({
      items: mockAssets,
      isLoading: false,
      isRefreshing: false,
      isFetchingNextPage: false,
      error: undefined,
      refetch: mockRefetch,
      fetchNextPage: mockFetchNextPage,
      hasNextPage: false,
    });

    let tree: any;
    act(() => {
      tree = renderer.create(<BmnListScreen />);
    });

    const root = tree.root;

    // Verify both items rendered
    const textNodes = root.findAllByType('Text');
    const texts = textNodes.flat().map((n: any) => n.props.children);

    expect(texts).toContain('Laptop Asus');
    expect(texts).toContain('Mobil Toyota');
    expect(useForegroundRefresh).toHaveBeenCalledWith(mockRefetch, { enabled: true, staleMs: 60000 });

    act(() => {
      tree.unmount();
    });
  });

  it('renders ActivityIndicator footer when fetching next page', () => {
    (useAssets as jest.Mock).mockReturnValue({
      items: mockAssets,
      isLoading: false,
      isRefreshing: false,
      isFetchingNextPage: true,
      error: undefined,
      refetch: mockRefetch,
      fetchNextPage: mockFetchNextPage,
      hasNextPage: true,
    });

    let tree: any;
    act(() => {
      tree = renderer.create(<BmnListScreen />);
    });

    const root = tree.root;
    const spinner = root.findByType(ActivityIndicator);
    expect(spinner).toBeTruthy();

    act(() => {
      tree.unmount();
    });
  });

  it('debounces search inputs before calling useAssets', () => {
    (useAssets as jest.Mock).mockReturnValue({
      items: [],
      isLoading: false,
      isRefreshing: false,
      isFetchingNextPage: false,
      error: undefined,
      refetch: mockRefetch,
      fetchNextPage: mockFetchNextPage,
      hasNextPage: false,
    });

    let tree: any;
    act(() => {
      tree = renderer.create(<BmnListScreen />);
    });

    const root = tree.root;
    
    // Clear calls before typing
    (useAssets as jest.Mock).mockClear();

    // Type a keyword
    const searchInput = root.findByProps({ placeholder: 'Cari nama, kode, atau merk aset...' });
    act(() => {
      searchInput.props.onChangeText('laptop');
    });

    // Check that useAssets hasn't been called with 'laptop' yet (should still be called with '')
    const callsBefore = (useAssets as jest.Mock).mock.calls;
    const lastCallBefore = callsBefore[callsBefore.length - 1];
    expect(lastCallBefore[0].search).toBe('');

    // Fast-forward time by 400ms
    act(() => {
      jest.advanceTimersByTime(400);
    });

    // Check that useAssets is now called with 'laptop'
    const callsAfter = (useAssets as jest.Mock).mock.calls;
    const lastCallAfter = callsAfter[callsAfter.length - 1];
    expect(lastCallAfter[0].search).toBe('laptop');

    act(() => {
      tree.unmount();
    });
  });

  it('renders LoadingSkeleton when loading and items are empty', () => {
    (useAssets as jest.Mock).mockReturnValue({
      items: [],
      isLoading: true,
      isRefreshing: false,
      isFetchingNextPage: false,
      error: undefined,
      refetch: mockRefetch,
      fetchNextPage: mockFetchNextPage,
      hasNextPage: false,
    });

    let tree: any;
    act(() => {
      tree = renderer.create(<BmnListScreen />);
    });

    const root = tree.root;
    const skeleton = root.findByProps({ variant: 'card' });
    expect(skeleton).toBeTruthy();

    act(() => {
      tree.unmount();
    });
  });

  it('renders ErrorState when error occurs and items are empty', () => {
    const mockApiError = { message: 'Gagal memuat BMN dari server' };
    (useAssets as jest.Mock).mockReturnValue({
      items: [],
      isLoading: false,
      isRefreshing: false,
      isFetchingNextPage: false,
      error: mockApiError,
      refetch: mockRefetch,
      fetchNextPage: mockFetchNextPage,
      hasNextPage: false,
    });

    let tree: any;
    act(() => {
      tree = renderer.create(<BmnListScreen />);
    });

    const root = tree.root;
    const errorState = root.findByProps({ message: 'Gagal memuat BMN dari server' });
    expect(errorState).toBeTruthy();

    act(() => {
      errorState.props.onRetry();
    });
    expect(mockRefetch).toHaveBeenCalledTimes(1);

    act(() => {
      tree.unmount();
    });
  });

  it('renders EmptyState when list is empty', () => {
    (useAssets as jest.Mock).mockReturnValue({
      items: [],
      isLoading: false,
      isRefreshing: false,
      isFetchingNextPage: false,
      error: undefined,
      refetch: mockRefetch,
      fetchNextPage: mockFetchNextPage,
      hasNextPage: false,
    });

    let tree: any;
    act(() => {
      tree = renderer.create(<BmnListScreen />);
    });

    const root = tree.root;
    const emptyState = root.findByProps({ title: 'Tidak Ada Aset' });
    expect(emptyState).toBeTruthy();

    act(() => {
      tree.unmount();
    });
  });

  it('passes selected kondisi filter from card-tab strip to useAssets', () => {
    (useAssets as jest.Mock).mockReturnValue({
      items: mockAssets,
      isLoading: false,
      isRefreshing: false,
      isFetchingNextPage: false,
      error: undefined,
      refetch: mockRefetch,
      fetchNextPage: mockFetchNextPage,
      hasNextPage: false,
    });

    let tree: any;
    act(() => {
      tree = renderer.create(<BmnListScreen />);
    });

    const root = tree.root;
    const baikTab = root.findByProps({ testID: 'bmn-asset-filter-baik' });
    act(() => {
      baikTab.props.onPress();
    });

    let latestArgs = (useAssets as jest.Mock).mock.calls[
      (useAssets as jest.Mock).mock.calls.length - 1
    ][0];
    expect(latestArgs.kondisi).toBe('Baik');

    const rusakRinganTab = root.findByProps({ testID: 'bmn-asset-filter-rusak-ringan' });
    act(() => {
      rusakRinganTab.props.onPress();
    });

    latestArgs = (useAssets as jest.Mock).mock.calls[
      (useAssets as jest.Mock).mock.calls.length - 1
    ][0];
    expect(latestArgs.kondisi).toBe('Rusak Ringan');

    act(() => {
      tree.unmount();
    });
  });

  it('defaults to responsive multi-column photo grid and toggles cleanly between grid and list views', () => {
    const window = Dimensions.get('window');
    const expectedGridCols = getResponsivePortalMetrics(window.width, window.height).grid.bmnCols;
    expect(expectedGridCols).toBeGreaterThanOrEqual(2);

    (useAssets as jest.Mock).mockReturnValue({
      items: mockAssets,
      isLoading: false,
      isRefreshing: false,
      isFetchingNextPage: false,
      error: undefined,
      refetch: mockRefetch,
      fetchNextPage: mockFetchNextPage,
      hasNextPage: false,
    });

    let tree: any;
    act(() => {
      tree = renderer.create(<BmnListScreen />);
    });

    const root = tree.root;
    const flatList = root.findByType(FlatList);
    expect(flatList.props.numColumns).toBe(expectedGridCols);
    expect(root.findAllByProps({ testID: 'bmn-view-grid' })[0].props.accessibilityState.selected).toBe(true);
    expect(root.findAllByProps({ testID: 'bmn-view-list' })[0].props.accessibilityState.selected).toBe(false);

    const photos = root.findAllByType('Photo' as any);
    expect(photos).toHaveLength(1);
    expect(photos[0].props.source.uri).toBe(
      'https://dummy.example.test/api/bmn/assets/1/photo/geotag/view?v=1'
    );

    const listBtn = root.findAllByProps({ testID: 'bmn-view-list' })[0];
    act(() => {
      listBtn.props.onPress();
    });

    expect(root.findByType(FlatList).props.numColumns).toBe(1);
    expect(root.findAllByProps({ testID: 'bmn-view-list' })[0].props.accessibilityState.selected).toBe(true);

    const gridBtn = root.findAllByProps({ testID: 'bmn-view-grid' })[0];
    act(() => {
      gridBtn.props.onPress();
    });

    expect(root.findByType(FlatList).props.numColumns).toBe(expectedGridCols);
    expect(root.findAllByProps({ testID: 'bmn-view-grid' })[0].props.accessibilityState.selected).toBe(true);

    act(() => {
      tree.unmount();
    });
  });
});
