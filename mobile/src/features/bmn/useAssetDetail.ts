import { useState, useEffect, useCallback, useRef } from 'react';
import { apiClient } from '@/lib/api/client';
import { ApiError, ApiSuccess } from '@/types/api';
import { normalizeError } from '@/lib/api/errors';
import { AssetDetail } from './types';

export function useAssetDetail(id?: string | number) {
  const [data, setData] = useState<AssetDetail | undefined>(undefined);
  const [isLoading, setIsLoading] = useState<boolean>(!!id);
  const [error, setError] = useState<ApiError | undefined>(undefined);
  const fetchSeqRef = useRef(0);

  const loadData = useCallback(async () => {
    const seq = ++fetchSeqRef.current;
    if (!id) {
      setIsLoading(false);
      return;
    }
    setIsLoading(true);
    setError(undefined);
    try {
      const response = await apiClient.get<ApiSuccess<AssetDetail>>(
        `/bmn/assets/${encodeURIComponent(String(id))}`
      );
      if (seq !== fetchSeqRef.current) return;
      setData(response.data.data);
    } catch (err: any) {
      if (seq !== fetchSeqRef.current) return;
      setError(normalizeError(err));
    } finally {
      if (seq === fetchSeqRef.current) {
        setIsLoading(false);
      }
    }
  }, [id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    loadData();
  }, [loadData]);

  return {
    data,
    isLoading,
    error,
    refetch: loadData,
  };
}
