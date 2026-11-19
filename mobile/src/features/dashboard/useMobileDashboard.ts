import { useState, useEffect, useCallback, useRef } from 'react';
import { apiClient } from '@/lib/api/client';
import { useReverbRefresh } from '@/hooks/useReverbRefresh';
import { ApiError, ApiSuccess } from '@/types/api';
import { DashboardData } from './types';

export function useMobileDashboard() {
  const requestId = useRef(0);
  const mounted = useRef(true);
  const [data, setData] = useState<DashboardData | undefined>(undefined);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<ApiError | undefined>(undefined);

  const fetchDashboard = useCallback(async (isRefetch = false) => {
    if (!mounted.current) return;
    const request = ++requestId.current;
    if (isRefetch) {
      setIsLoading(true);
    }
    setError(undefined);
    try {
      const response = await apiClient.get<ApiSuccess<DashboardData>>('/mobile/dashboard');
      if (!mounted.current || request !== requestId.current) return;
      setData(response.data.data);
    } catch (err: any) {
      if (mounted.current && request === requestId.current) setError(err as ApiError);
    } finally {
      if (mounted.current && request === requestId.current) setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    mounted.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    fetchDashboard();
    return () => { mounted.current = false; };
  }, [fetchDashboard]);

  useReverbRefresh(['user'], () => {
    void fetchDashboard();
  });

  return {
    data,
    isLoading,
    error,
    refetch: () => fetchDashboard(true),
  };
}
