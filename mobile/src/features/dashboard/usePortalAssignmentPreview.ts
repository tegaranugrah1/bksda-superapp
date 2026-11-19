import { useCallback, useEffect, useRef, useState } from 'react';
import { apiClient } from '@/lib/api/client';
import type { PratinjauSuratTugasItem } from '@/components/PratinjauSuratTugasModal';

export function usePortalAssignmentPreview() {
  const [selectedPreviewSt, setSelectedPreviewSt] = useState<PratinjauSuratTugasItem | null>(null);
  const requestId = useRef(0);
  const mounted = useRef(true);
  const closeStPreview = useCallback(() => {
    requestId.current++;
    if (mounted.current) setSelectedPreviewSt(null);
  }, []);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; closeStPreview(); };
  }, [closeStPreview]);

  const handleOpenStPreview = useCallback(async (item: PratinjauSuratTugasItem) => {
    if (!mounted.current) return;
    const request = ++requestId.current;
    setSelectedPreviewSt(item);
    if (!item?.id) return;
    try {
      const response = await apiClient.get<any>(`/surat-tugas/my/${encodeURIComponent(String(item.id))}`);
      const detail = response.data?.data || response.data;
      if (mounted.current && request === requestId.current && detail) setSelectedPreviewSt(detail);
    } catch { /* Keep the selected summary when its detail cannot be loaded. */ }
  }, []);

  return { selectedPreviewSt, handleOpenStPreview, closeStPreview };
}
