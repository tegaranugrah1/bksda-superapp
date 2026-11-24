import React, { useState } from "react";
import { useFocusEffect } from "@react-navigation/native";
import { apiClient } from "@/lib/api/client";
import { useForegroundRefresh } from "@/hooks/useForegroundRefresh";
import { useReverbRefresh } from "@/hooks/useReverbRefresh";
import type { Employee } from "@/types/auth";
import type { PratinjauSuratTugasItem } from "@/components/PratinjauSuratTugasModal";
import type { LeaveRequestPrintData } from "@/components/FormulirCutiPrintModal";

export type PortalLoadStatus = "loading" | "ready" | "error";

/** Personal portal data stays mounted across tabs; refreshing does not reset UI state. */
export function usePortalData(employee?: Employee | null) {
  const mounted = React.useRef(true);
  const requests = React.useRef({ leaves: 0, balance: 0, assets: 0, loans: 0, letters: 0 });
  React.useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  const [myStList, setMyStList] = useState<PratinjauSuratTugasItem[]>([]);
  const [leaveRequests, setLeaveRequests] = useState<LeaveRequestPrintData[]>([]);
  const [leaveBalance, setLeaveBalance] = useState<any>(null);
  const canFetchLeaveBalance = !!employee &&
    !employee?.nip?.toUpperCase().startsWith("MMP-");

  const [stStatus, setStStatus] = useState<PortalLoadStatus>("loading");
  const [loansStatus, setLoansStatus] = useState<PortalLoadStatus>("loading");
  const [assetsStatus, setAssetsStatus] = useState<PortalLoadStatus>("loading");
  const [leaveRequestsStatus, setLeaveRequestsStatus] = useState<PortalLoadStatus>("loading");
  const [leaveBalanceStatus, setLeaveBalanceStatus] = useState<PortalLoadStatus>(() =>
    canFetchLeaveBalance ? "loading" : "ready"
  );

  // 1. Employee Leave Requests (GET /me/leave-requests)
  const fetchMyLeaveRequests = React.useCallback(async () => {
    if (!mounted.current) return;
    const request = ++requests.current.leaves;
    setLeaveRequestsStatus((prev) => (prev === "ready" ? "ready" : "loading"));
    try {
      const response = await apiClient.get<any>("/me/leave-requests");
      if (!mounted.current || request !== requests.current.leaves) return;
      const list = Array.isArray(response.data?.data) ? response.data.data : response.data || [];
      setLeaveRequests(list);
      setLeaveRequestsStatus("ready");
    } catch {
      if (mounted.current && request === requests.current.leaves) {
        setLeaveRequests([]);
        setLeaveRequestsStatus("error");
      }
    }
  }, []);

  // 2. Employee Leave Balance (GET /me/leave-balance)
  const fetchMyLeaveBalance = React.useCallback(async () => {
    if (!mounted.current) return;
    const request = ++requests.current.balance;
    if (!canFetchLeaveBalance) {
      setLeaveBalance(null);
      setLeaveBalanceStatus("ready");
      return;
    }
    setLeaveBalanceStatus((prev) => (prev === "ready" ? "ready" : "loading"));
    try {
      const year = new Date().getFullYear();
      const response = await apiClient.get<any>(`/me/leave-balance?year=${year}`);
      if (!mounted.current || request !== requests.current.balance) return;
      const data = response.data?.data || response.data || {};
      setLeaveBalance(data);
      setLeaveBalanceStatus("ready");
    } catch {
      if (mounted.current && request === requests.current.balance) {
        setLeaveBalance(null);
        setLeaveBalanceStatus("error");
      }
    }
  }, [canFetchLeaveBalance]);

  // 3. Employee Assigned Assets (GET /me/assets - correct endpoint for personal BMN)
  const [assignedAssetsList, setAssignedAssetsList] = useState<any[]>([]);

  const fetchMyAssets = React.useCallback(async () => {
    if (!mounted.current) return;
    const request = ++requests.current.assets;
    setAssetsStatus((prev) => (prev === "ready" ? "ready" : "loading"));
    try {
      const response = await apiClient.get<any>("/me/assets");
      if (!mounted.current || request !== requests.current.assets) return;
      const list = Array.isArray(response.data?.data) ? response.data.data : response.data || [];
      setAssignedAssetsList(list);
      setAssetsStatus("ready");
    } catch {
      if (mounted.current && request === requests.current.assets) {
        setAssignedAssetsList([]);
        setAssetsStatus("error");
      }
    }
  }, []);

  // 4. Employee Active Loans (GET /me/dashboard -> my_assets)
  const [activeLoansList, setActiveLoansList] = useState<any[]>([]);
  // Match the web portal: a currently borrowed asset belongs only in the loan list.
  const myAssetsList = React.useMemo(() => {
    const borrowedIds = new Set(activeLoansList.map((loan) => String(loan.id)));
    return assignedAssetsList.filter((asset) => !borrowedIds.has(String(asset.id)));
  }, [assignedAssetsList, activeLoansList]);
  const [loanCheckNowTs, setLoanCheckNowTs] = useState(() => Date.now());

  const fetchActiveLoans = React.useCallback(async () => {
    if (!mounted.current) return;
    const request = ++requests.current.loans;
    setLoanCheckNowTs(Date.now());
    setLoansStatus((prev) => (prev === "ready" ? "ready" : "loading"));
    try {
      const response = await apiClient.get<any>("/me/dashboard");
      if (!mounted.current || request !== requests.current.loans) return;
      const raw = response.data?.data || response.data || {};
      const loans = Array.isArray(raw.my_assets) ? raw.my_assets : [];
      setActiveLoansList(loans);
      setLoansStatus("ready");
    } catch {
      if (mounted.current && request === requests.current.loans) {
        setActiveLoansList([]);
        setLoansStatus("error");
      }
    }
  }, []);

  // 5. Employee Surat Tugas (GET /surat-tugas/my)
  const fetchMySt = React.useCallback(async () => {
    if (!mounted.current) return;
    const request = ++requests.current.letters;
    setStStatus((prev) => (prev === "ready" ? "ready" : "loading"));
    try {
      const response = await apiClient.get<any>("/surat-tugas/my");
      if (!mounted.current || request !== requests.current.letters) return;
      if (response.data && Array.isArray(response.data.data)) {
        setMyStList(response.data.data);
      }
      setStStatus("ready");
    } catch {
      if (mounted.current && request === requests.current.letters) {
        setStStatus("error");
      }
    }
  }, []);

  const refreshAllPortalData = React.useCallback(() => {
    fetchMySt();
    fetchMyLeaveRequests();
    fetchMyLeaveBalance();
    fetchMyAssets();
    fetchActiveLoans();
  }, [fetchMySt, fetchMyLeaveRequests, fetchMyLeaveBalance, fetchMyAssets, fetchActiveLoans]);

  useFocusEffect(
    React.useCallback(() => {
      refreshAllPortalData();
    }, [refreshAllPortalData])
  );

  useForegroundRefresh(refreshAllPortalData);
  useReverbRefresh(["user"], refreshAllPortalData);

  return {
    myStList, leaveRequests, leaveBalance, canFetchLeaveBalance,
    myAssetsList, activeLoansList, loanCheckNowTs,
    stStatus, loansStatus, assetsStatus, leaveRequestsStatus, leaveBalanceStatus,
    fetchMyLeaveRequests, fetchMyLeaveBalance, refreshAllPortalData,
  };
}
