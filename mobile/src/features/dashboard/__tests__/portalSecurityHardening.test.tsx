import React from 'react';
import renderer, { act } from 'react-test-renderer';
import { resolveMobilePhotoUrl } from '../portalAssetHelpers';
import { FormulirCutiPrintModal } from '@/components/FormulirCutiPrintModal';
import { PratinjauSuratTugasModal } from '@/components/PratinjauSuratTugasModal';

jest.mock('@/lib/api/client', () => ({
  apiClient: { defaults: { baseURL: 'https://dummy.example.test/api' } },
}));
jest.mock('@/components/DocumentHtmlView', () => ({
  DocumentHtmlView: (props: any) => require('react').createElement('DocHtml', props),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('expo-print', () => ({ printToFileAsync: jest.fn() }));
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock('expo-file-system/legacy', () => ({ deleteAsync: jest.fn() }));
jest.mock('@/lib/files/download', () => ({ downloadAssignmentFile: jest.fn() }));
jest.mock('@/lib/files/share', () => ({ openFile: jest.fn() }));
jest.mock('@/assets/headerNewBase64', () => ({ HEADER_NEW_BASE64: 'data:image/png;base64,AAAA' }));

describe('portal security hardening', () => {
  it('restricts Google Drive rewriting to Drive hosts and rejects unsafe photo URLs', () => {
    expect(resolveMobilePhotoUrl('https://drive.google.com/file/d/abc_123/view')).toBe(
      'https://lh3.googleusercontent.com/d/abc_123'
    );
    expect(resolveMobilePhotoUrl('https://docs.google.com/uc?id=xyz-987')).toBe(
      'https://lh3.googleusercontent.com/d/xyz-987'
    );
    expect(resolveMobilePhotoUrl('/api/bmn/assets/1/photo/geotag/view?id=99')).toBe(
      'https://dummy.example.test/api/bmn/assets/1/photo/geotag/view?id=99'
    );
    expect(resolveMobilePhotoUrl('/storage/d/abc/photo.jpg')).toBe(
      'https://dummy.example.test/storage/d/abc/photo.jpg'
    );
    expect(resolveMobilePhotoUrl('https://other.example.test/d/fake_id')).toBe(
      'https://other.example.test/d/fake_id'
    );
    expect(resolveMobilePhotoUrl('https://other.example.test/file?id=fake_id')).toBe(
      'https://other.example.test/file?id=fake_id'
    );
    expect(resolveMobilePhotoUrl('https://user:pass@drive.google.com/file/d/abc/view')).toBeNull();
    expect(resolveMobilePhotoUrl('javascript:alert(1)')).toBeNull();
    expect(resolveMobilePhotoUrl('//other.example.test/photo.png')).toBeNull();

    const prevDev = (globalThis as { __DEV__?: boolean }).__DEV__;
    try {
      (globalThis as { __DEV__?: boolean }).__DEV__ = false;
      expect(resolveMobilePhotoUrl('http://insecure.example.test/photo.png')).toBeNull();
    } finally {
      (globalThis as { __DEV__?: boolean }).__DEV__ = prevDev;
    }
  });

  it('omits hardcoded PII and fabricated quota defaults in FormulirCutiPrintModal', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <FormulirCutiPrintModal
          visible
          onClose={() => {}}
          data={{
            jenis_cuti: 'Cuti Tahunan',
            alasan_cuti: 'Dummy reason',
            jumlah_hari: 1,
            tanggal_mulai: '2026-11-20',
            tanggal_selesai: '2026-11-20',
            alamat_menjalankan_cuti: 'Dummy address',
          }}
        />
      );
    });
    const html: string = tree.root.findByType('DocHtml' as any).props.html;
    expect(html).not.toMatch(/TEGAR|19990707|PRANATA KOMPUTER TERAMPIL|CUTI\/\d{4}\/001/i);
    expect(html).toContain('<td style="text-align: center;">N</td>');
    expect(html).toContain('<td style="text-align: center; font-weight: bold; font-size: 9.5px;">-</td>');
    act(() => tree.unmount());
  });

  it('omits hardcoded staff PII and Kepala Balai NIP fallback for personnel in PratinjauSuratTugasModal', () => {
    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(
        <PratinjauSuratTugasModal
          visible
          onClose={() => {}}
          data={{ id: 55 }}
        />
      );
    });
    const emptyHtml: string = tree.root.findByType('DocHtml' as any).props.html;
    expect(emptyHtml).not.toMatch(/\bAnisa\b|\bTegar\b|19990707|19991103|ST\.1\/K\.18|Balikpapan|2026-07-28/i);

    act(() => {
      tree.update(
        <PratinjauSuratTugasModal
          visible
          onClose={() => {}}
          data={{
            id: 56,
            employees: [{ nama_lengkap: 'Pegawai Dummy Tanpa NIP', jabatan: 'Staf' }],
          }}
        />
      );
    });
    const staffHtml: string = tree.root.findByType('DocHtml' as any).props.html;
    const kepadaSection = staffHtml.split('MEMBERI TUGAS,')[1]?.split('<!-- UNTUK -->')[0] || '';
    expect(kepadaSection).toContain('Pegawai Dummy Tanpa NIP');
    expect(kepadaSection).not.toContain('19740514');
    act(() => tree.unmount());
  });
});
