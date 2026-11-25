/* eslint-disable @typescript-eslint/no-require-imports */
import React, { useState } from "react";
import renderer, { act } from "react-test-renderer";
import { StyleSheet } from "react-native";
import { PORTAL_5_TOKENS, getResponsivePortalMetrics, lightColors } from "@/theme/ThemeContext";
import { PortalTasksTab, type PortalTaskFilter } from "../PortalTasksTab";
import { createPortalStyles } from "../portalStyles";

jest.mock("@/components/ui/GlassCard", () => {
  const React = require("react");
  const { View } = require("react-native");
  return { GlassCard: ({ children, ...rest }: any) => React.createElement(View, rest, children) };
});

function flattenText(node: any): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(flattenText).join(" ");
  if (!node || !node.children) return "";
  return node.children.map(flattenText).join(" ");
}

function Harness({ items }: { items: any[] }) {
  const [stFilter, setStFilter] = useState<PortalTaskFilter>("all");
  const r = getResponsivePortalMetrics(390, 800);
  const styles = createPortalStyles(r);
  return (
    <PortalTasksTab
      styles={styles}
      colors={lightColors}
      r={r}
      shadowXs={PORTAL_5_TOKENS.shadow.xs(false)}
      displayStList={items}
      stFilter={stFilter}
      setStFilter={setStFilter}
      handleOpenStPreview={jest.fn()}
    />
  );
}

describe("PortalTasksTab status pengajuan and full sumber dana", () => {
  it("shows pending as PENGAJUAN and expands folu_nc23 and dipa full names", () => {
    const items = [
      { id: "1", status: "pending", nomor_surat: "ST.01/AJU/2026", maksud_tujuan: "Pengajuan patroli", tanggal_mulai: "2026-11-20", tanggal_selesai: "2026-11-21", sumber_dana: "folu_nc23" },
      { id: "2", status: "approved", nomor_surat: "ST.02/RUN/2026", maksud_tujuan: "Monitoring satwa", tanggal_mulai: "2026-11-22", tanggal_selesai: "2026-11-23", sumber_dana: "dipa" },
      { id: "3", status: "completed", nomor_surat: "ST.03/DONE/2026", maksud_tujuan: "Evaluasi resort", tanggal_mulai: "2026-10-10", tanggal_selesai: "2026-10-11", sumber_dana: "dl1" },
    ];

    let tree!: renderer.ReactTestRenderer;
    act(() => {
      tree = renderer.create(<Harness items={items} />);
    });

    const allText = flattenText(tree.toJSON());
    const segmentsBar = tree.root.findByProps({ testID: "portal-st-segments" });
    expect(StyleSheet.flatten(segmentsBar.props.style)?.backgroundColor).toBeUndefined();
    const allSegText = flattenText(tree.root.findByProps({ testID: "portal-st-filter-all" })).trim();
    expect(allSegText).toBe("Semua 3");
    expect(allText).toContain("Pengajuan");
    expect(allText).toContain("Berjalan");
    expect(allText).toContain("Selesai");
    expect(allText).not.toContain("Semua (3)");
    expect(allText).toContain("PENGAJUAN");
    expect(allText).toContain("Menunggu Persetujuan");
    expect(allText).toContain("Dana Hibah FOLU Net Sink 2030 (NC 2&3)");
    expect(allText).toContain("DIPA Balai KSDA Kalimantan Timur (693614)");
    expect(allText).toContain("DL 1 / Tanpa Biaya");

    act(() => {
      tree.root.findByProps({ testID: "portal-st-filter-pending" }).props.onPress();
    });
    const pendingText = flattenText(tree.toJSON());
    expect(pendingText).toContain("ST.01/AJU/2026");
    expect(pendingText).not.toContain("ST.02/RUN/2026");
    expect(pendingText).not.toContain("ST.03/DONE/2026");

    act(() => tree.unmount());
  });
});
