// [ADDED] Laporan penjualan dengan data agregat dari backend dan header konsisten dengan Outlet/Karyawan.
import { useMemo, useState } from "react";
import { Pressable, ScrollView, Share, StyleSheet, Text, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { trpc } from "@/providers/trpc";
import { LoadingState, formatRupiah } from "@/components/native-ui";

type Range = "today" | "week" | "month" | "all";
type Summary = {
  revenue: number;
  orders: number;
  itemsSold: number;
  average: number;
  daily: { date: string; label: string; revenue: number; orders: number }[];
  topProducts: { name: string; quantity: number; revenue: number }[];
  payments: { method: string; total: number }[];
};

const ranges: { label: string; value: Range }[] = [
  { label: "Hari ini", value: "today" },
  { label: "7 hari", value: "week" },
  { label: "30 hari", value: "month" },
  { label: "Semua", value: "all" },
];

export default function ReportsScreen() {
  const session = trpc.auth.me.useQuery();
  const [range, setRange] = useState<Range>("week");
  const [allOutlets, setAllOutlets] = useState(false);
  const summaryQuery = trpc.pos.summary.useQuery({ range, allOutlets });
  const summary = summaryQuery.data as Summary | undefined;
  const isOwner = session.data?.principal.role === "owner";
  const canViewReports = isOwner || session.data?.principal.permissions.includes("reports.sales.view") === true;
  const maxRevenue = Math.max(1, ...(summary?.daily ?? []).map((item) => item.revenue));
  const periodLabel = ranges.find((item) => item.value === range)?.label ?? "7 hari";
  const topProduct = useMemo(() => summary?.topProducts ?? [], [summary?.topProducts]);

  const exportReport = async () => {
    if (!summary) return;
    const lines = [
      "LAPORAN PENJUALAN HEYPOST",
      "Periode," + periodLabel,
      "Outlet," + (allOutlets ? "Semua outlet" : session.data?.outlets.find((outlet) => outlet.id === session.data?.activeOutletId)?.name ?? "Outlet aktif"),
      "",
      "Penjualan kotor," + summary.revenue,
      "Transaksi," + summary.orders,
      "Produk terjual," + summary.itemsSold,
      "Rata-rata transaksi," + summary.average,
      "",
      "Tanggal,Penjualan,Transaksi",
      ...summary.daily.map((item) => [item.date, item.revenue, item.orders].join(",")),
      "",
      "Produk,Qty,Penjualan",
      ...summary.topProducts.map((item) => [JSON.stringify(item.name), item.quantity, item.revenue].join(",")),
      "",
      "Metode pembayaran,Total",
      ...summary.payments.map((item) => [item.method, item.total].join(",")),
    ];
    await Share.share({ title: "Laporan penjualan HeyPost", message: lines.join("\\n") });
  };

  return (
    <SafeAreaView style={s.safe} edges={["top", "left", "right"]}>
      {/* [MODIFIED] Header mengikuti pola Outlet dan Karyawan; judul berada di header. */}
      <View style={s.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Kembali" onPress={() => router.back()} style={s.headerIcon}>
          <Ionicons name="arrow-back" size={23} color="#6B7280" />
        </Pressable>
        <Text style={s.headerTitle}>Laporan</Text>
        <View style={{ flex: 1 }} />
        <Pressable accessibilityRole="button" accessibilityLabel="Ekspor laporan" onPress={() => void exportReport()} disabled={!summary || summaryQuery.isLoading} style={s.exportIcon}>
          <Ionicons name="download-outline" size={21} color="#F5B900" />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={s.content} showsVerticalScrollIndicator={false}>
        <View style={s.rangeSelector}>
          {ranges.map((item) => (
            <Pressable key={item.value} accessibilityRole="button" accessibilityState={{ selected: range === item.value }} onPress={() => setRange(item.value)} style={[s.rangeButton, range === item.value && s.rangeButtonActive]}>
              <Text style={[s.rangeText, range === item.value && s.rangeTextActive]}>{item.label}</Text>
            </Pressable>
          ))}
        </View>

        {canViewReports && isOwner ? (
          <View style={s.outletSelector}>
            <Pressable accessibilityRole="button" accessibilityState={{ selected: !allOutlets }} onPress={() => setAllOutlets(false)} style={[s.outletOption, !allOutlets && s.outletOptionActive]}>
              <Text style={[s.outletText, !allOutlets && s.outletTextActive]}>Outlet ini</Text>
            </Pressable>
            <Pressable accessibilityRole="button" accessibilityState={{ selected: allOutlets }} onPress={() => setAllOutlets(true)} style={[s.outletOption, allOutlets && s.outletOptionActive]}>
              <Text style={[s.outletText, allOutlets && s.outletTextActive]}>Semua outlet</Text>
            </Pressable>
          </View>
        ) : null}

        {summaryQuery.isLoading ? <LoadingState variant="report" /> : summaryQuery.isError ? (
          <Pressable onPress={() => void summaryQuery.refetch()} style={s.stateCard}><Text style={s.errorText}>Laporan gagal dimuat. Ketuk untuk mencoba lagi.</Text></Pressable>
        ) : summary ? (
          <>
            <View style={s.revenueCard}>
              <Text style={s.revenueLabel}>Penjualan kotor</Text>
              <Text style={s.revenueValue}>{formatRupiah(summary.revenue)}</Text>
              <View style={s.revenueMeta}><Ionicons name="receipt-outline" size={16} color="#FFFFFF" /><Text style={s.revenueMetaText}>{summary.orders.toLocaleString("id-ID")} transaksi</Text></View>
            </View>

            <View style={s.metricsGrid}>
              <View style={s.metricCard}>
                <Ionicons name="bag-handle-outline" size={23} color="#F5B900" />
                <Text style={s.metricLabel}>Transaksi</Text>
                <Text style={s.metricValue}>{summary.orders.toLocaleString("id-ID")}</Text>
              </View>
              <View style={s.metricCard}>
                <Ionicons name="trending-up-outline" size={23} color="#F5B900" />
                <Text style={s.metricLabel}>Produk terjual</Text>
                <Text style={s.metricValue}>{summary.itemsSold.toLocaleString("id-ID")}</Text>
              </View>
              <View style={s.metricCard}>
                <Ionicons name="wallet-outline" size={23} color="#F5B900" />
                <Text style={s.metricLabel}>Rata-rata transaksi</Text>
                <Text adjustsFontSizeToFit numberOfLines={1} style={s.metricValue}>{formatRupiah(summary.average)}</Text>
              </View>
            </View>

            <View style={s.sectionCard}>
              <Text style={s.sectionTitle}>Penjualan harian</Text>
              <View style={s.chart}>
                {summary.daily.map((item) => (
                  <View key={item.date} style={s.chartColumn}>
                    <Text numberOfLines={1} style={s.chartValue}>{item.revenue > 0 ? formatRupiah(item.revenue).replace("Rp", "") : "—"}</Text>
                    <View style={s.barTrack}><View style={[s.bar, { height: Math.max(3, (item.revenue / maxRevenue) * 104) }]} /></View>
                    <Text style={s.chartLabel}>{item.label}</Text>
                  </View>
                ))}
              </View>
            </View>

            <View style={s.sectionCard}>
              <Text style={s.sectionTitle}>Produk terlaris</Text>
              {topProduct.length ? topProduct.map((item, index) => (
                <View key={item.name} style={s.productRow}>
                  <View style={s.rank}><Text style={s.rankText}>{index + 1}</Text></View>
                  <View style={s.productCopy}><Text numberOfLines={1} style={s.productName}>{item.name}</Text><Text style={s.productQty}>{item.quantity} unit terjual</Text></View>
                  <Text style={s.dataValue}>{formatRupiah(item.revenue)}</Text>
                </View>
              )) : <Text style={s.emptyText}>Belum ada penjualan produk pada periode ini.</Text>}
            </View>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#FFFFFF" },
  header: { minHeight: 68, flexDirection: "row", alignItems: "center", paddingHorizontal: 14, gap: 8, backgroundColor: "#FFFFFF", borderBottomWidth: 1, borderBottomColor: "#E5E7EB" },
  headerIcon: { width: 38, height: 42, alignItems: "center", justifyContent: "center" },
  headerTitle: { fontFamily: "Archivo-Bold", fontSize: 20, color: "#090909", letterSpacing: -0.3 },
  exportIcon: { width: 40, height: 42, alignItems: "center", justifyContent: "center" },
  content: { padding: 16, paddingBottom: 30, gap: 12 },
  rangeSelector: { minHeight: 48, padding: 3, flexDirection: "row", gap: 3, borderRadius: 12, borderWidth: 1, borderColor: "#E5E7EB", backgroundColor: "#FFFFFF" },
  rangeButton: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: 9 },
  rangeButtonActive: { backgroundColor: "#F5B900" },
  rangeText: { color: "#6B7280", fontSize: 12, fontWeight: "700" },
  rangeTextActive: { color: "#FFFFFF" },
  outletSelector: { minHeight: 48, padding: 3, flexDirection: "row", gap: 4, borderRadius: 12, borderWidth: 1, borderColor: "#E5E7EB", backgroundColor: "#FFFFFF" },
  outletOption: { flex: 1, minHeight: 40, alignItems: "center", justifyContent: "center", borderRadius: 9 },
  outletOptionActive: { backgroundColor: "#E2F5EA", borderWidth: 1, borderColor: "#A8D6BF" },
  outletText: { color: "#6B7280", fontSize: 12, fontWeight: "700" },
  outletTextActive: { color: "#086B4A" },
  revenueCard: { minHeight: 124, padding: 17, justifyContent: "center", gap: 7, borderRadius: 16, backgroundColor: "#F5B900" },
  revenueLabel: { color: "#E5F4EC", fontSize: 12, fontWeight: "600" },
  revenueValue: { color: "#FFFFFF", fontFamily: "Archivo-Bold", fontSize: 28, letterSpacing: -0.6 },
  revenueMeta: { flexDirection: "row", alignItems: "center", gap: 6 },
  revenueMetaText: { color: "#FFFFFF", fontSize: 11 },
  metricsGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  metricCard: { width: "48%", minHeight: 112, padding: 13, gap: 8, borderRadius: 14, borderWidth: 1, borderColor: "#E5E7EB", backgroundColor: "#FFFFFF" },
  metricLabel: { color: "#6B7280", fontSize: 12 },
  metricValue: { color: "#090909", fontFamily: "Archivo-Bold", fontSize: 22 },
  sectionCard: { padding: 15, gap: 12, borderRadius: 14, borderWidth: 1, borderColor: "#E5E7EB", backgroundColor: "#FFFFFF" },
  sectionTitle: { color: "#090909", fontFamily: "Archivo-Bold", fontSize: 15 },
  chart: { minHeight: 132, flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", gap: 4 },
  chartColumn: { flex: 1, alignItems: "center", justifyContent: "flex-end", gap: 5 },
  chartValue: { color: "#6B7280", fontSize: 8 },
  barTrack: { height: 92, width: "72%", justifyContent: "flex-end", overflow: "hidden", borderRadius: 5, backgroundColor: "#FFF5D6" },
  bar: { width: "100%", borderRadius: 5, backgroundColor: "#F5B900" },
  chartLabel: { color: "#6B7280", fontSize: 9 },
  dataValue: { color: "#090909", fontSize: 12, fontWeight: "800" },
  productRow: { minHeight: 46, flexDirection: "row", alignItems: "center", gap: 9, borderBottomWidth: 1, borderBottomColor: "#EDF1EE" },
  rank: { width: 25, height: 25, borderRadius: 7, backgroundColor: "#FFF5D6", alignItems: "center", justifyContent: "center" },
  rankText: { color: "#F5B900", fontSize: 11, fontWeight: "800" },
  productCopy: { flex: 1 },
  productName: { color: "#090909", fontSize: 12, fontWeight: "700" },
  productQty: { color: "#87938C", fontSize: 10 },
  emptyText: { color: "#87938C", fontSize: 12, paddingVertical: 6 },
  stateCard: { padding: 22, borderRadius: 14, borderWidth: 1, borderColor: "#E5E7EB", backgroundColor: "#FFFFFF" },
  stateText: { color: "#6B7280", fontSize: 12, textAlign: "center" },
  errorText: { color: "#B42318", fontSize: 12, textAlign: "center" },
});
