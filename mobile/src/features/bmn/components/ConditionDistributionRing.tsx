import React from "react";
import { Platform, StyleSheet, Text, View } from "react-native";

export interface ConditionSegmentSummary {
  key: "baik" | "rusakRingan" | "rusakBerat";
  label: string;
  count: number;
  percentage: number;
  percentageLabel: string;
  fraction: number;
}

export interface AssetConditionSummary {
  denominator: number;
  totalAssets: number;
  baik: number;
  rusakRingan: number;
  rusakBerat: number;
  otherCount: number;
  unclassifiedCount: number;
  hasUnclassified: boolean;
  isEmpty: boolean;
  baikPct: number;
  baikPctLabel: string;
  segments: ConditionSegmentSummary[];
  allMetrics: ConditionSegmentSummary[];
}

function toSafeCount(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

function formatPct(pct: number): string {
  if (!Number.isFinite(pct) || pct <= 0) return "0%";
  const rounded = Math.round(pct * 10) / 10;
  return `${rounded.toLocaleString("id-ID", {
    minimumFractionDigits: rounded % 1 === 0 ? 0 : 1,
    maximumFractionDigits: 1,
  })}%`;
}

/**
 * Computes consistent counts, percentages, and non-zero ring fractions from backend condition stats.
 * Never inflates partial sums to 100% when other/unclassified condition counts exist, and never produces NaN/Infinity.
 */
export function computeAssetConditionSummary(
  totalAsset: number | null | undefined,
  assetByCondition?: Record<string, number> | null
): AssetConditionSummary {
  let baik = 0;
  let rusakRingan = 0;
  let rusakBerat = 0;
  let otherCount = 0;

  if (assetByCondition && typeof assetByCondition === "object") {
    for (const [rawKey, rawVal] of Object.entries(assetByCondition)) {
      const count = toSafeCount(rawVal);
      if (count <= 0) continue;
      const key = rawKey.trim().toLowerCase().replace(/[_-]+/g, " ");
      if (key === "baik") {
        baik += count;
      } else if (key === "rusak ringan") {
        rusakRingan += count;
      } else if (key === "rusak berat") {
        rusakBerat += count;
      } else {
        otherCount += count;
      }
    }
  }

  const classifiedSum = baik + rusakRingan + rusakBerat;
  const conditionMapSum = classifiedSum + otherCount;
  const reportedTotal = toSafeCount(totalAsset);
  const totalAssets = reportedTotal > 0 ? reportedTotal : conditionMapSum;
  const denominator = Math.max(totalAssets, conditionMapSum);
  const unclassifiedCount = Math.max(0, denominator - classifiedSum);
  const isEmpty = denominator <= 0;

  const buildMetric = (
    key: ConditionSegmentSummary["key"],
    label: string,
    count: number
  ): ConditionSegmentSummary => {
    const fraction = !isEmpty && count > 0 ? count / denominator : 0;
    const percentage = fraction * 100;
    return {
      key,
      label,
      count,
      percentage,
      percentageLabel: formatPct(percentage),
      fraction,
    };
  };

  const baikMetric = buildMetric("baik", "Baik", baik);
  const rrMetric = buildMetric("rusakRingan", "Rusak ringan", rusakRingan);
  const rbMetric = buildMetric("rusakBerat", "Rusak berat", rusakBerat);
  const allMetrics = [baikMetric, rrMetric, rbMetric];

  return {
    denominator,
    totalAssets,
    baik,
    rusakRingan,
    rusakBerat,
    otherCount,
    unclassifiedCount,
    hasUnclassified: unclassifiedCount > 0,
    isEmpty,
    baikPct: baikMetric.percentage,
    baikPctLabel: isEmpty ? "0%" : baikMetric.percentageLabel,
    segments: allMetrics.filter((m) => m.fraction > 0),
    allMetrics,
  };
}

interface NativeHalfArcProps {
  size: number;
  strokeWidth: number;
  color: string;
  startDeg: number;
  sweepDeg: number;
}

function NativeArcSlice({ size, strokeWidth, color, startDeg, sweepDeg }: NativeHalfArcProps) {
  if (sweepDeg <= 0) return null;
  const half = size / 2;
  const clamped = Math.min(180, sweepDeg);
  return (
    <View
      pointerEvents="none"
      style={{
        position: "absolute",
        width: size,
        height: size,
        transform: [{ rotate: `${startDeg}deg` }],
      }}
    >
      <View style={{ position: "absolute", top: 0, right: 0, width: half, height: size, overflow: "hidden" }}>
        <View
          style={{
            position: "absolute",
            width: size,
            height: size,
            right: 0,
            transform: [{ rotate: `${clamped - 180}deg` }],
          }}
        >
          <View style={{ position: "absolute", top: 0, right: 0, width: half, height: size, overflow: "hidden" }}>
            <View
              style={{
                width: size,
                height: size,
                right: half,
                borderRadius: half,
                borderWidth: strokeWidth,
                borderColor: color,
              }}
            />
          </View>
        </View>
      </View>
    </View>
  );
}

interface ConditionDistributionRingProps {
  summary: AssetConditionSummary;
  size?: number;
  strokeWidth?: number;
  colors: {
    track: string;
    baik: string;
    rusakRingan: string;
    rusakBerat: string;
    centerText: string;
    centerSubText: string;
  };
  fontFamily?: string;
  loading?: boolean;
  testID?: string;
}

/** Three-color donut chart representing actual BMN asset condition distribution. */
export function ConditionDistributionRing({
  summary,
  size = 110,
  strokeWidth = 9.5,
  colors,
  fontFamily,
  loading = false,
  testID = "bmn-condition-ring",
}: ConditionDistributionRingProps) {
  const colorByKey: Record<ConditionSegmentSummary["key"], string> = {
    baik: colors.baik,
    rusakRingan: colors.rusakRingan,
    rusakBerat: colors.rusakBerat,
  };

  const center = size / 2;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;

  const renderWebSvg = () => {
    const segCount = summary.segments.length;
    const gapPx = segCount > 1 ? 1.8 : 0;
    let offsetPx = 0;

    const circles = [
      React.createElement("circle", {
        key: "track",
        cx: center,
        cy: center,
        r: radius,
        fill: "none",
        stroke: colors.track,
        strokeWidth,
      }),
    ];

    if (!loading && !summary.isEmpty) {
      for (const seg of summary.segments) {
        const rawLen = Math.min(circumference, seg.fraction * circumference);
        const appliedGap = segCount > 1 && rawLen > gapPx * 2.5 ? gapPx : 0;
        const arcLen = Math.max(0, rawLen - appliedGap);
        if (arcLen > 0) {
          circles.push(
            React.createElement("circle", {
              key: seg.key,
              "data-testid": `bmn-ring-segment-${seg.key}`,
              cx: center,
              cy: center,
              r: radius,
              fill: "none",
              stroke: colorByKey[seg.key],
              strokeWidth,
              strokeLinecap: "butt",
              strokeDasharray: `${arcLen.toFixed(2)} ${Math.max(0, circumference - arcLen).toFixed(2)}`,
              strokeDashoffset: `${(-offsetPx).toFixed(2)}`,
              transform: `rotate(-90 ${center} ${center})`,
            })
          );
        }
        offsetPx += rawLen;
      }
    }

    return React.createElement(
      "svg",
      {
        width: size,
        height: size,
        viewBox: `0 0 ${size} ${size}`,
        "aria-hidden": true,
      },
      circles
    );
  };

  const renderNativeRing = () => {
    const arcPieces: React.ReactNode[] = [];
    if (!loading && !summary.isEmpty) {
      let currentDeg = 0;
      for (const seg of summary.segments) {
        const totalDeg = Math.min(360, seg.fraction * 360);
        if (totalDeg > 180) {
          arcPieces.push(
            <NativeArcSlice
              key={`${seg.key}-a`}
              size={size}
              strokeWidth={strokeWidth}
              color={colorByKey[seg.key]}
              startDeg={currentDeg}
              sweepDeg={180}
            />
          );
          arcPieces.push(
            <NativeArcSlice
              key={`${seg.key}-b`}
              size={size}
              strokeWidth={strokeWidth}
              color={colorByKey[seg.key]}
              startDeg={currentDeg + 180}
              sweepDeg={totalDeg - 180}
            />
          );
        } else {
          arcPieces.push(
            <NativeArcSlice
              key={seg.key}
              size={size}
              strokeWidth={strokeWidth}
              color={colorByKey[seg.key]}
              startDeg={currentDeg}
              sweepDeg={totalDeg}
            />
          );
        }
        currentDeg += totalDeg;
      }
    }

    return (
      <View
        style={{
          width: size,
          height: size,
          borderRadius: size / 2,
          borderWidth: strokeWidth,
          borderColor: colors.track,
        }}
      >
        <View style={{ position: "absolute", top: -strokeWidth, left: -strokeWidth }}>
          {arcPieces}
        </View>
      </View>
    );
  };

  const isCompactRing = size <= 86;
  const isTinyRing = size <= 74;
  const pctFontSize = isTinyRing ? 13 : isCompactRing ? 14.5 : 20;
  const pctLineHeight = isTinyRing ? 16 : isCompactRing ? 18 : 24;
  const labelFontSize = isTinyRing ? 8 : isCompactRing ? 8.5 : 10.5;
  const labelLineHeight = isTinyRing ? 10 : isCompactRing ? 11 : 13;
  const overlayPadH = isCompactRing ? Math.max(6, Math.round(strokeWidth)) : 12;

  const a11ySummary = loading
    ? "Memuat distribusi kondisi aset BMN"
    : summary.isEmpty
    ? "Belum ada data kondisi aset BMN"
    : `Distribusi kondisi aset: Baik ${summary.allMetrics[0].percentageLabel} (${summary.baik}), Rusak ringan ${summary.allMetrics[1].percentageLabel} (${summary.rusakRingan}), Rusak berat ${summary.allMetrics[2].percentageLabel} (${summary.rusakBerat})`;

  return (
    <View
      testID={testID}
      accessible
      accessibilityRole="image"
      accessibilityLabel={a11ySummary}
      style={[styles.wrap, { width: size, height: size }]}
    >
      {Platform.OS === "web" ? renderWebSvg() : renderNativeRing()}

      <View
        pointerEvents="none"
        style={[styles.centerOverlay, { paddingHorizontal: overlayPadH }]}
      >
        <Text
          testID="bmn-ring-center-pct"
          numberOfLines={1}
          adjustsFontSizeToFit
          style={[
            styles.centerPct,
            {
              color: colors.centerText,
              fontFamily,
              fontSize: pctFontSize,
              lineHeight: pctLineHeight,
            },
          ]}
        >
          {loading ? "—" : summary.baikPctLabel}
        </Text>
        <Text
          style={[
            styles.centerLabel,
            {
              color: colors.centerSubText,
              fontFamily,
              fontSize: labelFontSize,
              lineHeight: labelLineHeight,
            },
          ]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {loading ? "Memuat" : "Kondisi baik"}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
    flexShrink: 0,
  },
  centerOverlay: {
    ...StyleSheet.absoluteFill,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 12,
  },
  centerPct: {
    fontSize: 20,
    lineHeight: 24,
    fontWeight: "600",
    fontVariant: ["tabular-nums"],
    textAlign: "center",
  },
  centerLabel: {
    fontSize: 10.5,
    lineHeight: 13,
    fontWeight: "400",
    textAlign: "center",
    marginTop: 1,
  },
});
